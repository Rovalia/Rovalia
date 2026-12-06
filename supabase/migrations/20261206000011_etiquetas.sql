-- Etiquetas del clasificador (spec §6.4). No salen del ETL: la recarga no las toca.
-- Se muestran aparte de los datos verificados, rotuladas "según comentarios".

create table public.etiquetas_lugar (
  clave       text not null,
  etiqueta    text not null check (etiqueta in ('entrada_con_escalon', 'rampa', 'bano_accesible', 'ascensor',
                'ruidoso', 'tranquilo', 'sala_calma', 'personal_capacitado', 'hora_silenciosa')),
  valor       text not null check (valor in ('si', 'no')),
  evidencia   text not null check (evidencia <> ''),
  fuente      text not null check (fuente in ('calificacion', 'osm', 'curado')),
  confianza   real not null check (confianza between 0 and 1),
  modelo      text,
  generado_en timestamptz not null default now(),
  primary key (clave, etiqueta, fuente)
);

alter table public.etiquetas_lugar enable row level security;
create policy etiquetas_lugar_lectura on public.etiquetas_lugar for select to anon, authenticated using (true);
revoke all on public.etiquetas_lugar from anon, authenticated;
grant select on public.etiquetas_lugar to anon, authenticated;

-- Estado del job: una sola fila. Tabla de sistema: va en `privado` (PostgREST no lo expone);
-- solo la tocan funciones security definer ejecutables por service_role.
-- Ruling: en Supabase se creó en public y luego se movió (migración clasificador_estado_privado)
-- para no dejar una tabla con RLS y sin políticas (linter rls_enabled_no_policy).
create schema if not exists privado;
create table privado.clasificador_estado (
  id            int primary key default 1 check (id = 1),
  ultima_pasada timestamptz
);
insert into privado.clasificador_estado (id) values (1);

revoke all on privado.clasificador_estado from public, anon, authenticated, service_role;

-- Etiquetas de un lugar con confianza >= 0.6 (umbral para mostrarlas).
create or replace function public.etiquetas_de_lugar(clave text)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'etiqueta', e.etiqueta, 'valor', e.valor, 'evidencia', e.evidencia, 'fuente', e.fuente,
      'confianza', e.confianza, 'generado_en', e.generado_en)
    order by e.etiqueta, e.confianza desc), '[]'::jsonb)
  from etiquetas_lugar e
  where e.clave = etiquetas_de_lugar.clave and e.confianza >= 0.6
$$;

grant execute on function public.etiquetas_de_lugar(text) to anon, authenticated;

-- ===== Task C2 (aplicado en Supabase como etiquetas_job_funciones, etiquetas_grants_service_role,
-- textos_a_clasificar_definer, clasificador_estado_privado y etiquetas_jobs) =====

-- El proyecto no da privilegios por defecto a service_role en tablas nuevas: se dan explícitos.
grant select, insert, delete on public.etiquetas_lugar to service_role;

-- Funciones del job `clasificar` (Edge Function). Solo la service role las ejecuta.

