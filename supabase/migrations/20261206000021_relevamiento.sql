-- Relevamiento en terreno (campus UDD): el equipo etiqueta tramos, marca puntos y graba caminos que
-- faltan. Cada marca cambia el grafo al instante. Spec: docs/superpowers/specs/2026-12-06-rovalia-relevamiento-campus-design.md
--
-- Los id de tramos cambian en cada carga del ETL: una marca de tramo guarda la geometría del tramo y
-- privado.reaplicar_relevamiento() (al final de la carga) la vuelve a aplicar buscando por geometría.

-- ---------- 1. Columnas nuevas en tramos ----------

alter table public.tramos add column if not exists guia_podotactil bool;
alter table public.tramos add column if not exists relevado_en timestamptz;

alter table public.tramos drop constraint if exists tramos_ruido_fuente_check;
alter table public.tramos add constraint tramos_ruido_fuente_check
  check (ruido_fuente in ('mma_2011', 'estimado_tipo_via', 'relevamiento'));

-- ---------- 2. Tablas ----------

create table if not exists privado.relevamiento_codigos (
  codigo_sha256 bytea primary key,
  equipo text not null,
  creado_en timestamptz not null default now()
);
revoke all on privado.relevamiento_codigos from public, anon, authenticated;

create table if not exists public.relevamiento (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('tramo', 'punto', 'trazo')),
  geom extensions.geometry(Geometry, 4326) not null,
  cambios jsonb not null default '{}',
  antes jsonb,
  autor text check (char_length(autor) <= 40),
  creado_en timestamptz not null default now()
);
create index if not exists relevamiento_geom_idx on public.relevamiento using gist (geom);
alter table public.relevamiento enable row level security;
revoke all on public.relevamiento from public, anon, authenticated;

-- Ids de los nodos y tramos que crean los trazos: lejos de los del ETL y de los de OSM (~1,2·10¹⁰).
create sequence if not exists privado.relevamiento_ids start 9000000000000;
revoke all on sequence privado.relevamiento_ids from public, anon, authenticated;

-- ---------- 3. Funciones internas ----------

create or replace function privado.relevamiento_equipo(codigo text)
returns text
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select c.equipo from privado.relevamiento_codigos c
  where codigo is not null and c.codigo_sha256 = sha256(convert_to(codigo, 'UTF8'))
$$;

create or replace function privado.relevamiento_exigir(codigo text)
returns text
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  e text := privado.relevamiento_equipo(codigo);
begin
  if e is null then
    raise exception 'codigo_invalido';
  end if;
  return e;
end;
$$;

-- Solo estas claves y valores. Un objeto vacío no sirve. Nunca null: `if not null` no entra al raise.
create or replace function privado.relevamiento_cambios_validos(c jsonb)
returns bool
language sql
immutable
as $$
  select coalesce(jsonb_typeof(c) = 'object'
    and c <> '{}'::jsonb
    and not exists (
      select 1 from jsonb_object_keys(c) k
      where k not in ('accesible_silla', 'motivo', 'pendiente', 'ruido', 'gente', 'banca', 'podotactil'))
    and coalesce(c->>'accesible_silla' in ('si', 'no'), not c ? 'accesible_silla')
    and coalesce(c->>'motivo' in ('escalera', 'peldano', 'superficie', 'angosto', 'pendiente', 'otro'), not c ? 'motivo')
    and coalesce(c->>'pendiente' in ('plana', 'suave', 'fuerte'), not c ? 'pendiente')
    and coalesce(c->>'ruido' in ('bajo', 'medio', 'alto'), not c ? 'ruido')
    and coalesce(c->>'gente' in ('poca', 'media', 'mucha'), not c ? 'gente')
    and coalesce(jsonb_typeof(c->'banca') = 'boolean', not c ? 'banca')
    and coalesce(jsonb_typeof(c->'podotactil') = 'boolean', not c ? 'podotactil')
    -- Un motivo solo acompaña a "no accesible".
    and (not c ? 'motivo' or coalesce(c->>'accesible_silla' = 'no', false)), false)
$$;

create or replace function privado.tramo_valores(t public.tramos)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'accesible_silla', t.accesible_silla, 'motivo_no_accesible', t.motivo_no_accesible,
    'pendiente_pct', t.pendiente_pct, 'ruido', t.ruido, 'ruido_fuente', t.ruido_fuente,
    'aglomeracion', t.aglomeracion, 'banca_cerca', t.banca_cerca, 'guia_podotactil', t.guia_podotactil,
    'relevado_en', t.relevado_en)
$$;

