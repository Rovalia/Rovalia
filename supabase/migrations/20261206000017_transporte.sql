-- Transporte público en las rutas: Metro y micros (GTFS de DTPM) sumados al grafo peatonal.
-- Lo carga `python -m rovalia_etl.transporte`. Modelo por frecuencias: cada línea y sentido es un patrón con
-- su secuencia de paradas en el área, el tiempo entre paradas y la espera media de día hábil.
--
--   nodo de calle ──acceso── parada ──subir (espera)──► parada del patrón ──viaje──► … ──bajar──► parada
--
-- Ids negativos para nodos y aristas del transporte (los de la calle son ids de OSM, positivos).

create table public.transporte_lineas (
  id text primary key,
  nombre text not null,
  descripcion text,
  modo text not null check (modo in ('metro', 'bus')),
  color text not null
);

create table public.transporte_paradas (
  id text primary key,
  nombre text not null,
  geom extensions.geometry(Point, 4326) not null,
  modo text not null check (modo in ('metro', 'bus')),
  accesible text not null check (accesible in ('si', 'no', 'desconocido')),
  grafo_id bigint not null unique check (grafo_id < 0),
  nodo_id bigint references public.nodos on delete set null,
  acceso_m float8
);
create index transporte_paradas_geom_idx on public.transporte_paradas using gist (geom);

create table public.transporte_patrones (
  id int primary key,
  linea_id text not null references public.transporte_lineas on delete cascade,
  sentido smallint not null,
  destino text not null,
  espera_s float8 not null check (espera_s > 0),
  accesible bool not null,
  paradas text[] not null
);

create table public.transporte_aristas (
  id bigint primary key check (id < 0),
  source bigint not null,
  target bigint not null,
  tipo text not null check (tipo in ('acceso', 'subir', 'viaje', 'bajar')),
  segundos float8 not null default 0 check (segundos >= 0),
  largo_m float8 not null default 0 check (largo_m >= 0),
  patron_id int references public.transporte_patrones on delete cascade,
  parada_id text not null references public.transporte_paradas on delete cascade,
  geom extensions.geometry(LineString, 4326)
);
create index transporte_aristas_patron_idx on public.transporte_aristas (patron_id);

-- Afluencia estimada por línea, sentido, tipo de día y media hora (0 = 00:00-00:30 … 47 = 23:30-24:00), con las
-- subidas por parada de DTPM (validaciones Bip!). `indice`: 0 vacía … 1 colapsada (el 5 % más cargado del modo).
create table public.transporte_afluencia (
  linea_id text not null references public.transporte_lineas on delete cascade,
  sentido smallint not null,
  tipo_dia text not null check (tipo_dia in ('laboral', 'sabado', 'domingo')),
  media_hora smallint not null check (media_hora between 0 and 47),
  indice float8 not null check (indice between 0 and 1),
  subidas float8 not null,
  vehiculos float8 not null,
  primary key (linea_id, sentido, tipo_dia, media_hora)
);

-- Qué GTFS está cargado (para decirlo en la app y en el README).
create table public.transporte_fuente (
  id int primary key check (id = 1),
  origen text not null,
  cargado_en timestamptz not null
);

alter table public.transporte_lineas enable row level security;
alter table public.transporte_paradas enable row level security;
alter table public.transporte_patrones enable row level security;
alter table public.transporte_aristas enable row level security;
alter table public.transporte_fuente enable row level security;
alter table public.transporte_afluencia enable row level security;
create policy transporte_afluencia_lectura on public.transporte_afluencia for select to anon, authenticated using (true);
create policy transporte_lineas_lectura on public.transporte_lineas for select to anon, authenticated using (true);
create policy transporte_paradas_lectura on public.transporte_paradas for select to anon, authenticated using (true);
create policy transporte_patrones_lectura on public.transporte_patrones for select to anon, authenticated using (true);
create policy transporte_aristas_lectura on public.transporte_aristas for select to anon, authenticated using (true);
create policy transporte_fuente_lectura on public.transporte_fuente for select to anon, authenticated using (true);
grant select on public.transporte_lineas, public.transporte_paradas, public.transporte_patrones,
  public.transporte_aristas, public.transporte_fuente, public.transporte_afluencia to anon, authenticated;

