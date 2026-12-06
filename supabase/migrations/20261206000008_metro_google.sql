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
