-- Calificaciones de Rovalia (spec §6.3). No salen del ETL: la recarga de lugares no las toca.
-- Se guardan por clave de lugar, no por id; si el lugar desaparece, quedan huérfanas y no se muestran.

create table public.calificaciones (
  id bigserial primary key,
  clave text not null,
  usuario_id uuid not null default auth.uid() references auth.users on delete cascade,
  entrada_silla text check (entrada_silla in ('si', 'no', 'no_se')),
  bano_accesible text check (bano_accesible in ('si', 'no', 'no_se')),
  protocolo_crisis text check (protocolo_crisis in ('si', 'no', 'no_se')),
  ruido smallint check (ruido between 1 and 3),
  comentario text check (char_length(comentario) <= 500),
  creado_en timestamptz not null default now(),
  reportes int not null default 0,
  oculta boolean not null default false,
  constraint calificaciones_clave_usuario_key unique (clave, usuario_id)
);
create index calificaciones_usuario_idx on public.calificaciones (usuario_id);

create table public.reportes_calificacion (
  calificacion_id bigint not null references public.calificaciones on delete cascade,
  usuario_id uuid not null default auth.uid() references auth.users on delete cascade,
  primary key (calificacion_id, usuario_id)
);
create index reportes_calificacion_usuario_idx on public.reportes_calificacion (usuario_id);

-- RLS: cada persona ve, inserta, edita y borra solo lo suyo. anon no toca las tablas.
alter table public.calificaciones enable row level security;
alter table public.reportes_calificacion enable row level security;

create policy calificaciones_propias_select on public.calificaciones for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy calificaciones_propias_insert on public.calificaciones for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy calificaciones_propias_update on public.calificaciones for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy calificaciones_propias_delete on public.calificaciones for delete to authenticated
  using (usuario_id = (select auth.uid()));

create policy reportes_propios_select on public.reportes_calificacion for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy reportes_propios_insert on public.reportes_calificacion for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy reportes_propios_delete on public.reportes_calificacion for delete to authenticated
  using (usuario_id = (select auth.uid()));

-- Grants por columna: reportes, oculta, usuario_id y creado_en no los escribe la persona.
revoke all on public.calificaciones, public.reportes_calificacion from public, anon, authenticated;
grant select, delete on public.calificaciones to authenticated;
grant insert (clave, entrada_silla, bano_accesible, protocolo_crisis, ruido, comentario)
  on public.calificaciones to authenticated;
grant update (entrada_silla, bano_accesible, protocolo_crisis, ruido, comentario)
  on public.calificaciones to authenticated;
grant select, delete on public.reportes_calificacion to authenticated;
grant insert (calificacion_id) on public.reportes_calificacion to authenticated;
revoke all on sequence public.calificaciones_id_seq from public, anon, authenticated;
grant usage on sequence public.calificaciones_id_seq to authenticated;

-- creado_en es la fecha de la respuesta vigente: se renueva cuando cambian las respuestas
-- (no cuando el sistema actualiza reportes/oculta).
create or replace function public.calificaciones_renovar_fecha()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  if (new.entrada_silla, new.bano_accesible, new.protocolo_crisis, new.ruido, new.comentario)
     is distinct from (old.entrada_silla, old.bano_accesible, old.protocolo_crisis, old.ruido, old.comentario) then
    new.creado_en := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.calificaciones_renovar_fecha() from public, anon, authenticated;

create trigger calificaciones_renovar_fecha before update on public.calificaciones
  for each row execute function public.calificaciones_renovar_fecha();

-- Lo que necesita saltarse RLS vive en un esquema que PostgREST no expone.
create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to anon, authenticated;

-- Recalcula reportes; con 3 la calificación queda oculta hasta revisión manual (no se des-oculta sola).
create or replace function privado.recalcular_reportes()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  cid bigint := coalesce(new.calificacion_id, old.calificacion_id);
  n int;
begin
  select count(*) into n from reportes_calificacion where calificacion_id = cid;
  update calificaciones set reportes = n, oculta = oculta or n >= 3 where id = cid;
  return null;
