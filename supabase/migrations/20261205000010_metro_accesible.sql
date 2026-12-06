-- Ticket 04 (spec §7.4.2): ruta_metro accesible.
-- · silla: una estación sirve solo si sus andenes en el sentido del viaje son accesibles (también los de la
--   combinación), y la caminata termina en el acceso con wheelchair=yes (el que tiene elevator=yes, si hay).
-- · Demás perfiles: cualquier andén; la caminata termina en el acceso más cercano.
-- · Sin accesos etiquetados (lugares tipo 'acceso_metro' de OSM): centro de la estación, y la respuesta lo marca.

drop function public.viaje_metro(text, text);

create or replace function public.viaje_metro(a text, b text, solo_accesibles bool default false)
returns jsonb
language sql
stable
set search_path = public, extensions
as $$
  with an as (
    select * from metro_andenes where not solo_accesibles or accesible
  ), directo as (
    select pb.offset_s - pa.offset_s as tiempo_s, array[pa.linea] as lineas, null::text as combinacion,
           pa.stop_id as anden_subida, pb.stop_id as anden_bajada, ST_MakeLine(pa.geom, pb.geom) as geom
    from an pa
    join an pb on pb.linea = pa.linea and pb.sentido = pa.sentido and pb.orden > pa.orden
    where pa.estacion = a and pb.estacion = b
  ), combinado as (
    select (x1.offset_s - pa.offset_s) + 300 + (pb.offset_s - x2.offset_s), array[pa.linea, x2.linea], x1.estacion,
           pa.stop_id, pb.stop_id, ST_MakeLine(array[pa.geom, x1.geom, pb.geom])
    from an pa
    join an x1 on x1.linea = pa.linea and x1.sentido = pa.sentido and x1.orden > pa.orden
    join an x2 on x2.estacion = x1.estacion and x2.linea <> pa.linea
    join an pb on pb.linea = x2.linea and pb.sentido = x2.sentido and pb.orden > x2.orden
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

-- Acceso de la estación donde termina la caminata, visto desde (lat, lon). null si no hay uno que sirva.
create or replace function public.acceso_estacion(estacion text, perfil text, lat float8, lon float8)
returns jsonb
language sql
stable
set search_path = public, extensions
as $$
  select jsonb_build_object('id', l.id, 'ref', l.atributos ->> 'ref', 'nombre', l.nombre,
                            'wheelchair', l.atributos ->> 'wheelchair', 'elevator', l.atributos ->> 'elevator',
                            'lat', ST_Y(l.geom), 'lon', ST_X(l.geom))
  from lugares l
  where l.tipo = 'acceso_metro' and l.atributos ->> 'estacion' = acceso_estacion.estacion
    and (perfil <> 'silla' or l.atributos ->> 'wheelchair' = 'yes')
  order by coalesce(perfil = 'silla' and l.atributos ->> 'elevator' = 'yes', false) desc,
           ST_Distance(l.geom::geography, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography)
  limit 1
$$;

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
  acc_a jsonb;
  acc_b jsonb;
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
    acc_a := acceso_estacion(ea.estacion, perfil, o_lat, o_lon);
    ida := ruta(o_lat, o_lon, coalesce((acc_a ->> 'lat')::float8, ea.lat), coalesce((acc_a ->> 'lon')::float8, ea.lon), perfil);
    continue when ida ? 'error';
    for eb in select * from estaciones_cerca(d_lat, d_lon) loop
      hay_destino := true;
      continue when eb.estacion = ea.estacion;
      viaje := viaje_metro(ea.estacion, eb.estacion, perfil = 'silla');
      continue when viaje is null;
      acc_b := acceso_estacion(eb.estacion, perfil, d_lat, d_lon);
      if not vueltas ? eb.estacion then
        vueltas := vueltas || jsonb_build_object(eb.estacion,
          ruta(coalesce((acc_b ->> 'lat')::float8, eb.lat), coalesce((acc_b ->> 'lon')::float8, eb.lon), d_lat, d_lon, perfil));
      end if;
      vuelta := vueltas -> eb.estacion;
      continue when vuelta ? 'error';
      costo := (ida ->> 'costo')::float8 + (viaje ->> 'tiempo_s')::float8 * vel + (vuelta ->> 'costo')::float8;
      if mejor_costo is null or costo < mejor_costo then
        mejor_costo := costo;
        mejor := jsonb_build_object(
          'estaciones', jsonb_build_object('subida', ea.estacion, 'bajada', eb.estacion),
          'sin_acceso_etiquetado', to_jsonb(array_remove(array[
             case when acc_a is null then ea.estacion end, case when acc_b is null then eb.estacion end], null)),
          'largo_a_pie_m', (ida ->> 'largo_m')::float8 + (vuelta ->> 'largo_m')::float8,
          'segmentos', jsonb_build_array(
            jsonb_build_object('tipo', 'a_pie', 'ruta', ida),
            viaje || jsonb_build_object('tipo', 'metro', 'desde', ea.nombre, 'hasta', eb.nombre,
                                        'acceso_subida', acc_a, 'acceso_bajada', acc_b),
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

grant execute on function public.viaje_metro(text, text, bool) to anon, authenticated;
grant execute on function public.acceso_estacion(text, text, float8, float8) to anon, authenticated;
