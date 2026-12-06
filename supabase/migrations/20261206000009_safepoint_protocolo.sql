-- Safepoints con protocolo (spec §6.2 A5): ruta y safepoint_cercano devuelven protocolo y fuente_url
-- (de lugares.atributos, que llena el ETL desde etl/data/lugares_curados.json; null si no hay dato).

-- ruta: igual que en auditoria, con protocolo y fuente_url en cada safepoint.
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
           l.atributos -> 'protocolo' as protocolo, l.atributos ->> 'fuente_url' as fuente_url,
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
                                                   'lat', s.lat, 'lon', s.lon, 'protocolo', s.protocolo,
                                                   'fuente_url', s.fuente_url) order by s.dist), '[]'::jsonb)
      from (select * from sp order by dist limit 5) s))
  into res
  from tr;

  if jsonb_array_length(res -> 'geojson' -> 'features') = 0 then
    return jsonb_build_object('error', 'sin_ruta');
  end if;
  return res;
end;
$$;

-- (La corrección de nulos en con_protocolo se aplicó aparte, como `safepoint_protocolo_nulos`.)
-- safepoint_cercano: entre los candidatos con costo neuro <= 1,2 x el mínimo, prefiere uno con protocolo
-- (sala de calma, personal capacitado u hora silenciosa); si hay varios, el de menor costo.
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
  punto geometry := ST_SetSRID(ST_MakePoint(lon, lat), 4326);
  candidatos jsonb := '[]'::jsonb;
  minimo float8;
  elegido jsonb;
begin
  for sp in
    select l.id, l.nombre, l.tipo, ST_Y(l.geom) as sp_lat, ST_X(l.geom) as sp_lon,
           l.atributos -> 'protocolo' as protocolo, l.atributos ->> 'fuente_url' as fuente_url,
           coalesce((l.atributos -> 'protocolo' ->> 'sala_calma')::boolean, false)
             or coalesce((l.atributos -> 'protocolo' ->> 'personal_capacitado')::boolean, false)
             or coalesce(jsonb_typeof(l.atributos -> 'protocolo' -> 'hora_silenciosa') = 'object', false) as con_protocolo
    from lugares l
    where l.es_safepoint and ST_DWithin(l.geom::geography, punto::geography, 2000)
    order by l.geom <-> punto
    limit 10
  loop
    r := ruta(lat, lon, sp.sp_lat, sp.sp_lon, 'neuro');
    if not r ? 'error' then
      candidatos := candidatos || jsonb_build_array(jsonb_build_object(
        'costo', (r ->> 'costo')::float8, 'con_protocolo', sp.con_protocolo, 'ruta', r,
        'safepoint', jsonb_build_object('id', sp.id, 'nombre', sp.nombre, 'tipo', sp.tipo,
                                        'lat', sp.sp_lat, 'lon', sp.sp_lon,
                                        'protocolo', sp.protocolo, 'fuente_url', sp.fuente_url)));
    end if;
  end loop;
  if jsonb_array_length(candidatos) = 0 then
    return jsonb_build_object('error', 'sin_safepoint');
  end if;
  select min((c.v ->> 'costo')::float8) into minimo from jsonb_array_elements(candidatos) c(v);
  select c.v into elegido
  from jsonb_array_elements(candidatos) c(v)
  where (c.v ->> 'costo')::float8 <= minimo * 1.2
  order by (c.v ->> 'con_protocolo')::boolean desc, (c.v ->> 'costo')::float8
  limit 1;
  return jsonb_build_object('safepoint', elegido -> 'safepoint', 'ruta', elegido -> 'ruta');
end;
$$;

grant execute on function public.ruta(float8, float8, float8, float8, text) to anon, authenticated;
grant execute on function public.safepoint_cercano(float8, float8) to anon, authenticated;

-- capas: datos para que el front filtre comercios por categoría y accesibilidad (spec §6.2 A1), la estación
-- de cada ascensor (para estado_metro_estacion) y el rótulo de los curados (estado + fuente).
-- (Aplicado en Supabase como migración aparte, `capas_atributos`.)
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
        'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', g.place_id,
        'categoria', l.atributos ->> 'categoria', 'wheelchair', l.atributos ->> 'wheelchair',
        'toilets_wheelchair', l.atributos ->> 'toilets_wheelchair', 'estacion', l.atributos ->> 'estacion',
        'estado', l.atributos ->> 'estado', 'fuente_url', l.atributos ->> 'fuente_url'))
      order by l.id), '[]'::jsonb))
    from lugares l
    left join google_place_ids g on g.clave = l.clave
    where l.geom && caja);
end;
$$;