end;
$$;
revoke execute on function privado.recalcular_reportes() from public, anon, authenticated;

create trigger reportes_calificacion_recalcular after insert or delete on public.reportes_calificacion
  for each row execute function privado.recalcular_reportes();

-- Resumen agregado: lee todas las filas (security definer) y nunca devuelve usuario_id.
-- (En Supabase el id en comentarios se aplicó aparte, como migración `calificaciones_resumen_id`.)
create or replace function privado.resumen_calificaciones(clave text)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  with c as (
    select c.* from calificaciones c
    where c.clave = resumen_calificaciones.clave
      and exists (select 1 from lugares l where l.clave = c.clave)
  )
  select jsonb_build_object(
    'n', (select count(*) from c),
    'entrada_silla', (select jsonb_build_object(
        'si', count(*) filter (where entrada_silla = 'si'), 'no', count(*) filter (where entrada_silla = 'no'),
        'no_se', count(*) filter (where entrada_silla = 'no_se')) from c),
    'bano_accesible', (select jsonb_build_object(
        'si', count(*) filter (where bano_accesible = 'si'), 'no', count(*) filter (where bano_accesible = 'no'),
        'no_se', count(*) filter (where bano_accesible = 'no_se')) from c),
    'protocolo_crisis', (select jsonb_build_object(
        'si', count(*) filter (where protocolo_crisis = 'si'), 'no', count(*) filter (where protocolo_crisis = 'no'),
        'no_se', count(*) filter (where protocolo_crisis = 'no_se')) from c),
    'ruido_medio', (select round(avg(ruido), 1) from c),
    -- id de la calificación (no de la persona): lo usa el botón "reportar".
    'comentarios', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'texto', t.comentario,
                                                                 'creado_en', t.creado_en)
                                              order by t.creado_en desc), '[]'::jsonb)
                    from (select id, comentario, creado_en from c
                          where not oculta and coalesce(btrim(comentario), '') <> ''
                          order by creado_en desc limit 20) t))
$$;
revoke execute on function privado.resumen_calificaciones(text) from public;
grant execute on function privado.resumen_calificaciones(text) to anon, authenticated;

-- RPC públicas (security invoker, como el resto).
create or replace function public.resumen_calificaciones(clave text)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select privado.resumen_calificaciones(clave)
$$;

-- Upsert de la calificación propia: una por persona y lugar; la nueva reemplaza a la anterior.
-- Se califican comercios, safepoints y curados; ascensores, paradas y bancas no (spec §6.1).
create or replace function public.calificar(clave text, entrada_silla text, bano_accesible text,
                                            protocolo_crisis text, ruido smallint, comentario text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  fila calificaciones;
begin
  if auth.uid() is null then
    raise exception 'no_autenticado';
  end if;
  if not exists (select 1 from lugares l
                 where l.clave = calificar.clave and l.tipo not in ('ascensor', 'parada', 'banca')) then
    raise exception 'clave_desconocida';
  end if;

  insert into calificaciones as c (clave, entrada_silla, bano_accesible, protocolo_crisis, ruido, comentario)
  values (calificar.clave, calificar.entrada_silla, calificar.bano_accesible, calificar.protocolo_crisis,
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

-- Reportar una calificación ajena (o propia). Reportar dos veces la misma no suma.
create or replace function public.reportar_calificacion(id bigint)
returns void
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then
    raise exception 'no_autenticado';
  end if;
  insert into reportes_calificacion (calificacion_id) values (reportar_calificacion.id)
  on conflict on constraint reportes_calificacion_pkey do nothing;
exception
  when foreign_key_violation then
    raise exception 'calificacion_desconocida';
end;
$$;

revoke execute on function public.calificar(text, text, text, text, smallint, text) from public;
revoke execute on function public.reportar_calificacion(bigint) from public;
revoke execute on function public.resumen_calificaciones(text) from public;
grant execute on function public.calificar(text, text, text, text, smallint, text) to anon, authenticated;
grant execute on function public.reportar_calificacion(bigint) to anon, authenticated;
grant execute on function public.resumen_calificaciones(text) to anon, authenticated;
