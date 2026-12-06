-- Ajustes tras la auditoría con datos reales.

-- Los roles de la API solo leen.
revoke insert, update, delete, truncate, references, trigger
  on public.nodos, public.tramos, public.lugares, public.relaciones from anon, authenticated;

-- nodo_cercano: KNN puro (usa el índice y para en el primero) y la distancia se compara afuera.
-- Antes, con un punto fuera del área, el filtro ST_DWithin dentro del KNN recorría todo el índice.
create or replace function public.nodo_cercano(lat float8, lon float8)
returns bigint
language sql
stable
set search_path = public, extensions
as $$
  select c.id
  from (
    select n.id, n.geom
    from nodos n
    order by n.geom <-> ST_SetSRID(ST_MakePoint(lon, lat), 4326)
    limit 1
  ) c
  where ST_DWithin(c.geom::geography, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography, 150)
$$;

-- ruta: error 'muy_lejos' si origen y destino están a más de 10 km en línea recta.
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

  -- Caminando, más de 10 km no tiene sentido, y el Dijkstra recorrería casi toda la red.
  if ST_DistanceSphere(ST_MakePoint(o_lon, o_lat), ST_MakePoint(d_lon, d_lat)) > 10000 then
    return jsonb_build_object('error', 'muy_lejos');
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
