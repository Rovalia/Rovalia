-- Prepara una base Postgres local (con PostGIS y pgRouting instalados) para que las migraciones
-- y los tests de etl/tests corran como en Supabase, sin tocar el proyecto compartido.
-- Uso: ver supabase/local/README.md.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
end $$;

create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated;

-- En Supabase, `extensions` está en el search_path de todos los roles.
do $$
begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
end $$;
