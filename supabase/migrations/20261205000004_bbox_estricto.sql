-- capas y puntos_falla validan el recuadro antes de consultar. Dentro del WHERE, Postgres no
-- está obligado a evaluar validar_bbox (con la tabla vacía no lo hace) y el error no saltaba.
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
        'id', l.id, 'tipo', l.tipo, 'nombre', l.nombre, 'es_safepoint', l.es_safepoint,
        'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', l.google_place_id))
      order by l.id), '[]'::jsonb))
    from lugares l
    where l.geom && caja);
end;
$$;

create or replace function public.puntos_falla(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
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
    with f as (
      select jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(t.geom)::jsonb,
               'properties', jsonb_build_object('capa', 'tramo', 'id', t.id, 'accesible_silla', t.accesible_silla,
                                                'motivo_no_accesible', t.motivo_no_accesible)) as feature
      from tramos t
      where t.geom && caja and t.accesible_silla in ('no', 'desconocido')
      union all
      select jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(n.geom)::jsonb,
               'properties', jsonb_build_object('capa', 'nodo', 'id', n.id, 'motivo', 'sin_rebaje'))
      from nodos n
      where n.geom && caja and n.kerb = 'raised'
    )
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(feature), '[]'::jsonb))
    from f);
end;
$$;
