-- Avisos por puesto: cada aviso de ruta_recinto dice junto a qué puesto aparece la zona y cuál fue la
-- última baliza antes de ella. Las medidas del salón son estimadas, así que la app no debe anunciar
-- metros ("a 12 m"), sino puestos ("a la altura de A33"), que están impresos en el salón.
-- `a_m` se mantiene solo para ordenar los avisos.

-- Ruta dentro de un recinto. origen y destino: código de baliza o de puesto.
-- Devuelve los puntos en orden, las balizas por las que pasa y los avisos de zonas con la distancia
-- (desde el origen) a la que aparecen. Las zonas activas que la ruta no toca van en `evitadas`.
-- Si el recinto está georreferenciado, cada punto trae también lat/lon (si no, vienen null).
-- Cada aviso dice junto a qué puesto aparece la zona (`puesto`) y la última baliza antes de ella
-- (`baliza_previa`): los metros son estimados, los números de puesto están impresos en el salón.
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
  tr as (  -- tramos en orden, con la distancia recorrida al empezar cada uno y el nodo por donde se entra
    select c.seq, c.node as desde_nodo, n.geom as desde_geom, t.*,
           coalesce(sum(t.largo_m) over (order by c.seq rows between unbounded preceding and 1 preceding), 0) as desde_m
    from camino c join recinto_tramos t on t.id = c.edge join recinto_nodos n on n.id = c.node
  ),
  toca as (  -- primera vez que la ruta pasa por (o junto a) cada zona activa
    select distinct on (z.id) z.id, z.codigo, z.tipo, z.nombre, z.mensaje, z.severidad,
           tr.desde_m + tr.largo_m / 2 as a_m, tr.seq,
           -- Puesto de referencia: el más cercano a 1 m de entrar al tramo, en el sentido de la marcha;
           -- en empate (un puesto a cada lado del pasillo), el que está más cerca de la zona.
           (select p.codigo from recinto_puestos p
            where p.recinto_id = recinto
            order by ST_Distance(p.geom, ST_LineInterpolatePoint(
                       case when ST_Equals(ST_StartPoint(tr.geom), tr.desde_geom) then tr.geom else ST_Reverse(tr.geom) end,
                       least(1, 1 / tr.largo_m))),
                     ST_Distance(p.geom, z.geom), p.codigo
            limit 1) as puesto,
           (select n.baliza from camino c join recinto_nodos n on n.id = c.node
            where c.seq <= tr.seq and n.baliza is not null order by c.seq desc limit 1) as baliza_previa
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
                  'puesto', puesto, 'baliza_previa', baliza_previa,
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
