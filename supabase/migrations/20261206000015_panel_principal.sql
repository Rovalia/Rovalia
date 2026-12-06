-- Panel principal de Cerca: buscar → guía con trazado → encuesta al llegar; y perfil con contactos de emergencia.
-- 1. peligros: lo que una persona avisa en el camino (obra, vereda rota…). Lo ven todas, sin saber quién lo avisó.
-- 2. encuestas_trayecto: la valoración del camino al terminar un recorrido guiado.
-- 3. fichas: contactos de emergencia y perfil de ruta preferido.

-- ---------- 1. Peligros ----------

create table public.peligros (
  id bigserial primary key,
  usuario_id uuid not null default auth.uid() references auth.users on delete cascade,
  tipo text not null check (tipo in ('obstaculo', 'vereda_rota', 'sin_rampa', 'obra', 'agua',
                                     'poca_luz', 'transito', 'otro')),
  descripcion text check (char_length(descripcion) <= 200),
  geom geometry(Point, 4326) not null,
  creado_en timestamptz not null default now(),
  -- Un aviso caduca: la calle cambia. Una obra dura más que un charco.
  vence_en timestamptz not null default now() + interval '7 days'
);
create index peligros_geom_idx on public.peligros using gist (geom);
create index peligros_usuario_idx on public.peligros (usuario_id);

-- RLS: cada persona ve y borra lo suyo; el mapa los lee por la RPC `peligros` (sin usuario_id).
alter table public.peligros enable row level security;
create policy peligros_propios_select on public.peligros for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy peligros_propios_insert on public.peligros for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy peligros_propios_delete on public.peligros for delete to authenticated
  using (usuario_id = (select auth.uid()));

revoke all on public.peligros from public, anon, authenticated;
grant select, delete on public.peligros to authenticated;
grant insert (tipo, descripcion, geom, vence_en) on public.peligros to authenticated;
revoke all on sequence public.peligros_id_seq from public, anon, authenticated;
grant usage on sequence public.peligros_id_seq to authenticated;
grant select, insert, update, delete on public.peligros to service_role;

create or replace function public.avisar_peligro(lat float8, lon float8, tipo text, descripcion text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  fila peligros;
begin
  if auth.uid() is null then
    raise exception 'no_autenticado';
  end if;
  if lat is null or lon is null or lat not between -90 and 90 or lon not between -180 and 180 then
    raise exception 'coordenadas_invalidas';
  end if;
  -- Freno al abuso: 20 avisos por persona en 24 horas.
  if (select count(*) from peligros p where p.usuario_id = auth.uid()
      and p.creado_en > now() - interval '24 hours') >= 20 then
    raise exception 'demasiados_avisos';
  end if;
  insert into peligros (tipo, descripcion, geom, vence_en)
  values (avisar_peligro.tipo, nullif(btrim(avisar_peligro.descripcion), ''),
          ST_SetSRID(ST_MakePoint(lon, lat), 4326),
          now() + case when avisar_peligro.tipo = 'obra' then interval '30 days' else interval '7 days' end)
  returning * into fila;
  return jsonb_build_object('id', fila.id, 'tipo', fila.tipo, 'descripcion', fila.descripcion,
                            'lat', lat, 'lon', lon, 'creado_en', fila.creado_en, 'vence_en', fila.vence_en);
exception
  when check_violation then
    raise exception 'peligro_invalido';
end;
$$;

-- Los vigentes dentro del recuadro, como GeoJSON. Lee todas las filas (security definer) y nunca
-- devuelve usuario_id; `propio` le dice a cada persona cuáles avisó ella (para poder quitarlos).
create or replace function privado.peligros(caja geometry)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
    'type', 'Feature',
    'geometry', ST_AsGeoJSON(p.geom)::jsonb,
    'properties', jsonb_build_object('id', p.id, 'tipo', p.tipo, 'descripcion', p.descripcion,
                                     'creado_en', p.creado_en, 'propio', p.usuario_id = auth.uid()))
    order by p.creado_en desc), '[]'::jsonb))
  from (select * from peligros p
        where p.geom && caja and p.vence_en > now()
        order by p.creado_en desc limit 300) p;
$$;
revoke execute on function privado.peligros(geometry) from public, anon, authenticated;
grant execute on function privado.peligros(geometry) to anon, authenticated;

