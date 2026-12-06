-- Georreferencia de los recintos: dónde está el salón en el mapa de la ciudad.
-- La ruta sigue en metros locales (adentro el celular se ubica por las balizas, no por GPS); esto sirve
-- para dibujar el salón sobre MapLibre y, más adelante, para unir una ruta por la calle con la de adentro.
--
-- · recintos.origen: lat/lon del punto (0, 0) del plano, la esquina de arriba del escenario.
-- · recintos.giro_grados: rumbo del eje x del plano (del escenario hacia el fondo), en grados desde el
--   norte y en sentido horario (0 = el fondo queda al norte, 90 = al este). El eje y del plano ("hacia
--   abajo") queda 90° a la derecha del eje x.

alter table public.recintos
  add column origen extensions.geometry(Point, 4326),
  add column giro_grados float8 not null default 0 check (giro_grados >= 0 and giro_grados < 360);

-- Pasa una geometría del plano (metros, SRID 0) a lat/lon. Null si el recinto no tiene origen.
-- Rota y traslada en UTM 19S (EPSG:32719, el CRS en metros del ETL); el rumbo se corrige por la
-- convergencia de la cuadrícula para que giro_grados sea respecto del norte verdadero.
create or replace function public.recinto_a_wgs84(recinto text, g extensions.geometry)
returns extensions.geometry
language sql
stable
set search_path = public, extensions
as $$
  select ST_Transform(ST_SetSRID(ST_Affine(ST_Force2D(g), sin(s.b), cos(s.b), cos(s.b), -sin(s.b), ST_X(s.o), ST_Y(s.o)), 32719), 4326)
  from (
    select o,
           radians(r.giro_grados)
             + ST_Azimuth(o, ST_Transform(ST_Project(r.origen::geography, 100, 0)::geometry, 32719)) as b
    from recintos r
    cross join lateral (select ST_Transform(r.origen, 32719) as o) t
    where r.id = recinto_a_wgs84.recinto and r.origen is not null
  ) s
$$;

-- El salón como FeatureCollection en lat/lon para MapLibre: puestos, zonas y balizas.
-- properties.capa = 'puesto' | 'zona' | 'baliza'. {"error":"sin_georreferencia"} si falta el origen.
create or replace function public.capa_recinto(recinto text)
returns jsonb
language sql
stable
set search_path = public, extensions
as $$
  select case
    when not exists (select 1 from recintos r where r.id = capa_recinto.recinto and r.origen is not null)
      then jsonb_build_object('error', 'sin_georreferencia')
    else jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((
      select jsonb_agg(f) from (
        select jsonb_build_object('type', 'Feature',
                 'geometry', ST_AsGeoJSON(recinto_a_wgs84(capa_recinto.recinto, p.geom), 7)::jsonb,
                 'properties', jsonb_build_object('capa', 'puesto', 'codigo', p.codigo, 'nombre', p.nombre)) as f
        from recinto_puestos p where p.recinto_id = capa_recinto.recinto
        union all
        select jsonb_build_object('type', 'Feature',
                 'geometry', ST_AsGeoJSON(recinto_a_wgs84(capa_recinto.recinto, z.geom), 7)::jsonb,
                 'properties', jsonb_build_object('capa', 'zona', 'codigo', z.codigo, 'tipo', z.tipo, 'nombre', z.nombre,
                                                  'activa', z.activa, 'dinamica', z.dinamica, 'severidad', z.severidad))
        from recinto_zonas z where z.recinto_id = capa_recinto.recinto
        union all
        select jsonb_build_object('type', 'Feature',
                 'geometry', ST_AsGeoJSON(recinto_a_wgs84(capa_recinto.recinto, n.geom), 7)::jsonb,
                 'properties', jsonb_build_object('capa', 'baliza', 'baliza', n.baliza))
        from recinto_nodos n where n.recinto_id = capa_recinto.recinto and n.baliza is not null
      ) x), '[]'::jsonb))
  end
$$;