create or replace function privado.tramo_restaurar(tramo_id bigint, v jsonb)
returns void
language sql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
  update tramos set
    accesible_silla = v->>'accesible_silla',
    motivo_no_accesible = v->>'motivo_no_accesible',
    pendiente_pct = (v->>'pendiente_pct')::float8,
    ruido = (v->>'ruido')::float8,
    ruido_fuente = v->>'ruido_fuente',
    aglomeracion = (v->>'aglomeracion')::float8,
    banca_cerca = (v->>'banca_cerca')::bool,
    guia_podotactil = (v->>'guia_podotactil')::bool,
    relevado_en = (v->>'relevado_en')::timestamptz
  where id = tramo_id
$$;

-- Aplica los cambios de una marca (ya validados) a un tramo.
create or replace function privado.tramo_aplicar(tramo_id bigint, c jsonb, cuando timestamptz)
returns void
language sql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
  update tramos t set
    accesible_silla = coalesce(c->>'accesible_silla', t.accesible_silla),
    motivo_no_accesible = case
      when c->>'accesible_silla' = 'si' then null
      when c->>'accesible_silla' = 'no' then coalesce(c->>'motivo', t.motivo_no_accesible)
      else t.motivo_no_accesible end,
    pendiente_pct = case c->>'pendiente' when 'plana' then 0 when 'suave' then 4 when 'fuerte' then 10
      else t.pendiente_pct end,
    ruido = case c->>'ruido' when 'bajo' then 0.1 when 'medio' then 0.4 when 'alto' then 0.8 else t.ruido end,
    ruido_fuente = case when c ? 'ruido' then 'relevamiento' else t.ruido_fuente end,
    aglomeracion = case c->>'gente' when 'poca' then 0 when 'media' then 0.4 when 'mucha' then 0.8
      else t.aglomeracion end,
    banca_cerca = coalesce((c->>'banca')::bool, t.banca_cerca),
    guia_podotactil = coalesce((c->>'podotactil')::bool, t.guia_podotactil),
    relevado_en = greatest(coalesce(t.relevado_en, cuando), cuando)
  where t.id = tramo_id
$$;

-- Tramos que coinciden con una geometría guardada: mismo trazado a ≤ 4 m (Hausdorff, en metros).
create or replace function privado.tramos_coincidentes(g extensions.geometry)
returns setof bigint
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select t.id from tramos t
  where t.geom && ST_Expand(g, 0.0001)
    and ST_HausdorffDistance(ST_Transform(t.geom, 32719), ST_Transform(g, 32719)) <= 4
$$;

-- Nodo a ≤ 12 m del punto o, si no hay, uno nuevo.
create or replace function privado.relevamiento_nodo(p extensions.geometry)
returns bigint
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  n bigint;
begin
  select c.id into n from (
    select x.id, ST_Distance(x.geom::geography, p::geography) as m
    from nodos x order by x.geom <-> p limit 5) c
  where c.m <= 12 order by c.m limit 1;
  if n is null then
    n := nextval('privado.relevamiento_ids');
    insert into nodos (id, geom) values (n, p);
  end if;
  return n;
end;
$$;

-- Crea el tramo de un trazo, pegado por sus extremos a la red. Devuelve el id del tramo.
create or replace function privado.trazo_aplicar(linea extensions.geometry)
returns bigint
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  s bigint := privado.relevamiento_nodo(ST_StartPoint(linea));
  e bigint := privado.relevamiento_nodo(ST_EndPoint(linea));
  g extensions.geometry;
  nuevo bigint := nextval('privado.relevamiento_ids');
begin
  g := ST_SetPoint(ST_SetPoint(linea, 0, (select geom from nodos where nodos.id = s)),
                   ST_NPoints(linea) - 1, (select geom from nodos where nodos.id = e));
  insert into tramos (id, source, target, geom, largo_m, accesible_silla, banca_cerca, relevado_en)
  values (nuevo, s, e, g, greatest(ST_Length(g::geography), 0.01), 'desconocido', false, now());
  return nuevo;
end;
$$;

-- Borra el tramo de un trazo y los nodos propios que quedaron sueltos.
create or replace function privado.trazo_quitar(linea extensions.geometry)
returns void
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  ids bigint[];
  nds bigint[];
begin
  select array_agg(t.id), array_agg(t.source) || array_agg(t.target) into ids, nds
  from tramos t
  where t.id >= 9000000000000 and t.id in (select privado.tramos_coincidentes(linea));
  if ids is null then
    return;
  end if;
  delete from tramos where id = any(ids);
  delete from nodos n where n.id = any(nds) and n.id >= 9000000000000
    and not exists (select 1 from tramos t where t.source = n.id or t.target = n.id);
end;
$$;

-- Vuelve a aplicar todo el relevamiento. La llama el ETL al final de cada carga.
create or replace function privado.reaplicar_relevamiento()
returns int
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r record;
  n int := 0;
  tid bigint;