-- Nivel para decir: baja, media, alta o muy alta.
create or replace function public.nivel_afluencia(indice float8) returns text
language sql immutable
as $$ select case when indice is null then null when indice < 0.35 then 'baja' when indice < 0.6 then 'media'
                  when indice < 0.8 then 'alta' else 'muy alta' end $$;
grant execute on function public.nivel_afluencia(float8) to anon, authenticated;

-- Tipo de día y media hora de un momento, en hora de Santiago (los festivos no se distinguen: cuentan por su día).
create or replace function privado.momento(t timestamptz) returns table (tipo_dia text, media_hora smallint)
language sql stable
as $$
  select case extract(isodow from t at time zone 'America/Santiago') when 6 then 'sabado' when 7 then 'domingo' else 'laboral' end,
         ((extract(hour from t at time zone 'America/Santiago') * 2
           + floor(extract(minute from t at time zone 'America/Santiago') / 30)))::smallint
$$;

-- Une cada parada al nodo de calle más cercano (hasta 150 m) con una arista de acceso (se recorre en ambos sentidos).
create or replace function privado.unir_paradas_a_calles() returns void
language plpgsql
set search_path = public, extensions
as $$
declare
  base bigint;
begin
  delete from transporte_aristas where tipo = 'acceso';
  update transporte_paradas p set nodo_id = nodo_cercano(ST_Y(p.geom), ST_X(p.geom));
  update transporte_paradas p
     set acceso_m = ST_Distance(p.geom::geography, n.geom::geography)
    from nodos n where n.id = p.nodo_id;
  select coalesce(min(id), 0) into base from transporte_aristas;
  insert into transporte_aristas (id, source, target, tipo, largo_m, parada_id, geom)
  select base - row_number() over (order by p.id), p.nodo_id, p.grafo_id, 'acceso', p.acceso_m, p.id,
         ST_MakeLine(n.geom, p.geom)
    from transporte_paradas p join nodos n on n.id = p.nodo_id;
end;
$$;
revoke all on function privado.unir_paradas_a_calles() from public, anon, authenticated;

-- Estado de cada parada para el cálculo: si está abierta y si sirve en silla de ruedas.
-- Metro: según `estado_metro` (cada 5 min). Una estación de combinación ('TB-TOB') junta los códigos de sus líneas.
-- En silla, una estación sirve solo si tiene ascensores y todos funcionan (no se sabe cuál toca usar).
create or replace function privado.estado_paradas()
returns table (parada_id text, abierta bool, silla bool)
language sql stable
set search_path = public, extensions
as $$
  select p.id,
         coalesce(bool_and(e.abierta), true),
         case
           when p.modo = 'metro' then coalesce(bool_and(e.abierta), false)
             and coalesce(bool_and(not exists (
                   select 1 from jsonb_array_elements(coalesce(e.ascensores, '[]'::jsonb)) a
                   where not coalesce((a ->> 'disponible')::bool, false))), false)
             and coalesce(bool_or(jsonb_array_length(coalesce(e.ascensores, '[]'::jsonb)) > 0), false)
           else p.accesible <> 'no'
         end
  from transporte_paradas p
  left join estado_metro e on p.modo = 'metro' and e.estacion = any (string_to_array(p.id, '-'))
  group by p.id, p.modo, p.accesible
$$;
revoke all on function privado.estado_paradas() from public, anon, authenticated;

-- Velocidad a pie por perfil (m/s), para estimar minutos y para pasar tiempos de viaje a "metros equivalentes".
create or replace function privado.velocidad(perfil text) returns float8
language sql immutable
as $$ select case perfil when 'mayor' then 0.9 when 'silla' then 1.0 else 1.2 end::float8 $$;

