-- Ticket 05: puntos_falla agrega la capa 'anden': andenes de Metro no accesibles (Croma) en el recuadro,
-- con su estación, línea y sentido (p. ej. Salvador hacia Los Domínicos).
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
      union all
      select jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(a.geom)::jsonb,
               'properties', jsonb_build_object('capa', 'anden', 'stop_id', a.stop_id, 'estacion', a.estacion,
                                                'nombre', a.nombre, 'linea', a.linea, 'sentido', a.sentido))
      from metro_andenes a
      where a.geom && caja and a.accesible = false
    )
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(feature), '[]'::jsonb))
    from f);
end;
$$;
