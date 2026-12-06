-- nodo_cercano: el KNN con <-> sobre geometry 4326 ordena por grados, y a -33,4° un grado de
-- longitud mide ~0,83 de uno de latitud. Se toman los 5 más cercanos en grados (usa el índice)
-- y entre ellos se elige el más cercano en metros.
create or replace function public.nodo_cercano(lat float8, lon float8)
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
    limit 5
  )
  select id from candidatos where m <= 150 order by m limit 1
$$;
