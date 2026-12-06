-- Ticket 03 (spec §7.4.2): ruta combinada a pie → Metro → a pie.
-- No toca tramos ni costo_tramo: usa ruta() para las caminatas.

-- Andenes de Metro desde Croma (Red Movilidad), cargados por el ETL desde etl/data/metro_andenes.json.
create table public.metro_andenes (
  stop_id text primary key,              -- andén, p. ej. 'TB_L1_V2'
  estacion text not null,                -- estación (parent_station de Croma), p. ej. 'TB-TOB'
  nombre text,
  linea text not null,
  sentido text not null,                 -- headsign del recorrido, p. ej. 'Pajaritos'
  orden int not null,                    -- posición en el recorrido de ese sentido
  offset_s int not null,                 -- segundos desde el inicio del recorrido
  accesible bool,                        -- wheelchair_boarding = 'accessible' en Croma
  geom extensions.geometry(Point, 4326) not null
);
create index metro_andenes_estacion_idx on public.metro_andenes (estacion);
create index metro_andenes_geom_idx on public.metro_andenes using gist (geom);
alter table public.metro_andenes enable row level security;
create policy metro_andenes_lectura on public.metro_andenes for select to anon, authenticated using (true);
grant select on public.metro_andenes to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.metro_andenes from anon, authenticated;

create table rovalia_test.metro_andenes (like public.metro_andenes including all);

-- Estaciones a ≤ radio_m de un punto, de la más cercana a la más lejana; el centro es el de sus andenes.
create or replace function public.estaciones_cerca(lat float8, lon float8, n int default 3, radio_m float8 default 1000)
returns table (estacion text, nombre text, lat float8, lon float8, dist_m float8)
language sql
stable
set search_path = public, extensions
as $$
  with e as (
    select a.estacion, min(a.nombre) as nombre, ST_Centroid(ST_Collect(a.geom)) as g
    from metro_andenes a
    group by a.estacion
  ), p as (select ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography as g)
  select e.estacion, e.nombre, ST_Y(e.g), ST_X(e.g), ST_Distance(e.g::geography, p.g)
  from e, p
  where ST_DWithin(e.g::geography, p.g, radio_m)
  order by 5
  limit n
$$;

-- El viaje en tren más rápido de la estación a a la b: directo, o con una combinación (+ 300 s).
-- Solo en el sentido del viaje (orden creciente dentro de un mismo recorrido). null si no hay.
create or replace function public.viaje_metro(a text, b text)
returns jsonb
language sql
stable
set search_path = public, extensions
as $$
  with directo as (
    select pb.offset_s - pa.offset_s as tiempo_s, array[pa.linea] as lineas, null::text as combinacion,
           pa.stop_id as anden_subida, pb.stop_id as anden_bajada, ST_MakeLine(pa.geom, pb.geom) as geom
    from metro_andenes pa
    join metro_andenes pb on pb.linea = pa.linea and pb.sentido = pa.sentido and pb.orden > pa.orden
    where pa.estacion = a and pb.estacion = b
  ), combinado as (
    select (x1.offset_s - pa.offset_s) + 300 + (pb.offset_s - x2.offset_s), array[pa.linea, x2.linea], x1.estacion,
           pa.stop_id, pb.stop_id, ST_MakeLine(array[pa.geom, x1.geom, pb.geom])
    from metro_andenes pa
    join metro_andenes x1 on x1.linea = pa.linea and x1.sentido = pa.sentido and x1.orden > pa.orden
    join metro_andenes x2 on x2.estacion = x1.estacion and x2.linea <> pa.linea
    join metro_andenes pb on pb.linea = x2.linea and pb.sentido = x2.sentido and pb.orden > x2.orden
    where pa.estacion = a and pb.estacion = b and x1.estacion not in (a, b)
  )
  select jsonb_build_object(
    'tiempo_s', v.tiempo_s, 'lineas', to_jsonb(v.lineas), 'combinaciones', cardinality(v.lineas) - 1,
    'combinacion', v.combinacion, 'anden_subida', v.anden_subida, 'anden_bajada', v.anden_bajada,
    'geojson', ST_AsGeoJSON(v.geom)::jsonb)
  from (select * from directo union all select * from combinado) v
  order by v.tiempo_s
  limit 1