begin
  for r in select * from relevamiento where tipo in ('tramo', 'trazo') order by creado_en, id loop
    if r.tipo = 'trazo' then
      if not exists (select 1 from privado.tramos_coincidentes(r.geom) x where x >= 9000000000000) then
        perform privado.trazo_aplicar(r.geom);
      end if;
    else
      for tid in select privado.tramos_coincidentes(r.geom) loop
        perform privado.tramo_aplicar(tid, r.cambios, r.creado_en);
      end loop;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function privado.relevamiento_equipo(text), privado.relevamiento_exigir(text),
  privado.relevamiento_cambios_validos(jsonb), privado.tramo_valores(public.tramos),
  privado.tramo_restaurar(bigint, jsonb), privado.tramo_aplicar(bigint, jsonb, timestamptz),
  privado.tramos_coincidentes(extensions.geometry), privado.relevamiento_nodo(extensions.geometry),
  privado.trazo_aplicar(extensions.geometry), privado.trazo_quitar(extensions.geometry),
  privado.reaplicar_relevamiento()
  from public, anon, authenticated;

-- ---------- 4. RPC ----------

create or replace function public.relevamiento_entrar(codigo text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  e text := privado.relevamiento_equipo(codigo);
begin
  return jsonb_build_object('ok', e is not null, 'equipo', e);
end;
$$;

create or replace function public.relevamiento_tramos(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
    'type', 'Feature',
    'geometry', ST_AsGeoJSON(t.geom, 7)::jsonb,
    'properties', jsonb_build_object('id', t.id, 'largo_m', round(t.largo_m::numeric, 1),
      'nuevo', t.id >= 9000000000000) || privado.tramo_valores(t)
  )), '[]'::jsonb))
  from tramos t
  where t.geom && validar_bbox(min_lat, min_lon, max_lat, max_lon)
$$;

create or replace function public.relevamiento_marcas(codigo text, min_lat float8, min_lon float8,
  max_lat float8, max_lon float8)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  caja extensions.geometry;
begin
  perform privado.relevamiento_exigir(codigo);
  caja := validar_bbox(min_lat, min_lon, max_lat, max_lon);
  return jsonb_build_object(
    'mapa', (select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(
        jsonb_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(r.geom, 7)::jsonb,
          'properties', jsonb_build_object('id', r.id, 'tipo', r.tipo, 'autor', r.autor) || r.cambios)), '[]'::jsonb))
      from relevamiento r where r.tipo in ('punto', 'trazo') and r.geom && caja),
    'ultimas', (select coalesce(jsonb_agg(x order by x->>'creado_en' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', r.id, 'tipo', r.tipo, 'autor', r.autor, 'cambios', r.cambios,
        'creado_en', r.creado_en,
        'centro', jsonb_build_array(round(ST_X(ST_PointOnSurface(r.geom))::numeric, 7),
                                    round(ST_Y(ST_PointOnSurface(r.geom))::numeric, 7))) as x
      from relevamiento r where r.geom && caja order by r.creado_en desc, r.id desc limit 50) u)
  );
end;
$$;

