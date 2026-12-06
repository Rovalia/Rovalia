-- Relevamiento: cada marca trae un identificador creado en el teléfono (cliente_uid). Si el envío llegó
-- pero la respuesta no (mala señal), el teléfono la reintenta: con el mismo cliente_uid no se duplica.
-- El 2026-12-06 un teléfono reenvió 40 marcas en 37 s. Los parámetros nuevos tienen valor por omisión:
-- las páginas ya abiertas (sin cliente_uid) siguen funcionando.

alter table public.relevamiento add column if not exists cliente_uid uuid;
create unique index if not exists relevamiento_cliente_uid_idx on public.relevamiento (cliente_uid) where cliente_uid is not null;

drop function if exists public.relevamiento_marcar_tramo(text, bigint, jsonb, text);
drop function if exists public.relevamiento_marcar_punto(text, float8, float8, text, text, text);
drop function if exists public.relevamiento_trazo(text, jsonb, text);

create function public.relevamiento_marcar_tramo(codigo text, tramo_id bigint, cambios jsonb, autor text,
  cliente_uid uuid default null)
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
  select r.id into marca from relevamiento r where r.cliente_uid = relevamiento_marcar_tramo.cliente_uid;
  if marca is not null then
    select * into t from tramos where id = tramo_id;
    return jsonb_build_object('id', marca, 'repetida', true,
      'tramo', case when t.id is null then null else jsonb_build_object('id', t.id) || privado.tramo_valores(t) end);
  end if;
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
  insert into relevamiento (tipo, geom, cambios, antes, autor, cliente_uid)
  values ('tramo', t.geom, cambios, privado.tramo_valores(t), nullif(trim(autor), ''), relevamiento_marcar_tramo.cliente_uid)
  returning id into marca;
  perform privado.tramo_aplicar(t.id, cambios, now());
  select * into t from tramos where id = tramo_id;
  return jsonb_build_object('id', marca, 'tramo', jsonb_build_object('id', t.id) || privado.tramo_valores(t));
end;
$$;

create function public.relevamiento_marcar_punto(codigo text, lat float8, lon float8, tipo text,
  nota text, autor text, cliente_uid uuid default null)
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
  select r.id into marca from relevamiento r where r.cliente_uid = relevamiento_marcar_punto.cliente_uid;
  if marca is not null then
    return jsonb_build_object('id', marca, 'repetida', true);
  end if;
  if tipo not in ('rampa', 'ascensor', 'escalera', 'entrada_accesible', 'bano_accesible', 'podotactil',
                  'acceso', 'banca', 'pilar', 'otro') then
    raise exception 'tipo_invalido';
  end if;
  if lat is null or lon is null or lat not between -33.48 and -33.35 or lon not between -70.64 and -70.47 then
    raise exception 'coordenadas_invalidas';
  end if;
  if char_length(nota) > 200 or char_length(autor) > 40 then
    raise exception 'texto_muy_largo';
  end if;
  insert into relevamiento (tipo, geom, cambios, autor, cliente_uid)
  values ('punto', ST_SetSRID(ST_MakePoint(lon, lat), 4326),
          jsonb_strip_nulls(jsonb_build_object('punto', tipo, 'nota', nullif(trim(nota), ''))),
          nullif(trim(autor), ''), relevamiento_marcar_punto.cliente_uid)
  returning id into marca;
  return jsonb_build_object('id', marca);
end;
$$;

create function public.relevamiento_trazo(codigo text, coords jsonb, autor text, cliente_uid uuid default null)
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
  previa relevamiento;
begin
  perform privado.relevamiento_exigir(codigo);
  select * into previa from relevamiento r where r.cliente_uid = relevamiento_trazo.cliente_uid;
  if found then
    select t.id into tid from tramos t where t.id >= 9000000000000 and ST_Equals(t.geom, previa.geom) limit 1;
    return jsonb_build_object('id', previa.id, 'tramo_id', tid, 'repetida', true);
  end if;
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
  insert into relevamiento (tipo, geom, autor, cliente_uid)
  values ('trazo', (select geom from tramos where id = tid), nullif(trim(autor), ''), relevamiento_trazo.cliente_uid)
  returning id into marca;
  return jsonb_build_object('id', marca, 'tramo_id', tid);
end;
$$;

revoke execute on function public.relevamiento_marcar_tramo(text, bigint, jsonb, text, uuid),
  public.relevamiento_marcar_punto(text, float8, float8, text, text, text, uuid),
  public.relevamiento_trazo(text, jsonb, text, uuid) from public;
grant execute on function public.relevamiento_marcar_tramo(text, bigint, jsonb, text, uuid),
  public.relevamiento_marcar_punto(text, float8, float8, text, text, text, uuid),
  public.relevamiento_trazo(text, jsonb, text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
