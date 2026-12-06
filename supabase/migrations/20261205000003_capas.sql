-- ruta: agrega 'costo' (suma del costo del perfil), que usa safepoint_cercano.
create or replace function public.ruta(o_lat float8, o_lon float8, d_lat float8, d_lon float8, perfil text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  o_id bigint;
  d_id bigint;
  caja geometry;
  res jsonb;
begin
  if perfil is null or perfil not in ('silla', 'neuro', 'mayor', 'normal') then
    raise exception 'perfil_invalido';
  end if;

  o_id := nodo_cercano(o_lat, o_lon);
  d_id := nodo_cercano(d_lat, d_lon);
  if o_id is null or d_id is null then
    return jsonb_build_object('error', 'fuera_de_area');
  end if;

  if o_id = d_id then
    return jsonb_build_object(
      'perfil', perfil,
      'geojson', jsonb_build_object('type', 'FeatureCollection', 'features', '[]'::jsonb),
      'largo_m', 0, 'costo', 0, 'ruido_medio', null, 'tramos_desconocidos', 0, 'safepoints', '[]'::jsonb);
  end if;

  caja := ST_Expand(ST_Envelope(ST_Collect(
            ST_SetSRID(ST_MakePoint(o_lon, o_lat), 4326),
            ST_SetSRID(ST_MakePoint(d_lon, d_lat), 4326))), 0.015);

  with camino as (
    select p.seq, p.node, p.edge, p.cost
    from pgr_dijkstra(
      format('select t.id, t.source, t.target, costo_tramo(t, %L) as cost, costo_tramo(t, %L) as reverse_cost
              from tramos t where t.geom && %L::geometry', perfil, perfil, caja),
      o_id, d_id, directed := false) p
  ),
  tr as (
    select t.*, c.seq, c.cost as costo_paso
    from camino c join tramos t on t.id = c.edge
  ),
  sp as (
    select distinct on (l.id) l.id, l.nombre, l.tipo, ST_Y(l.geom) as lat, ST_X(l.geom) as lon,
           coalesce((r.atributos ->> 'distancia_m')::float8, 0) as dist
    from camino c
    join relaciones r on r.destino_tipo = 'nodo' and r.destino_id = c.node and r.tipo = 'cerca_de'
    join lugares l on l.id = r.origen_id and l.es_safepoint
    order by l.id, dist
  )
  select jsonb_build_object(
    'perfil', perfil,
    'geojson', jsonb_build_object(
      'type', 'FeatureCollection',
      'features', coalesce(jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', ST_AsGeoJSON(tr.geom)::jsonb,
          'properties', jsonb_build_object(
            'id', tr.id, 'accesible_silla', tr.accesible_silla, 'ruido', tr.ruido,
            'aglomeracion', tr.aglomeracion, 'pendiente_pct', tr.pendiente_pct))
        order by tr.seq), '[]'::jsonb)),
    'largo_m', coalesce(sum(tr.largo_m), 0),
    'costo', coalesce(sum(tr.costo_paso), 0),
    'ruido_medio', sum(coalesce(tr.ruido, 0.2) * tr.largo_m) / nullif(sum(tr.largo_m), 0),
    'tramos_desconocidos', count(*) filter (where tr.accesible_silla = 'desconocido'),
    'safepoints', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'tipo', s.tipo,
                                                   'lat', s.lat, 'lon', s.lon) order by s.dist), '[]'::jsonb)
      from (select * from sp order by dist limit 5) s))
  into res
  from tr;

  if jsonb_array_length(res -> 'geojson' -> 'features') = 0 then
    return jsonb_build_object('error', 'sin_ruta');
  end if;
  return res;
end;
$$;


-- Capas para el mapa y la vista de quien planifica. Recuadros grandes se rechazan:
-- protegen la API de consultas de toda el área (el front pide "acerca el mapa").
create or replace function public.validar_bbox(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns geometry
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  if max_lat - min_lat > 0.1 or max_lon - min_lon > 0.1 or max_lat < min_lat or max_lon < min_lon then
    raise exception 'bbox_muy_grande';
  end if;
  return ST_MakeEnvelope(min_lon, min_lat, max_lon, max_lat, 4326);
end;
$$;

create or replace function public.capas(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
    'type', 'Feature',
    'geometry', ST_AsGeoJSON(l.geom)::jsonb,
    'properties', jsonb_build_object(
      'id', l.id, 'tipo', l.tipo, 'nombre', l.nombre, 'es_safepoint', l.es_safepoint,
      'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', l.google_place_id))
    order by l.id), '[]'::jsonb))
  from lugares l
  where l.geom && validar_bbox(min_lat, min_lon, max_lat, max_lon)
$$;

create or replace function public.puntos_falla(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with caja as (select validar_bbox(min_lat, min_lon, max_lat, max_lon) as g),
  f as (
    select jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(t.geom)::jsonb,
             'properties', jsonb_build_object('capa', 'tramo', 'id', t.id, 'accesible_silla', t.accesible_silla,
                                              'motivo_no_accesible', t.motivo_no_accesible)) as feature
    from tramos t, caja
    where t.geom && caja.g and t.accesible_silla in ('no', 'desconocido')
    union all
    select jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(n.geom)::jsonb,
             'properties', jsonb_build_object('capa', 'nodo', 'id', n.id, 'motivo', 'sin_rebaje'))
    from nodos n, caja
    where n.geom && caja.g and n.kerb = 'raised'
  )
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(feature), '[]'::jsonb))
  from f
$$;

-- SOS (spec §8.1): de los 10 safepoints más cercanos en línea recta (≤ 2 km), el de menor
-- costo neuro (la ruta más tranquila, no la más corta).
create or replace function public.safepoint_cercano(lat float8, lon float8)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  sp record;
  r jsonb;
  mejor jsonb;
  mejor_sp record;
  punto geometry := ST_SetSRID(ST_MakePoint(lon, lat), 4326);
begin
  for sp in
    select l.id, l.nombre, l.tipo, ST_Y(l.geom) as sp_lat, ST_X(l.geom) as sp_lon
    from lugares l
    where l.es_safepoint and ST_DWithin(l.geom::geography, punto::geography, 2000)
    order by l.geom <-> punto
    limit 10
  loop
    r := ruta(lat, lon, sp.sp_lat, sp.sp_lon, 'neuro');
    if not r ? 'error' and (mejor is null or (r ->> 'costo')::float8 < (mejor ->> 'costo')::float8) then
      mejor := r;
      mejor_sp := sp;
    end if;
  end loop;
  if mejor is null then
    return jsonb_build_object('error', 'sin_safepoint');
  end if;
  return jsonb_build_object(
    'safepoint', jsonb_build_object('id', mejor_sp.id, 'nombre', mejor_sp.nombre, 'tipo', mejor_sp.tipo,
                                    'lat', mejor_sp.sp_lat, 'lon', mejor_sp.sp_lon),
    'ruta', mejor);
end;
$$;

grant execute on function public.validar_bbox(float8, float8, float8, float8) to anon, authenticated;
grant execute on function public.capas(float8, float8, float8, float8) to anon, authenticated;
grant execute on function public.puntos_falla(float8, float8, float8, float8) to anon, authenticated;
grant execute on function public.safepoint_cercano(float8, float8) to anon, authenticated;