-- Costo de una arista del transporte, en metros a pie equivalentes (segundos × 1,2 m/s): el trayecto en Metro
-- o micro gana solo si ahorra tiempo de verdad. Subir suma la espera media y un castigo por perfil (subir,
-- buscar asiento, combinar). En silla: solo paradas que sirven y buses accesibles; una parada sin dato cuesta más.
-- Afluencia (0 a 1, por línea y hora): en neuro, una línea colapsada (0,8 o más) no se usa y el resto pesa
-- hasta 3,5 veces; en mayor y silla pesa algo (ir de pie, espacio para la silla). -1 = no se puede.
create or replace function privado.costo_transporte(
  tipo text, segundos float8, largo_m float8, modo text, accesible_patron bool, accesible_parada text,
  abierta bool, silla_ok bool, perfil text, afluencia float8 default null)
returns float8
language sql immutable
as $$
  select case
    when tipo = 'acceso' then largo_m
    when not coalesce(abierta, true) then -1
    when perfil = 'silla' and tipo in ('subir', 'bajar') and not (coalesce(silla_ok, false) and accesible_patron) then -1
    when perfil = 'neuro' and tipo = 'subir' and coalesce(afluencia, 0) >= 0.8 then -1
    when tipo = 'bajar' then 0
    when tipo = 'subir' then
      (segundos + case perfil when 'normal' then 60 when 'mayor' then 180 else 240 end) * 1.2
      * case when perfil = 'silla' and modo = 'bus' and accesible_parada = 'desconocido' then 1.5 else 1 end
    when tipo = 'viaje' then
      segundos * 1.2 * (1 + coalesce(afluencia, 0.5) * case perfil when 'neuro' then 2.5 when 'mayor' then 0.5
                                                                    when 'silla' then 0.8 else 0 end)
  end
$$;

-- Grafo completo para un perfil: calles (en ambos sentidos) y transporte (subir, viaje y bajar en un sentido).
create or replace function privado.grafo_transporte(perfil text, salida timestamptz default now())
returns table (id bigint, source bigint, target bigint, cost float8, reverse_cost float8)
language sql stable
set search_path = public, extensions
as $$
  with m as (select * from privado.momento(salida + interval '10 minutes'))
  select t.id, t.source, t.target, costo_tramo(t, perfil), costo_tramo(t, perfil)
    from tramos t
  union all
  select a.id, a.source, a.target, c.costo, case when a.tipo = 'acceso' then c.costo else -1 end
    from transporte_aristas a
    left join transporte_patrones pt on pt.id = a.patron_id
    left join transporte_lineas l on l.id = pt.linea_id
    join transporte_paradas p on p.id = a.parada_id
    left join privado.estado_paradas() e on e.parada_id = a.parada_id
    cross join m
    left join transporte_afluencia af on af.linea_id = pt.linea_id and af.sentido = pt.sentido
                                     and af.tipo_dia = m.tipo_dia and af.media_hora = m.media_hora
    cross join lateral (select privado.costo_transporte(a.tipo, a.segundos, a.largo_m, l.modo, pt.accesible,
                                                        p.accesible, e.abierta, e.silla, perfil, af.indice) as costo) c
$$;
revoke all on function privado.grafo_transporte(text, timestamptz) from public, anon, authenticated;

