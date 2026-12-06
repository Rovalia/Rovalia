-- Relevamiento: pendiente medida con el teléfono (número, no solo plana/suave/fuerte) y puntos de
-- banca y pilar (los reconoce la cámara).

-- Cambios válidos: además de 'pendiente' (plana/suave/fuerte), 'pendiente_pct' numérico entre 0 y 60.
create or replace function privado.relevamiento_cambios_validos(c jsonb)
returns bool
language sql
immutable
as $$
  select coalesce(jsonb_typeof(c) = 'object'
    and c <> '{}'::jsonb
    and not exists (
      select 1 from jsonb_object_keys(c) k
      where k not in ('accesible_silla', 'motivo', 'pendiente', 'pendiente_pct', 'ruido', 'gente', 'banca', 'podotactil'))
    and coalesce(c->>'accesible_silla' in ('si', 'no'), not c ? 'accesible_silla')
    and coalesce(c->>'motivo' in ('escalera', 'peldano', 'superficie', 'angosto', 'pendiente', 'otro'), not c ? 'motivo')
    and coalesce(c->>'pendiente' in ('plana', 'suave', 'fuerte'), not c ? 'pendiente')
    and coalesce(jsonb_typeof(c->'pendiente_pct') = 'number' and (c->>'pendiente_pct')::float8 between 0 and 60,
                 not c ? 'pendiente_pct')
    and not (c ? 'pendiente' and c ? 'pendiente_pct')
    and coalesce(c->>'ruido' in ('bajo', 'medio', 'alto'), not c ? 'ruido')
    and coalesce(c->>'gente' in ('poca', 'media', 'mucha'), not c ? 'gente')
    and coalesce(jsonb_typeof(c->'banca') = 'boolean', not c ? 'banca')
    and coalesce(jsonb_typeof(c->'podotactil') = 'boolean', not c ? 'podotactil')
    -- Un motivo solo acompaña a "no accesible".
    and (not c ? 'motivo' or coalesce(c->>'accesible_silla' = 'no', false)), false)
$$;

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
    pendiente_pct = coalesce(round((c->>'pendiente_pct')::numeric, 1)::float8,
      case c->>'pendiente' when 'plana' then 0 when 'suave' then 4 when 'fuerte' then 10 else t.pendiente_pct end),
    ruido = case c->>'ruido' when 'bajo' then 0.1 when 'medio' then 0.4 when 'alto' then 0.8 else t.ruido end,
    ruido_fuente = case when c ? 'ruido' then 'relevamiento' else t.ruido_fuente end,
    aglomeracion = case c->>'gente' when 'poca' then 0 when 'media' then 0.4 when 'mucha' then 0.8
      else t.aglomeracion end,
    banca_cerca = coalesce((c->>'banca')::bool, t.banca_cerca),
    guia_podotactil = coalesce((c->>'podotactil')::bool, t.guia_podotactil),
    relevado_en = greatest(coalesce(t.relevado_en, cuando), cuando)
  where t.id = tramo_id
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
                  'acceso', 'banca', 'pilar', 'otro') then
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

revoke execute on function privado.relevamiento_cambios_validos(jsonb), privado.tramo_aplicar(bigint, jsonb, timestamptz)
  from public, anon, authenticated;