create or replace function public.relevamiento_marcar_tramo(codigo text, tramo_id bigint, cambios jsonb, autor text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  t tramos;
  marca bigint;
begin
  perform privado.relevamiento_exigir(codigo);
  if not privado.relevamiento_cambios_validos(cambios) then
    raise exception 'cambios_invalidos';
  end if;
  if char_length(autor) > 40 then
    raise exception 'autor_muy_largo';
  end if;
  select * into t from tramos where id = tramo_id for update;
  if not found then
    raise exception 'tramo_desconocido';
  end if;
  insert into relevamiento (tipo, geom, cambios, antes, autor)
  values ('tramo', t.geom, cambios, privado.tramo_valores(t), nullif(trim(autor), ''))
  returning id into marca;
  perform privado.tramo_aplicar(t.id, cambios, now());
  select * into t from tramos where id = tramo_id;
  return jsonb_build_object('id', marca, 'tramo', jsonb_build_object('id', t.id) || privado.tramo_valores(t));
end;
$$;

create or replace function public.relevamiento_marcar_punto(codigo text, lat float8, lon float8, tipo text,
  nota text, autor text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  marca bigint;
begin
  perform privado.relevamiento_exigir(codigo);
  if tipo not in ('rampa', 'ascensor', 'escalera', 'entrada_accesible', 'bano_accesible', 'podotactil',
                  'acceso', 'otro') then
    raise exception 'tipo_invalido';
  end if;
  if lat is null or lon is null or lat not between -33.48 and -33.35 or lon not between -70.64 and -70.47 then
    raise exception 'coordenadas_invalidas';
  end if;
  if char_length(nota) > 200 or char_length(autor) > 40 then
    raise exception 'texto_muy_largo';
  end if;
  insert into relevamiento (tipo, geom, cambios, autor)
  values ('punto', ST_SetSRID(ST_MakePoint(lon, lat), 4326),
          jsonb_strip_nulls(jsonb_build_object('punto', tipo, 'nota', nullif(trim(nota), ''))),
          nullif(trim(autor), ''))
  returning id into marca;
  return jsonb_build_object('id', marca);
end;
$$;

-- coords: [[lon, lat], …], de 2 a 2000 puntos, todos dentro del área de Rovalia.
create or replace function public.relevamiento_trazo(codigo text, coords jsonb, autor text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  linea extensions.geometry;
  marca bigint;
  tid bigint;
begin
  perform privado.relevamiento_exigir(codigo);
  if jsonb_typeof(coords) <> 'array' or jsonb_array_length(coords) not between 2 and 2000 then
    raise exception 'trazo_invalido';
  end if;
  if exists (select 1 from jsonb_array_elements(coords) p
             where jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 2
               or jsonb_typeof(p->0) <> 'number' or jsonb_typeof(p->1) <> 'number'
               or (p->>0)::float8 not between -70.64 and -70.47
               or (p->>1)::float8 not between -33.48 and -33.35) then
    raise exception 'trazo_invalido';
  end if;
  if char_length(autor) > 40 then
    raise exception 'autor_muy_largo';
  end if;
  select ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint((p->>0)::float8, (p->>1)::float8) order by i)), 4326)
    into linea
  from jsonb_array_elements(coords) with ordinality as e(p, i);
  linea := ST_RemoveRepeatedPoints(linea);
  if ST_NPoints(linea) < 2 or ST_Length(linea::geography) < 5 then
    raise exception 'trazo_muy_corto';
  end if;
  tid := privado.trazo_aplicar(linea);
  -- Se guarda el trazado ya pegado a la red: es el que hay que reconocer al reaplicar o deshacer.
  insert into relevamiento (tipo, geom, autor)
  values ('trazo', (select geom from tramos where id = tid), nullif(trim(autor), ''))
  returning id into marca;
  return jsonb_build_object('id', marca, 'tramo_id', tid);
end;
$$;

create or replace function public.relevamiento_deshacer(codigo text, marca_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  m relevamiento;
  tid bigint;
  base jsonb;
  r relevamiento;
begin
  perform privado.relevamiento_exigir(codigo);
  select * into m from relevamiento x where x.id = marca_id;
  if not found then
    raise exception 'marca_desconocida';
  end if;
  if m.tipo = 'trazo' then
    perform privado.trazo_quitar(m.geom);
  elsif m.tipo = 'tramo' then
    for tid in select privado.tramos_coincidentes(m.geom) loop
      -- Valores del tramo antes de la primera marca que lo tocó; después, las demás en orden.
      select x.antes into base from relevamiento x
      where x.tipo = 'tramo' and tid in (select privado.tramos_coincidentes(x.geom))
      order by x.creado_en, x.id limit 1;
      perform privado.tramo_restaurar(tid, base);
      -- La marca que pasa a ser la primera hereda esos valores: su `antes` incluía a la que se borra.
      update relevamiento x set antes = base
      where x.id = (select y.id from relevamiento y
                    where y.tipo = 'tramo' and y.id <> m.id and tid in (select privado.tramos_coincidentes(y.geom))
                    order by y.creado_en, y.id limit 1);
      for r in select * from relevamiento x
               where x.tipo = 'tramo' and x.id <> m.id
                 and tid in (select privado.tramos_coincidentes(x.geom))
               order by x.creado_en, x.id loop
        perform privado.tramo_aplicar(tid, r.cambios, r.creado_en);
      end loop;
    end loop;
  end if;
  delete from relevamiento x where x.id = m.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.relevamiento_entrar(text), public.relevamiento_tramos(float8, float8, float8, float8),
  public.relevamiento_marcas(text, float8, float8, float8, float8),
  public.relevamiento_marcar_tramo(text, bigint, jsonb, text),
  public.relevamiento_marcar_punto(text, float8, float8, text, text, text),
  public.relevamiento_trazo(text, jsonb, text), public.relevamiento_deshacer(text, bigint)
  from public;
grant execute on function public.relevamiento_entrar(text), public.relevamiento_tramos(float8, float8, float8, float8),
  public.relevamiento_marcas(text, float8, float8, float8, float8),
  public.relevamiento_marcar_tramo(text, bigint, jsonb, text),
  public.relevamiento_marcar_punto(text, float8, float8, text, text, text),
  public.relevamiento_trazo(text, jsonb, text), public.relevamiento_deshacer(text, bigint)
  to anon, authenticated;