-- Textos por lugar: comentarios no ocultos de `calificaciones` (si la tabla existe: la crea la
-- línea B y no se depende del orden de merge), description y wheelchair:description de OSM y la
-- fuente_url de los curados (la Edge Function baja su texto).
-- completo = false: solo lugares con comentarios nuevos desde clasificador_estado.ultima_pasada.
-- security definer: service_role no tiene select sobre calificaciones (línea B) ni usa el esquema
-- privado; sigue siendo ejecutable solo por service_role.
create or replace function public.textos_a_clasificar(completo boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  desde timestamptz := (select coalesce(ultima_pasada, '-infinity') from privado.clasificador_estado where id = 1);
  hay_calificaciones boolean := to_regclass('public.calificaciones') is not null;
  comentarios jsonb := '{}'::jsonb;  -- clave -> [{fuente, texto}]
  nuevas text[] := '{}';
begin
  if hay_calificaciones then
    execute $q$
      select coalesce(jsonb_object_agg(clave, textos), '{}'::jsonb)
      from (select c.clave, jsonb_agg(jsonb_build_object('fuente', 'calificacion', 'texto', c.comentario)
                                      order by c.creado_en desc) as textos
            from (select clave, comentario, creado_en,
                         row_number() over (partition by clave order by creado_en desc) as n
                  from calificaciones
                  where not oculta and nullif(btrim(comentario), '') is not null) c
            where c.n <= 20
            group by c.clave) t$q$ into comentarios;
    execute $q$
      select coalesce(array_agg(distinct clave), '{}') from calificaciones
      where not oculta and nullif(btrim(comentario), '') is not null and creado_en > $1$q$
      into nuevas using desde;
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object('clave', x.clave, 'textos', x.textos, 'fuente_url', x.fuente_url)
                              order by x.clave), '[]'::jsonb)
    from (
      select l.clave,
             coalesce(comentarios -> l.clave, '[]'::jsonb)
               || coalesce((select jsonb_agg(jsonb_build_object('fuente', 'osm', 'texto', t.texto) order by t.orden)
                            from (values (1, l.atributos ->> 'description'),
                                         (2, l.atributos ->> 'wheelchair:description')) t(orden, texto)
                            where nullif(btrim(t.texto), '') is not null), '[]'::jsonb) as textos,
             nullif(btrim(l.atributos ->> 'fuente_url'), '') as fuente_url
      from lugares l
      where case when completo then true else l.clave = any(nuevas) end
    ) x
    where jsonb_array_length(x.textos) > 0 or x.fuente_url is not null);
end;
$$;

-- Reemplaza las etiquetas de un lugar para las fuentes que se clasificaron.
create or replace function public.guardar_etiquetas(clave text, fuentes text[], etiquetas jsonb, modelo text)
returns void
language sql
security invoker
set search_path = public, extensions
as $$
  delete from etiquetas_lugar e where e.clave = guardar_etiquetas.clave and e.fuente = any(guardar_etiquetas.fuentes);
  insert into etiquetas_lugar (clave, etiqueta, valor, evidencia, fuente, confianza, modelo)
  select guardar_etiquetas.clave, r.etiqueta, r.valor, r.evidencia, r.fuente, r.confianza, guardar_etiquetas.modelo
  from jsonb_to_recordset(guardar_etiquetas.etiquetas)
         as r(etiqueta text, valor text, evidencia text, fuente text, confianza real)
  where r.fuente = any(guardar_etiquetas.fuentes);
$$;

create or replace function public.clasificador_marcar_pasada(hasta timestamptz)
returns void
language sql
security definer
set search_path = public, extensions
as $$
  update privado.clasificador_estado set ultima_pasada = hasta where id = 1;
$$;

-- Ruling: programar_job(nombre, cron, funcion) solo acepta [a-z0-9_-] y manda body '{}'. Para el
-- job nocturno (modo completo) se agrega esta sobrecarga, con la misma validación y permisos, que
-- manda `cuerpo` como body.
create or replace function public.programar_job(nombre text, cron text, funcion text, cuerpo jsonb)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if funcion is null or funcion !~ '^[a-z0-9_-]+$' then
    raise exception 'funcion_invalida';
  end if;
  perform cron.schedule(nombre, cron, format(
    $cmd$select net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_token')),
      body := %L::jsonb)$cmd$,
    'https://kfysmokfvcqryupexher.supabase.co/functions/v1/' || funcion, coalesce(cuerpo, '{}'::jsonb)::text));
end;
$$;

revoke execute on function public.textos_a_clasificar(boolean) from public, anon, authenticated;
revoke execute on function public.guardar_etiquetas(text, text[], jsonb, text) from public, anon, authenticated;
revoke execute on function public.clasificador_marcar_pasada(timestamptz) from public, anon, authenticated;
revoke execute on function public.programar_job(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.textos_a_clasificar(boolean) to service_role;
grant execute on function public.guardar_etiquetas(text, text[], jsonb, text) to service_role;
grant execute on function public.clasificador_marcar_pasada(timestamptz) to service_role;
grant execute on function public.programar_job(text, text, text, jsonb) to service_role;

-- Jobs del clasificador: incremental cada 15 min y completo de noche (04:00 UTC).
-- Requieren que la Edge Function `clasificar` esté desplegada (verify_jwt = false).
select programar_job('clasificar', '*/15 * * * *', 'clasificar');
select programar_job('clasificar-completo', '0 4 * * *', 'clasificar', '{"completo": true}'::jsonb);
