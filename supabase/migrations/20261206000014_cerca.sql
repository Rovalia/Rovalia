-- Lo que pide el front de Cerca (web/index.html): la ficha de un lugar y la ficha de apoyo de la persona.

-- 1. lugar(clave): lo que la ficha del lugar muestra (spec info-lugares §7). Solo campos conocidos de
--    lugares.atributos, nunca el jsonb completo. estacion: la de un ascensor (atributos.estacion) o el
--    stop_id de una estación de Metro, que es la clave de estado_metro_estacion.
create or replace function public.lugar(clave text)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce((
    select jsonb_build_object(
      'clave', l.clave, 'nombre', l.nombre, 'tipo', l.tipo, 'es_safepoint', l.es_safepoint,
      'lat', ST_Y(l.geom), 'lon', ST_X(l.geom), 'fuente', l.fuente, 'google_place_id', g.place_id,
      'categoria', a ->> 'categoria', 'wheelchair', a ->> 'wheelchair',
      'toilets_wheelchair', a ->> 'toilets_wheelchair', 'wheelchair_boarding', a ->> 'wheelchair_boarding',
      'estacion', coalesce(a ->> 'estacion', a ->> 'stop_id'), 'lineas', a -> 'lineas',
      'protocolo', a -> 'protocolo', 'accesibilidad', a -> 'accesibilidad', 'contacto', a -> 'contacto',
      'pendiente', a ->> 'pendiente', 'fuente_url', a ->> 'fuente_url', 'estado', a ->> 'estado',
      'verificado_en', a ->> 'verificado_en')
    from lugares l
    cross join lateral (select l.atributos as a) x
    left join google_place_ids g on g.clave = l.clave
    where l.clave = lugar.clave), '{"error": "sin_lugar"}'::jsonb)
$$;
revoke execute on function public.lugar(text) from public;
grant execute on function public.lugar(text) to anon, authenticated;

-- 2. fichas: la ficha de apoyo (antes solo en localStorage). Una por persona; la escribe y la lee solo
--    su dueña (sesión anónima o con correo). Lleva datos sensibles (condición): anon no la toca, nadie
--    ve la de otra persona, y se borra con la cuenta.
create table public.fichas (
  usuario_id uuid primary key default auth.uid() references auth.users on delete cascade,
  alias text not null check (char_length(btrim(alias)) between 1 and 50 and char_length(alias) <= 50),
  condicion text check (char_length(condicion) <= 100),
  comunicacion text check (char_length(comunicacion) <= 80),
  necesidades text not null check (char_length(btrim(necesidades)) between 1 and 300
                                   and char_length(necesidades) <= 300),
  evitar text check (char_length(evitar) <= 200),
  abrir_orientacion boolean not null default false,
  aviso_directo boolean not null default false,
  ubicacion_aviso text check (char_length(ubicacion_aviso) <= 100),
  permiso_tutor boolean not null default false,
  nombre_tutor text check (char_length(nombre_tutor) <= 50),
  actualizado_en timestamptz not null default now(),
  -- Sin permiso no se guarda el tutor; con permiso, hace falta su nombre.
  constraint fichas_tutor check (case when permiso_tutor then coalesce(btrim(nombre_tutor), '') <> ''
                                      else nombre_tutor is null end)
);

alter table public.fichas enable row level security;
create policy fichas_propia_select on public.fichas for select to authenticated
  using (usuario_id = (select auth.uid()));
create policy fichas_propia_insert on public.fichas for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy fichas_propia_update on public.fichas for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy fichas_propia_delete on public.fichas for delete to authenticated
  using (usuario_id = (select auth.uid()));

-- usuario_id y actualizado_en no los escribe la persona.
revoke all on public.fichas from public, anon, authenticated;
grant select, delete on public.fichas to authenticated;
grant insert (alias, condicion, comunicacion, necesidades, evitar, abrir_orientacion, aviso_directo,
              ubicacion_aviso, permiso_tutor, nombre_tutor) on public.fichas to authenticated;
grant update (alias, condicion, comunicacion, necesidades, evitar, abrir_orientacion, aviso_directo,
              ubicacion_aviso, permiso_tutor, nombre_tutor) on public.fichas to authenticated;
grant select, insert, update, delete on public.fichas to service_role;

create or replace function privado.fichas_renovar_fecha()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
revoke execute on function privado.fichas_renovar_fecha() from public, anon, authenticated;
create trigger fichas_renovar_fecha before update on public.fichas
  for each row execute function privado.fichas_renovar_fecha();
