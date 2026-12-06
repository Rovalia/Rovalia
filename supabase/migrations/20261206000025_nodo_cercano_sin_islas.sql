-- nodo_cercano no engancha en islas de la red.
--
-- Los caminos que el relevamiento graba en terreno se unen a un nodo existente solo si está a 12 m o
-- menos; con el GPS del celular (20-35 m de error en el campus UDD) varios quedaron sueltos, como
-- segmentos de dos nodos que no tocan la red. nodo_cercano tomaba el nodo más próximo sin mirar eso:
-- los lugares del campus caían en esas islas y la ruta respondía sin_ruta para cualquier perfil.
--
-- Ahora solo vale un nodo desde el que se alcanzan al menos 50 nodos (la red de verdad). La búsqueda
-- en anchura corta apenas junta 50, así que cuesta ~1 ms por punto. Fuera de las islas elige el
-- mismo nodo que antes.
create or replace function public.nodo_cercano(lat double precision, lon double precision)
returns bigint
language sql
stable
set search_path = public, extensions
as $$
  with p as (select ST_SetSRID(ST_MakePoint(lon, lat), 4326) as g),
  candidatos as (
    select n.id, ST_Distance(n.geom::geography, p.g::geography) as m
    from nodos n, p
    order by n.geom <-> p.g
    limit 30
  )
  select c.id from candidatos c
  where c.m <= 150
    and (select count(*) from (
          with recursive alcance(id) as (
            select c.id
            union
            select v.id from alcance a
            cross join lateral (select t.target as id from tramos t where t.source = a.id
                                union all
                                select t.source from tramos t where t.target = a.id) v
          )
          select 1 from alcance limit 50) s) >= 50
  order by c.m
  limit 1
$$;