create or replace function public.peligros(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  caja geometry := validar_bbox(min_lat, min_lon, max_lat, max_lon);
begin
  return privado.peligros(caja);
end;
$$;

-- Quitar un aviso propio (por ejemplo, porque ya no está).
create or replace function public.quitar_peligro(id bigint)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
begin
  if auth.uid() is null then
    raise exception 'no_autenticado';
  end if;
  delete from peligros p where p.id = quitar_peligro.id;   -- RLS: solo los propios
  return found;
end;
$$;

revoke execute on function public.avisar_peligro(float8, float8, text, text) from public;
revoke execute on function public.peligros(float8, float8, float8, float8) from public;
revoke execute on function public.quitar_peligro(bigint) from public;
grant execute on function public.avisar_peligro(float8, float8, text, text) to anon, authenticated;
grant execute on function public.peligros(float8, float8, float8, float8) to anon, authenticated;
grant execute on function public.quitar_peligro(bigint) to anon, authenticated;

-- ---------- 2. Encuestas de trayecto ----------

create table public.encuestas_trayecto (
  id bigserial primary key,
  usuario_id uuid not null default auth.uid() references auth.users on delete cascade,
  perfil text not null check (perfil in ('silla', 'neuro', 'mayor', 'normal')),
  origen geometry(Point, 4326) not null,
  destino geometry(Point, 4326) not null,
  destino_clave text check (char_length(destino_clave) <= 200),
  largo_m float8 check (largo_m >= 0),
  llego text not null check (llego in ('si', 'con_dificultad', 'no')),
  valoracion smallint not null check (valoracion between 1 and 5),
  accesible text check (accesible in ('si', 'en_parte', 'no')),
  ruido smallint check (ruido between 1 and 3),
  comentario text check (char_length(comentario) <= 500),
  creado_en timestamptz not null default now()
);
create index encuestas_trayecto_usuario_idx on public.encuestas_trayecto (usuario_id);

alter table public.encuestas_trayecto enable row level security;
create policy encuestas_propias_select on public.encuestas_trayecto for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy encuestas_propias_insert on public.encuestas_trayecto for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy encuestas_propias_delete on public.encuestas_trayecto for delete to authenticated
  using (usuario_id = (select auth.uid()));

revoke all on public.encuestas_trayecto from public, anon, authenticated;
grant select, delete on public.encuestas_trayecto to authenticated;
grant insert (perfil, origen, destino, destino_clave, largo_m, llego, valoracion, accesible, ruido, comentario)
  on public.encuestas_trayecto to authenticated;
revoke all on sequence public.encuestas_trayecto_id_seq from public, anon, authenticated;
grant usage on sequence public.encuestas_trayecto_id_seq to authenticated;
grant select, insert, update, delete on public.encuestas_trayecto to service_role;

create or replace function public.valorar_trayecto(
  perfil text, o_lat float8, o_lon float8, d_lat float8, d_lon float8, destino_clave text, largo_m float8,
  llego text, valoracion smallint, accesible text, ruido smallint, comentario text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  fila encuestas_trayecto;
begin
  if auth.uid() is null then
    raise exception 'no_autenticado';
  end if;
  if o_lat not between -90 and 90 or d_lat not between -90 and 90
     or o_lon not between -180 and 180 or d_lon not between -180 and 180 then
    raise exception 'coordenadas_invalidas';
  end if;
  insert into encuestas_trayecto (perfil, origen, destino, destino_clave, largo_m, llego, valoracion,
                                  accesible, ruido, comentario)
  values (valorar_trayecto.perfil, ST_SetSRID(ST_MakePoint(o_lon, o_lat), 4326),
          ST_SetSRID(ST_MakePoint(d_lon, d_lat), 4326), nullif(btrim(valorar_trayecto.destino_clave), ''),
          valorar_trayecto.largo_m, valorar_trayecto.llego, valorar_trayecto.valoracion,
          valorar_trayecto.accesible, valorar_trayecto.ruido, nullif(btrim(valorar_trayecto.comentario), ''))
  returning * into fila;
  return jsonb_build_object('id', fila.id, 'creado_en', fila.creado_en);
exception
  when check_violation or not_null_violation then
    raise exception 'encuesta_invalida';
end;
$$;

revoke execute on function public.valorar_trayecto(text, float8, float8, float8, float8, text, float8, text,
                                                   smallint, text, smallint, text) from public;
grant execute on function public.valorar_trayecto(text, float8, float8, float8, float8, text, float8, text,
                                                  smallint, text, smallint, text) to anon, authenticated;

-- ---------- 3. Ficha: contactos de emergencia y perfil de ruta ----------

-- Hasta 5 contactos: [{"nombre": "...", "telefono": "+56 9 ...", "relacion": "..."}].
create or replace function public.contactos_validos(c jsonb)
returns boolean
language sql
immutable
set search_path = public, extensions
as $$
  select jsonb_typeof(c) = 'array' and jsonb_array_length(c) <= 5
     and not exists (
       select 1 from jsonb_array_elements(c) e
       where jsonb_typeof(e) <> 'object'
          or (select count(*) from jsonb_object_keys(e) k where k not in ('nombre', 'telefono', 'relacion')) > 0
          or jsonb_typeof(e -> 'nombre') is distinct from 'string'
          or char_length(btrim(e ->> 'nombre')) not between 1 and 50
          or jsonb_typeof(e -> 'telefono') is distinct from 'string'
          or (e ->> 'telefono') !~ '^\+?[0-9 ]{3,20}$'
          or (e ? 'relacion' and (jsonb_typeof(e -> 'relacion') <> 'string' or char_length(e ->> 'relacion') > 40)));
$$;

alter table public.fichas
  add column contactos jsonb not null default '[]'::jsonb
    constraint fichas_contactos check (contactos_validos(contactos)),
  add column perfil_ruta text not null default 'normal'
    constraint fichas_perfil_ruta check (perfil_ruta in ('silla', 'neuro', 'mayor', 'normal'));

grant insert (contactos, perfil_ruta) on public.fichas to authenticated;
grant update (contactos, perfil_ruta) on public.fichas to authenticated;
