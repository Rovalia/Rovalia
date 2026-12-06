-- Línea A (spec §6.2): place_id de Google (A2) y estado de Metro (A4).
-- Ninguna de estas tablas sale del ETL: la recarga (carga.cargar) no las toca.

-- 1. google_place_ids (A2). De Google solo se guarda place_id (términos de Google, spec §2).
--    La escribe el Worker con la service role; los roles de la API solo leen.
create table public.google_place_ids (
  clave text primary key,
  place_id text not null,
  buscado_en timestamptz not null default now()
);
alter table public.google_place_ids enable row level security;
create policy google_place_ids_lectura on public.google_place_ids for select to anon, authenticated using (true);
revoke all on public.google_place_ids from anon, authenticated;
grant select on public.google_place_ids to anon, authenticated;
grant select, insert, update, delete on public.google_place_ids to service_role;

-- capas: google_place_id sale de google_place_ids (lugares.google_place_id se recarga siempre en null).
create or replace function public.capas(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  caja geometry := validar_bbox(min_lat, min_lon, max_lat, max_lon);
begin
  return (
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(l.geom)::jsonb,
      'properties', jsonb_build_object(
        'id', l.id, 'clave', l.clave, 'tipo', l.tipo, 'nombre', l.nombre, 'es_safepoint', l.es_safepoint,
        'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', g.place_id))
      order by l.id), '[]'::jsonb))
    from lugares l
    left join google_place_ids g on g.clave = l.clave
    where l.geom && caja);
end;
$$;

-- 2. estado_metro (A4). La escribe la Edge Function estado-metro (service role) cada 5 min.
--    (Aplicado en Supabase como migración aparte, `estado_metro`.)
--    estacion = stop_id de Croma (p. ej. 'TB-TOB'). ascensores = [{descripcion, disponible}] o null si nunca
--    se pudo leer la ficha. Cada parte lleva su hora: si una lectura falla, se conserva el dato anterior.
create table public.estado_metro (
  estacion text primary key,
  abierta boolean,
  ascensores jsonb check (ascensores is null or jsonb_typeof(ascensores) = 'array'),
  actualizado_en timestamptz not null default now(),
  ascensores_actualizado_en timestamptz
);
alter table public.estado_metro enable row level security;
create policy estado_metro_lectura on public.estado_metro for select to anon, authenticated using (true);
revoke all on public.estado_metro from anon, authenticated;
grant select on public.estado_metro to anon, authenticated;
grant select, insert, update, delete on public.estado_metro to service_role;

create or replace function public.estado_metro_estacion(estacion text)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce((
    select jsonb_build_object(
      'estacion', e.estacion,
      'abierta', e.abierta,
      'ascensores_fuera', case when e.ascensores is not null then
                            (select count(*) from jsonb_array_elements(e.ascensores) a(v)
                             where (v ->> 'disponible')::boolean is false) end,
      'ascensores_total', jsonb_array_length(e.ascensores),
      'ascensores', e.ascensores,
      'actualizado_en', e.actualizado_en,
      'ascensores_actualizado_en', e.ascensores_actualizado_en)
    from estado_metro e
    where e.estacion = estado_metro_estacion.estacion), '{"error": "sin_dato"}'::jsonb)
$$;
grant execute on function public.estado_metro_estacion(text) to anon, authenticated;

select programar_job('estado-metro', '*/5 * * * *', 'estado-metro');
