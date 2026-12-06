-- Clave estable de lugar (spec §6.1) e infraestructura de jobs periódicos (pg_cron + pg_net → Edge Functions).

-- 1. lugares.clave: los id cambian en cada carga; la clave no (osm:<element>/<id>, metro:<stop_id>, ...).
--    Las filas que ya están quedan con 'legacy:<id>' hasta la próxima recarga del ETL.
alter table public.lugares add column clave text;
update public.lugares set clave = 'legacy:' || id;
alter table public.lugares alter column clave set not null;
alter table public.lugares add constraint lugares_clave_key unique (clave);

alter table rovalia_test.lugares add column clave text;
update rovalia_test.lugares set clave = 'legacy:' || id;
alter table rovalia_test.lugares alter column clave set not null;
alter table rovalia_test.lugares add constraint lugares_clave_key unique (clave);

-- 2. capas: agrega la propiedad clave.
create or replace function public.capas(min_lat float8, min_lon float8, max_lat float8, max_lon float8)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  caja geometry := validar_bbox(min_lat, min_lon, max_lat, max_lon);
begin
  return (
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(l.geom)::jsonb,
      'properties', jsonb_build_object(
        'id', l.id, 'clave', l.clave, 'tipo', l.tipo, 'nombre', l.nombre, 'es_safepoint', l.es_safepoint,
        'wheelchair_boarding', l.atributos ->> 'wheelchair_boarding', 'google_place_id', l.google_place_id))
      order by l.id), '[]'::jsonb))
    from lugares l
    where l.geom && caja);
end;
$$;

-- 3. Jobs: pg_cron dispara pg_net, que llama a una Edge Function con el header x-cron-token.
create extension if not exists pg_cron;
-- pg_net en `extensions` (no en public: lo marca el linter de seguridad). En Supabase se aplicó
-- aparte, como migración `pg_net_en_extensions` (drop + create with schema extensions).
create extension if not exists pg_net with schema extensions;

-- Secreto aleatorio generado aquí; nunca aparece en el código ni en cron.job.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_token',
                           'Token que pg_cron manda a las Edge Functions (header x-cron-token)')
where not exists (select 1 from vault.secrets where name = 'cron_token');

-- Las Edge Functions la llaman con la service role para validar el header.
create or replace function public.cron_token_valido(token text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(token is not null and token = (
    select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'cron_token'), false)
$$;

revoke execute on function public.cron_token_valido(text) from public, anon, authenticated;
grant execute on function public.cron_token_valido(text) to service_role;

-- Programa (o reprograma) un job que llama a /functions/v1/<funcion>. El token se lee de Vault
-- cada vez que corre el job: no queda copiado en cron.job.
create or replace function public.programar_job(nombre text, cron text, funcion text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if funcion is null or funcion !~ '^[a-z0-9_-]+$' then
    raise exception 'funcion_invalida';
  end if;
  perform cron.schedule(nombre, cron, format(
    $cmd$select net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_token')),
      body := '{}'::jsonb)$cmd$,
    'https://kfysmokfvcqryupexher.supabase.co/functions/v1/' || funcion));
end;
$$;

revoke execute on function public.programar_job(text, text, text) from public, anon, authenticated;
grant execute on function public.programar_job(text, text, text) to service_role;
