-- Las escrituras de la persona pasan solo por las RPC, que son las que validan.
--
-- Antes, `authenticated` tenía INSERT (y UPDATE en calificaciones) directo sobre las tablas, así que un
-- `POST /rest/v1/peligros` se saltaba el freno de 20 avisos/24 h y la caducidad (podía fijar `vence_en`
-- a 2099), un POST a `calificaciones` se saltaba `clave_desconocida` y uno a `encuestas_trayecto` la
-- validación de coordenadas. Ahora:
--   * se quita INSERT/UPDATE directo (y las políticas RLS que solo servían para eso);
--   * avisar_peligro, calificar y valorar_trayecto pasan a security definer (search_path fijo) y
--     escriben usuario_id = auth.uid() explícito;
--   * SELECT y DELETE de lo propio siguen igual (RLS), igual que `fichas` (sus CHECK bastan).
-- reportes_calificacion queda como estaba: el INSERT directo solo deja poner calificacion_id (la FK
-- exige que exista y usuario_id sale de auth.uid() por RLS), que es lo mismo que hace la RPC.

-- ---------- 1. Peligros ----------

-- Revocar el privilegio de tabla revoca también los de columna (grant insert (tipo, …)).
revoke insert, update on public.peligros from authenticated;
revoke usage on sequence public.peligros_id_seq from authenticated;
drop policy if exists peligros_propios_insert on public.peligros;

-- Tope de caducidad en la tabla misma: la RPC da 7 días (30 a una obra). Si alguien alcanzó a meter
-- un aviso eterno por la puerta directa, se recorta antes de poner la regla.
update public.peligros set vence_en = creado_en + interval '30 days'
  where vence_en > creado_en + interval '31 days';
alter table public.peligros
  add constraint peligros_vence_en_tope check (vence_en <= creado_en + interval '31 days');