-- Ruta dentro de un recinto. origen y destino: código de baliza o de puesto.
-- Devuelve los puntos en orden, las balizas por las que pasa y los avisos de zonas con la distancia
-- (desde el origen) a la que aparecen. Las zonas activas que la ruta no toca van en `evitadas`.
-- Si el recinto está georreferenciado, cada punto trae también lat/lon (si no, vienen null).
create or replace function public.ruta_recinto(recinto text, origen text, destino text, perfil text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  o_id bigint;
  d_id bigint;
  margen float8;
  res jsonb;
begin
  if perfil is null or perfil not in ('silla', 'ciego', 'neuro', 'mayor', 'normal') then
    raise exception 'perfil_invalido';
  end if;
  select r.margen_zona_m into margen from recintos r where r.id = recinto;
  if margen is null then
    return jsonb_build_object('error', 'recinto_desconocido');
  end if;
  o_id := nodo_recinto(recinto, origen);
  d_id := nodo_recinto(recinto, destino);
  if o_id is null or d_id is null then
    return jsonb_build_object('error', 'punto_desconocido',
                              'codigo', case when o_id is null then origen else destino end);
  end if;

  if o_id = d_id then
    return jsonb_build_object('perfil', perfil, 'largo_m', 0, 'costo', 0,
      'puntos', jsonb_build_array((select jsonb_build_object('x', ST_X(n.geom), 'y', ST_Y(n.geom), 'baliza', n.baliza,
                                                             'lat', round(ST_Y(w.geom)::numeric, 7), 'lon', round(ST_X(w.geom)::numeric, 7))
                                   from recinto_nodos n cross join lateral (select recinto_a_wgs84(recinto, n.geom) as geom) w
                                   where n.id = o_id)),
      'balizas', (select coalesce(jsonb_agg(n.baliza), '[]'::jsonb) from recinto_nodos n where n.id = o_id and n.baliza is not null),
      'avisos', '[]'::jsonb, 'evitadas', '[]'::jsonb);
  end if;

  with camino as (
    select p.seq, p.node, p.edge, p.cost
    from pgr_dijkstra(
      format('select t.id, t.source, t.target, costo_tramo_recinto(t, %L) as cost,
                     costo_tramo_recinto(t, %L) as reverse_cost
              from recinto_tramos t where t.recinto_id = %L', perfil, perfil, recinto),
      o_id, d_id, directed := false) p
  ),
  tr as (  -- tramos en orden, con la distancia recorrida al empezar cada uno
    select c.seq, t.*,
           coalesce(sum(t.largo_m) over (order by c.seq rows between unbounded preceding and 1 preceding), 0) as desde_m
    from camino c join recinto_tramos t on t.id = c.edge
  ),
  toca as (  -- primera vez que la ruta pasa por (o junto a) cada zona activa
    select distinct on (z.id) z.id, z.codigo, z.tipo, z.nombre, z.mensaje, z.severidad,
           tr.desde_m + tr.largo_m / 2 as a_m
    from recinto_zonas z
    join tr on ST_DWithin(ST_LineInterpolatePoint(tr.geom, 0.5), z.geom,
                          margen + case when z.tipo in ('zona_silenciosa', 'lugar_con_protocolo') then 1 else 0 end)
    where z.recinto_id = recinto and z.activa
    order by z.id, tr.seq
  )
  select jsonb_build_object(
    'perfil', perfil,
    'largo_m', (select round(sum(largo_m)::numeric, 1) from tr),
    'costo', (select round(sum(c.cost)::numeric, 1) from camino c where c.edge > 0),
    'puntos', (select jsonb_agg(jsonb_build_object('x', round(ST_X(n.geom)::numeric, 2), 'y', round(ST_Y(n.geom)::numeric, 2),
                                                   'baliza', n.baliza,
                                                   'lat', round(ST_Y(w.geom)::numeric, 7), 'lon', round(ST_X(w.geom)::numeric, 7))
                                order by c.seq)
               from camino c join recinto_nodos n on n.id = c.node
               cross join lateral (select recinto_a_wgs84(recinto, n.geom) as geom) w),
    'balizas', (select coalesce(jsonb_agg(n.baliza order by c.seq), '[]'::jsonb)
                from camino c join recinto_nodos n on n.id = c.node where n.baliza is not null),
    'avisos', (select coalesce(jsonb_agg(jsonb_build_object(
                  'codigo', codigo, 'tipo', tipo, 'nombre', nombre, 'mensaje', mensaje,
                  'refugio', tipo in ('zona_silenciosa', 'lugar_con_protocolo'),
                  'a_m', round(a_m::numeric, 1)) order by a_m), '[]'::jsonb) from toca),
    'evitadas', (select coalesce(jsonb_agg(jsonb_build_object('codigo', z.codigo, 'tipo', z.tipo, 'nombre', z.nombre)
                                           order by z.codigo), '[]'::jsonb)
                 from recinto_zonas z
                 where z.recinto_id = recinto and z.activa
                   and z.tipo in ('congestion', 'accidente', 'ruido')
                   and not exists (select 1 from toca where toca.id = z.id)))
  into res;

  if res ->> 'largo_m' is null then
    return jsonb_build_object('error', 'sin_ruta');
  end if;
  return res;
end;
$$;

grant execute on function public.recinto_a_wgs84(text, extensions.geometry) to anon, authenticated;
grant execute on function public.capa_recinto(text) to anon, authenticated;
