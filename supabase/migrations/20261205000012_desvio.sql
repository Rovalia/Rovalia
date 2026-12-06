-- Ticket 06 (spec §7.5): índice de desvío por celda, precalculado por etl/rovalia_etl/desvio.py.
create table public.desvio_celdas (
  id bigint generated always as identity primary key,
  geom extensions.geometry(Polygon, 4326) not null,
  comuna text,
  razon_mediana float8,     -- mediana de largo silla / largo normal (null si ningún par tuvo ruta silla)
  pct_sin_ruta float8,      -- % de pares sin ruta silla
  pct_desconocido float8,   -- % de tramos 'desconocido' recorridos (ruta normal). Capa por defecto
  n_pares int not null
);
create index desvio_celdas_geom_idx on public.desvio_celdas using gist (geom);
alter table public.desvio_celdas enable row level security;
create policy desvio_celdas_lectura on public.desvio_celdas for select to anon, authenticated using (true);
grant select on public.desvio_celdas to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.desvio_celdas from anon, authenticated;

create or replace function public.desvio(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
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
      'geometry', ST_AsGeoJSON(c.geom)::jsonb,
      'properties', jsonb_build_object(
        'id', c.id, 'comuna', c.comuna, 'razon_mediana', c.razon_mediana, 'pct_sin_ruta', c.pct_sin_ruta,
        'pct_desconocido', c.pct_desconocido, 'n_pares', c.n_pares))
      order by c.id), '[]'::jsonb))
    from desvio_celdas c
    where c.geom && caja);
end;
$$;

grant execute on function public.desvio(float8, float8, float8, float8) to anon, authenticated;
