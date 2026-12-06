-- Ticket 02 (spec §7.4.1): perfil ciego.
-- · cruce_ciego: tipo de cruce según los nodos de sus extremos; null si el tramo no es un cruce.
-- · escalera_sin_pasamanos: highway=steps con handrail=no o sin dato.
-- · costo ciego: cruces sonoro ×1, semaforo_sin_sonido ×2, desconocido ×2,5, sin_semaforo ×4;
--   escalera sin pasamanos ×3; 'probable' ×1; eje_con_vereda_aparte ×5 (igual que silla).
-- · ruta() acepta 'ciego' y devuelve 'cruces': cuántos cruces de cada tipo tiene la ruta.
alter table public.tramos
  add column cruce_ciego text check (cruce_ciego in ('sonoro', 'semaforo_sin_sonido', 'sin_semaforo', 'desconocido')),
  add column escalera_sin_pasamanos bool not null default false;
alter table rovalia_test.tramos
  add column cruce_ciego text check (cruce_ciego in ('sonoro', 'semaforo_sin_sonido', 'sin_semaforo', 'desconocido')),
  add column escalera_sin_pasamanos bool not null default false;

create or replace function public.costo_tramo(t public.tramos, perfil text)
returns float8
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  return case perfil
    when 'silla' then
      case t.accesible_silla
        when 'si' then t.largo_m
        when 'probable' then t.largo_m * 1.2
        when 'desconocido' then t.largo_m * 3
        else -1
      end * (case when t.eje_con_vereda_aparte then 5 else 1 end)  -- -1 × 5 sigue negativo: excluido
    when 'ciego' then
      t.largo_m
        * (case t.cruce_ciego
             when 'sonoro' then 1
             when 'semaforo_sin_sonido' then 2
             when 'desconocido' then 2.5
             when 'sin_semaforo' then 4
             else 1
           end)
        * (case when t.escalera_sin_pasamanos then 3 else 1 end)
        * (case when t.eje_con_vereda_aparte then 5 else 1 end)
    when 'neuro' then
      t.largo_m * (1 + 2 * coalesce(t.ruido, 0.2) + 2 * coalesce(t.aglomeracion, 0))
    when 'mayor' then
      t.largo_m * (1 + 0.1 * greatest(coalesce(t.pendiente_pct, 0), 0))
                * (case when t.banca_cerca then 1 else 1.3 end)
    when 'normal' then t.largo_m
    else null
  end;
end;
$$;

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
  if perfil is null or perfil not in ('silla', 'ciego', 'neuro', 'mayor', 'normal') then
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
      'largo_m', 0, 'costo', 0, 'ruido_medio', null, 'tramos_probables', 0, 'tramos_desconocidos', 0,
      'cruces', jsonb_build_object('sonoro', 0, 'semaforo_sin_sonido', 0, 'sin_semaforo', 0, 'desconocido', 0),
      'safepoints', '[]'::jsonb);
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
  -- Un cruce partido en varios tramos seguidos (p. ej. en el nodo del medio de la calzada) cuenta una vez.
  cr as (
    select tr.cruce_ciego,
           tr.cruce_ciego is distinct from lag(tr.cruce_ciego) over (order by tr.seq) as empieza
    from tr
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
            'aglomeracion', tr.aglomeracion, 'pendiente_pct', tr.pendiente_pct,
            'eje_con_vereda_aparte', tr.eje_con_vereda_aparte, 'cruce_ciego', tr.cruce_ciego))
        order by tr.seq), '[]'::jsonb)),
    'largo_m', coalesce(sum(tr.largo_m), 0),
    'costo', coalesce(sum(tr.costo_paso), 0),
    'ruido_medio', sum(coalesce(tr.ruido, 0.2) * tr.largo_m) / nullif(sum(tr.largo_m), 0),
    'tramos_probables', count(*) filter (where tr.accesible_silla = 'probable'),
    'tramos_desconocidos', count(*) filter (where tr.accesible_silla = 'desconocido'),
    'cruces', (
      select jsonb_build_object(
        'sonoro', count(*) filter (where cruce_ciego = 'sonoro'),
        'semaforo_sin_sonido', count(*) filter (where cruce_ciego = 'semaforo_sin_sonido'),
        'sin_semaforo', count(*) filter (where cruce_ciego = 'sin_semaforo'),
        'desconocido', count(*) filter (where cruce_ciego = 'desconocido'))
      from cr where empieza and cruce_ciego is not null),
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