-- ruta_transporte: como `ruta`, pero puede combinar caminata con Metro y micros. Devuelve lo mismo que `ruta`
-- (cada feature con `modo`: a_pie, metro o bus) más `etapas` (a pie / en Metro o micro: línea, dirección,
-- desde, hasta, paradas, espera y minutos), `minutos` y `largo_pie_m`. Si caminar es lo mejor, una sola etapa a pie.
-- Sin el límite de 10 km de `ruta`: el área entera cabe en el grafo. `salida`: cuándo se parte (afluencia y
-- ascensores; por defecto, ahora). Cada etapa en transporte trae `afluencia` (indice y nivel) a esa hora.
create or replace function public.ruta_transporte(o_lat float8, o_lon float8, d_lat float8, d_lon float8, perfil text,
                                                  salida timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  o_id bigint;
  d_id bigint;
  v float8;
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
      'perfil', perfil, 'geojson', jsonb_build_object('type', 'FeatureCollection', 'features', '[]'::jsonb),
      'largo_m', 0, 'largo_pie_m', 0, 'minutos', 0, 'costo', 0, 'ruido_medio', null, 'tramos_desconocidos', 0,
      'safepoints', '[]'::jsonb, 'etapas', '[]'::jsonb);
  end if;
  v := privado.velocidad(perfil);

  with camino as (
    select p.seq, p.node, p.edge, p.cost
      from pgr_dijkstra(format('select * from privado.grafo_transporte(%L, %L)', perfil, salida), o_id, d_id, directed := true) p
     where p.edge <> -1
  ),
  pasos as (
    -- Cada paso del camino con su modo y lo que hace falta para describirlo.
    select c.seq, c.node, c.edge, c.cost,
           case when c.edge > 0 or a.tipo = 'acceso' then 'a_pie' else l.modo end as modo,
           coalesce(t.geom, a.geom) as geom,
           case when c.edge > 0 then t.largo_m when a.tipo = 'acceso' then a.largo_m
                when a.tipo = 'viaje' then ST_Length(a.geom::geography) else 0 end as largo_m,
           a.tipo, a.segundos, a.parada_id, a.patron_id,
           t.id as tramo_id, t.accesible_silla, t.ruido, t.aglomeracion, t.pendiente_pct,
           l.id as linea_id, l.nombre as linea, l.descripcion as linea_desc, l.color, pt.destino, pt.sentido
      from camino c
      left join tramos t on c.edge > 0 and t.id = c.edge
      left join transporte_aristas a on c.edge < 0 and a.id = c.edge
      left join transporte_patrones pt on pt.id = a.patron_id
      left join transporte_lineas l on l.id = pt.linea_id
  ),
  islas as (
    -- Etapas: pasos seguidos del mismo modo y del mismo patrón (gaps and islands).
    select *, row_number() over (order by seq)
              - row_number() over (partition by coalesce('p' || patron_id::text, 'pie') order by seq) as grupo,
           coalesce('p' || patron_id::text, 'pie') as clave
      from pasos
  ),
  etapas as (
    select min(seq) as orden, clave, grupo, min(modo) as modo,
           sum(largo_m) as largo_m,
           count(*) filter (where tipo = 'viaje') as paradas,
           coalesce(sum(segundos) filter (where tipo = 'viaje'), 0) as viaje_s,
           coalesce(sum(segundos) filter (where tipo = 'subir'), 0) as espera_s,
           min(parada_id) filter (where tipo = 'subir') as desde_id,
           min(parada_id) filter (where tipo = 'bajar') as hasta_id,
           min(linea_id) as linea_id, min(linea) as linea, min(linea_desc) as linea_desc,
           min(color) as color, min(destino) as destino, min(sentido) as sentido
      from islas
     group by clave, grupo
  ),
  etapas_json as (
    select coalesce(jsonb_agg(
      case when e.modo = 'a_pie' then
        jsonb_build_object('modo', 'a_pie', 'largo_m', round(e.largo_m), 'minutos', round(e.largo_m / v / 60))
      else
        jsonb_build_object(
          'modo', e.modo, 'linea', e.linea, 'linea_id', e.linea_id, 'linea_nombre', e.linea_desc, 'color', e.color,
          'direccion', e.destino, 'paradas', e.paradas,
          'desde', jsonb_build_object('id', pd.id, 'nombre', pd.nombre, 'lat', ST_Y(pd.geom), 'lon', ST_X(pd.geom)),
          'hasta', jsonb_build_object('id', ph.id, 'nombre', ph.nombre, 'lat', ST_Y(ph.geom), 'lon', ST_X(ph.geom)),
          'espera_min', round(e.espera_s / 60), 'viaje_min', round(e.viaje_s / 60),
          'minutos', round((e.espera_s + e.viaje_s) / 60), 'largo_m', round(e.largo_m),
          'afluencia', (select jsonb_build_object('indice', round(af.indice::numeric, 2), 'nivel', nivel_afluencia(af.indice))
                          from privado.momento(salida + interval '10 minutes') m
                          join transporte_afluencia af on af.linea_id = e.linea_id and af.sentido = e.sentido
                                                       and af.tipo_dia = m.tipo_dia and af.media_hora = m.media_hora))
      end order by e.orden), '[]'::jsonb) as lista,
      sum(case when e.modo = 'a_pie' then e.largo_m / v else e.espera_s + e.viaje_s end) / 60 as minutos,
      sum(e.largo_m) filter (where e.modo = 'a_pie') as largo_pie
    from etapas e
    left join transporte_paradas pd on pd.id = e.desde_id
    left join transporte_paradas ph on ph.id = e.hasta_id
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
      'features', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'type', 'Feature',
                 'geometry', ST_AsGeoJSON(p.geom)::jsonb,
                 'properties', jsonb_strip_nulls(jsonb_build_object(
                   'id', coalesce(p.tramo_id, p.edge), 'modo', p.modo, 'linea', p.linea, 'color', p.color,
                   'accesible_silla', p.accesible_silla, 'ruido', p.ruido,
                   'aglomeracion', p.aglomeracion, 'pendiente_pct', p.pendiente_pct)))
               order by p.seq)
          from pasos p where p.geom is not null), '[]'::jsonb)),
    'etapas', ej.lista,
    'minutos', round(ej.minutos),
    'largo_m', round((select sum(largo_m) from pasos)),
    'largo_pie_m', round(coalesce(ej.largo_pie, 0)),
    'costo', (select sum(cost) from camino),
    'ruido_medio', (select sum(coalesce(ruido, 0.2) * largo_m) / nullif(sum(largo_m), 0) from pasos where tramo_id is not null),
    'tramos_desconocidos', (select count(*) from pasos where accesible_silla = 'desconocido'),
    'transporte', (select jsonb_build_object('fuente', origen, 'cargado_en', cargado_en) from transporte_fuente),
    'safepoints', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'tipo', s.tipo,
                                                   'lat', s.lat, 'lon', s.lon, 'protocolo', s.protocolo,
                                                   'fuente_url', s.fuente_url) order by s.dist), '[]'::jsonb)
        from (select * from sp order by dist limit 5) s))
    into res
    from etapas_json ej;

  if res is null or jsonb_array_length(res -> 'geojson' -> 'features') = 0 then
    return jsonb_build_object('error', 'sin_ruta');
  end if;
  return res;
end;
$$;
revoke all on function public.ruta_transporte(float8, float8, float8, float8, text, timestamptz) from public;
grant execute on function public.ruta_transporte(float8, float8, float8, float8, text, timestamptz) to anon, authenticated;

-- Afluencia de una línea durante el día (para mostrarla): índice y nivel por media hora.
create or replace function public.afluencia_linea(linea text, sentido smallint, tipo_dia text default null)
returns jsonb
language sql stable
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object('media_hora', af.media_hora, 'indice', round(af.indice::numeric, 2),
                                                'nivel', nivel_afluencia(af.indice)) order by af.media_hora), '[]'::jsonb)
    from transporte_afluencia af
   where af.linea_id = afluencia_linea.linea and af.sentido = afluencia_linea.sentido
     and af.tipo_dia = coalesce(afluencia_linea.tipo_dia, (select m.tipo_dia from privado.momento(now()) m))
$$;
grant execute on function public.afluencia_linea(text, smallint, text) to anon, authenticated;
