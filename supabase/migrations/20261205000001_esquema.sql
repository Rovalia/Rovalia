-- Grafo de Rovalia: calles (nodos, tramos) y grafo de conocimiento (lugares, relaciones).
-- Las extensiones van en el esquema `extensions` (convención de Supabase), que está en el
-- search_path de todos los roles.
create extension if not exists postgis with schema extensions;
create extension if not exists pgrouting with schema extensions;

create table public.nodos (
  id bigint primary key,
  geom extensions.geometry(Point, 4326) not null,
  kerb text,
  semaforo_sonoro bool not null default false,
  tactil bool not null default false
);

create table public.tramos (
  id bigint primary key,
  source bigint not null references public.nodos,
  target bigint not null references public.nodos,
  geom extensions.geometry(LineString, 4326) not null,
  largo_m float8 not null check (largo_m >= 0),
  pendiente_pct float8,
  ruido float8,
  ruido_fuente text check (ruido_fuente in ('mma_2011', 'estimado_tipo_via')),
  aglomeracion float8,
  accesible_silla text not null check (accesible_silla in ('si', 'no', 'desconocido')),
  motivo_no_accesible text,
  banca_cerca bool not null default false,
  osm_id bigint
);
create index tramos_source_idx on public.tramos (source);
create index tramos_target_idx on public.tramos (target);

create table public.lugares (
  id bigint primary key,
  tipo text not null,
  nombre text,
  geom extensions.geometry(Point, 4326) not null,
  es_safepoint bool not null default false,
  atributos jsonb not null default '{}',
  fuente text not null,
  google_place_id text
);
create index lugares_safepoint_idx on public.lugares (id) where es_safepoint;

create table public.relaciones (
  origen_id bigint not null references public.lugares on delete cascade,
  destino_tipo text not null check (destino_tipo in ('nodo', 'tramo', 'lugar')),
  destino_id bigint not null,  -- sin FK: apunta a nodos, tramos o lugares según destino_tipo
  tipo text not null,
  atributos jsonb not null default '{}',
  primary key (origen_id, destino_tipo, destino_id, tipo)
);
create index relaciones_destino_idx on public.relaciones (destino_tipo, destino_id);

create index nodos_geom_idx on public.nodos using gist (geom);
create index tramos_geom_idx on public.tramos using gist (geom);
create index lugares_geom_idx on public.lugares using gist (geom);

-- Lectura pública, escritura solo por el ETL (rol postgres, que no pasa por RLS).
alter table public.nodos enable row level security;
alter table public.tramos enable row level security;
alter table public.lugares enable row level security;
alter table public.relaciones enable row level security;
create policy nodos_lectura on public.nodos for select to anon, authenticated using (true);
create policy tramos_lectura on public.tramos for select to anon, authenticated using (true);
create policy lugares_lectura on public.lugares for select to anon, authenticated using (true);
create policy relaciones_lectura on public.relaciones for select to anon, authenticated using (true);

-- Esquema solo para los tests de carga: mismas tablas, sin datos, sin acceso de la API.
create schema rovalia_test;
revoke all on schema rovalia_test from public, anon, authenticated;
create table rovalia_test.nodos (like public.nodos including all);
create table rovalia_test.tramos (like public.tramos including all);
create table rovalia_test.lugares (like public.lugares including all);
create table rovalia_test.relaciones (like public.relaciones including all);
alter table rovalia_test.tramos
  add foreign key (source) references rovalia_test.nodos,
  add foreign key (target) references rovalia_test.nodos;
alter table rovalia_test.relaciones
  add foreign key (origen_id) references rovalia_test.lugares on delete cascade;

-- El proyecto no da permisos por defecto a los roles de la API sobre tablas nuevas.
-- (Aplicado en Supabase como migración aparte, `esquema_grants`.)
grant usage on schema public to anon, authenticated;
grant select on public.nodos, public.tramos, public.lugares, public.relaciones to anon, authenticated;