$$;

-- Evalúa los pares entre las 3 estaciones más cercanas al origen y las 3 más cercanas al destino:
-- ruta(origen → estación A) + tren + ruta(estación B → destino). El tiempo en tren se pasa a metros
-- equivalentes con la velocidad de caminata del perfil, para sumarlo al costo de las caminatas.
create or replace function public.ruta_metro(o_lat float8, o_lon float8, d_lat float8, d_lon float8, perfil text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  vel float8;
  ea record;
  eb record;
  ida jsonb;
  vuelta jsonb;
  vueltas jsonb := '{}';
  viaje jsonb;
  costo float8;
  mejor jsonb;
  mejor_costo float8;
  directa jsonb;
  hay_origen bool := false;
  hay_destino bool := false;
begin
  if perfil is null or perfil not in ('silla', 'ciego', 'neuro', 'mayor', 'normal') then
    raise exception 'perfil_invalido';
  end if;
  vel := case perfil when 'silla' then 0.8 when 'mayor' then 0.9 else 1.2 end;

  for ea in select * from estaciones_cerca(o_lat, o_lon) loop
    hay_origen := true;
    ida := ruta(o_lat, o_lon, ea.lat, ea.lon, perfil);
    continue when ida ? 'error';
    for eb in select * from estaciones_cerca(d_lat, d_lon) loop
      hay_destino := true;
      continue when eb.estacion = ea.estacion;
      viaje := viaje_metro(ea.estacion, eb.estacion);
      continue when viaje is null;
      if not vueltas ? eb.estacion then
        vueltas := vueltas || jsonb_build_object(eb.estacion, ruta(eb.lat, eb.lon, d_lat, d_lon, perfil));
      end if;
      vuelta := vueltas -> eb.estacion;
      continue when vuelta ? 'error';
      costo := (ida ->> 'costo')::float8 + (viaje ->> 'tiempo_s')::float8 * vel + (vuelta ->> 'costo')::float8;
      if mejor_costo is null or costo < mejor_costo then
        mejor_costo := costo;
        mejor := jsonb_build_object(
          'estaciones', jsonb_build_object('subida', ea.estacion, 'bajada', eb.estacion),
          'largo_a_pie_m', (ida ->> 'largo_m')::float8 + (vuelta ->> 'largo_m')::float8,
          'segmentos', jsonb_build_array(
            jsonb_build_object('tipo', 'a_pie', 'ruta', ida),
            viaje || jsonb_build_object('tipo', 'metro', 'desde', ea.nombre, 'hasta', eb.nombre),
            jsonb_build_object('tipo', 'a_pie', 'ruta', vuelta)));
      end if;
    end loop;
  end loop;

  if not hay_origen or not hay_destino then
    return jsonb_build_object('error', 'sin_estaciones');
  end if;
  if mejor is null then
    return jsonb_build_object('error', 'sin_ruta_metro');
  end if;

  directa := ruta(o_lat, o_lon, d_lat, d_lon, perfil);
  return mejor || jsonb_build_object(
    'perfil', perfil,
    'costo', mejor_costo,
    'tiempo_metro_s', (mejor -> 'segmentos' -> 1 ->> 'tiempo_s')::int,
    'recomendada', case when directa ? 'error' or mejor_costo < (directa ->> 'costo')::float8 then 'metro' else 'a_pie' end,
    'solo_a_pie', directa);
end;
$$;

grant execute on function public.estaciones_cerca(float8, float8, int, float8) to anon, authenticated;
grant execute on function public.viaje_metro(text, text) to anon, authenticated;
grant execute on function public.ruta_metro(float8, float8, float8, float8, text) to anon, authenticated;