create or replace function public.avisar_peligro(lat float8, lon float8, tipo text, descripcion text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  uid uuid := auth.uid();
  fila peligros;
begin
  if uid is null then
    raise exception 'no_autenticado';
  end if;
  if lat is null or lon is null or lat not between -90 and 90 or lon not between -180 and 180 then
    raise exception 'coordenadas_invalidas';
  end if;
  -- Freno al abuso: 20 avisos por persona en 24 horas.
  if (select count(*) from peligros p where p.usuario_id = uid
      and p.creado_en > now() - interval '24 hours') >= 20 then
    raise exception 'demasiados_avisos';
  end if;
  insert into peligros (usuario_id, tipo, descripcion, geom, vence_en)
  values (uid, avisar_peligro.tipo, nullif(btrim(avisar_peligro.descripcion), ''),
          ST_SetSRID(ST_MakePoint(lon, lat), 4326),
          now() + case when avisar_peligro.tipo = 'obra' then interval '30 days' else interval '7 days' end)
  returning * into fila;
  return jsonb_build_object('id', fila.id, 'tipo', fila.tipo, 'descripcion', fila.descripcion,
                            'lat', lat, 'lon', lon, 'creado_en', fila.creado_en, 'vence_en', fila.vence_en);
exception
  when check_violation then
    raise exception 'peligro_invalido';
end;
$$;

revoke execute on function public.avisar_peligro(float8, float8, text, text) from public;
grant execute on function public.avisar_peligro(float8, float8, text, text) to anon, authenticated;

-- ---------- 2. Encuestas de trayecto ----------

revoke insert, update on public.encuestas_trayecto from authenticated;
revoke usage on sequence public.encuestas_trayecto_id_seq from authenticated;
drop policy if exists encuestas_propias_insert on public.encuestas_trayecto;

create or replace function public.valorar_trayecto(
  perfil text, o_lat float8, o_lon float8, d_lat float8, d_lon float8, destino_clave text, largo_m float8,
  llego text, valoracion smallint, accesible text, ruido smallint, comentario text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  uid uuid := auth.uid();
  fila encuestas_trayecto;
begin
  if uid is null then
    raise exception 'no_autenticado';
  end if;
  -- Una coordenada nula da geometría nula → not_null_violation → encuesta_invalida (abajo).
  if o_lat not between -90 and 90 or d_lat not between -90 and 90
     or o_lon not between -180 and 180 or d_lon not between -180 and 180 then
    raise exception 'coordenadas_invalidas';
  end if;
  insert into encuestas_trayecto (usuario_id, perfil, origen, destino, destino_clave, largo_m, llego, valoracion,
                                  accesible, ruido, comentario)
  values (uid, valorar_trayecto.perfil, ST_SetSRID(ST_MakePoint(o_lon, o_lat), 4326),
          ST_SetSRID(ST_MakePoint(d_lon, d_lat), 4326), nullif(btrim(valorar_trayecto.destino_clave), ''),
          valorar_trayecto.largo_m, valorar_trayecto.llego, valorar_trayecto.valoracion,
          valorar_trayecto.accesible, valorar_trayecto.ruido, nullif(btrim(valorar_trayecto.comentario), ''))
  returning * into fila;
  return jsonb_build_object('id', fila.id, 'creado_en', fila.creado_en);
exception
  when check_violation or not_null_violation then
    raise exception 'encuesta_invalida';
end;
$$;

revoke execute on function public.valorar_trayecto(text, float8, float8, float8, float8, text, float8, text,
                                                   smallint, text, smallint, text) from public;
grant execute on function public.valorar_trayecto(text, float8, float8, float8, float8, text, float8, text,
                                                  smallint, text, smallint, text) to anon, authenticated;

-- ---------- 3. Calificaciones ----------

revoke insert, update on public.calificaciones from authenticated;
revoke usage on sequence public.calificaciones_id_seq from authenticated;
drop policy if exists calificaciones_propias_insert on public.calificaciones;
drop policy if exists calificaciones_propias_update on public.calificaciones;

-- Upsert de la calificación propia: una por persona y lugar; la nueva reemplaza a la anterior.
-- Se califican comercios, safepoints y curados; ascensores, paradas y bancas no (spec §6.1).
-- El conflicto es por (clave, usuario_id) con usuario_id = auth.uid(): solo puede pisar la propia.
create or replace function public.calificar(clave text, entrada_silla text, bano_accesible text,
                                            protocolo_crisis text, ruido smallint, comentario text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  uid uuid := auth.uid();
  fila calificaciones;
begin
  if uid is null then
    raise exception 'no_autenticado';
  end if;
  if not exists (select 1 from lugares l
                 where l.clave = calificar.clave and l.tipo not in ('ascensor', 'parada', 'banca')) then
    raise exception 'clave_desconocida';
  end if;

  insert into calificaciones as c (clave, usuario_id, entrada_silla, bano_accesible, protocolo_crisis, ruido,
                                   comentario)
  values (calificar.clave, uid, calificar.entrada_silla, calificar.bano_accesible, calificar.protocolo_crisis,
          calificar.ruido, nullif(btrim(calificar.comentario), ''))
  on conflict on constraint calificaciones_clave_usuario_key do update
    set entrada_silla = excluded.entrada_silla, bano_accesible = excluded.bano_accesible,
        protocolo_crisis = excluded.protocolo_crisis, ruido = excluded.ruido, comentario = excluded.comentario
  returning c.* into fila;

  return jsonb_build_object(
    'id', fila.id, 'clave', fila.clave, 'entrada_silla', fila.entrada_silla,
    'bano_accesible', fila.bano_accesible, 'protocolo_crisis', fila.protocolo_crisis,
    'ruido', fila.ruido, 'comentario', fila.comentario, 'creado_en', fila.creado_en, 'oculta', fila.oculta);
end;
$$;

revoke execute on function public.calificar(text, text, text, text, smallint, text) from public;
grant execute on function public.calificar(text, text, text, text, smallint, text) to anon, authenticated;
