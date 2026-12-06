-- capas: los accesos de Metro traen su estación, referencia, wheelchair y elevator (null en los demás tipos),
-- para que el mapa muestre cuál tiene ascensor.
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
        'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', l.google_place_id,
        'estacion', l.atributos ->> 'estacion', 'ref', l.atributos ->> 'ref',
        'wheelchair', l.atributos ->> 'wheelchair', 'elevator', l.atributos ->> 'elevator'))
      order by l.id), '[]'::jsonb))
    from lugares l
    where l.geom && caja);
end;
$$;
