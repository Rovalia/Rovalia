-- Clasificador: textos_a_clasificar devuelve también el nombre del lugar y la frase propia de los
-- curados (atributos.accesibilidad.detalle). La Edge Function usa el detalle en vez de bajar la
-- página, que puede listar varios lugares (las dependencias de Providencia comparten una), y le
-- pasa el nombre al modelo para que ignore frases sobre otros lugares.
create or replace function public.textos_a_clasificar(completo boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  desde timestamptz := (select coalesce(ultima_pasada, '-infinity') from privado.clasificador_estado where id = 1);
  hay_calificaciones boolean := to_regclass('public.calificaciones') is not null;
  comentarios jsonb := '{}'::jsonb;  -- clave -> [{fuente, texto}]
  nuevas text[] := '{}';
begin
  if hay_calificaciones then
    execute $q$
      select coalesce(jsonb_object_agg(clave, textos), '{}'::jsonb)
      from (select c.clave, jsonb_agg(jsonb_build_object('fuente', 'calificacion', 'texto', c.comentario)
                                      order by c.creado_en desc) as textos
            from (select clave, comentario, creado_en,
                         row_number() over (partition by clave order by creado_en desc) as n
                  from calificaciones
                  where not oculta and nullif(btrim(comentario), '') is not null) c
            where c.n <= 20
            group by c.clave) t$q$ into comentarios;
    execute $q$
      select coalesce(array_agg(distinct clave), '{}') from calificaciones
      where not oculta and nullif(btrim(comentario), '') is not null and creado_en > $1$q$
      into nuevas using desde;
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object('clave', x.clave, 'nombre', x.nombre, 'textos', x.textos, 'fuente_url', x.fuente_url, 'detalle', x.detalle)
                              order by x.clave), '[]'::jsonb)
    from (
      select l.clave, l.nombre, nullif(btrim(l.atributos -> 'accesibilidad' ->> 'detalle'), '') as detalle,
             coalesce(comentarios -> l.clave, '[]'::jsonb)
               || coalesce((select jsonb_agg(jsonb_build_object('fuente', 'osm', 'texto', t.texto) order by t.orden)
                            from (values (1, l.atributos ->> 'description'),
                                         (2, l.atributos ->> 'wheelchair:description')) t(orden, texto)
                            where nullif(btrim(t.texto), '') is not null), '[]'::jsonb) as textos,
             nullif(btrim(l.atributos ->> 'fuente_url'), '') as fuente_url
      from lugares l
      where case when completo then true else l.clave = any(nuevas) end
    ) x
    where jsonb_array_length(x.textos) > 0 or x.fuente_url is not null);
end;
$$;

