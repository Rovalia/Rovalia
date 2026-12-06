-- Etiquetas del clasificador (spec §6.4). No salen del ETL: la recarga no las toca.
-- Se muestran aparte de los datos verificados, rotuladas "según comentarios".

create table public.etiquetas_lugar (
  clave       text not null,
  etiqueta    text not null check (etiqueta in ('entrada_con_escalon', 'rampa', 'bano_accesible', 'ascensor',
                'ruidoso', 'tranquilo', 'sala_calma', 'personal_capacitado', 'hora_silenciosa')),
  valor       text not null check (valor in ('si', 'no')),
  evidencia   text not null check (evidencia <> ''),
  fuente      text not null check (fuente in ('calificacion', 'osm', 'curado')),
  confianza   real not null check (confianza between 0 and 1),
  modelo      text,
  generado_en timestamptz not null default now(),
  primary key (clave, etiqueta, fuente)
);

alter table public.etiquetas_lugar enable row level security;
create policy etiquetas_lugar_lectura on public.etiquetas_lugar for select to anon, authenticated using (true);
revoke all on public.etiquetas_lugar from anon, authenticated;
grant select on public.etiquetas_lugar to anon, authenticated;

-- Estado del job: una sola fila. Solo la service role la usa.
create table public.clasificador_estado (
  id            int primary key default 1 check (id = 1),
  ultima_pasada timestamptz
);
insert into public.clasificador_estado (id) values (1);

alter table public.clasificador_estado enable row level security;
revoke all on public.clasificador_estado from anon, authenticated;

-- Etiquetas de un lugar con confianza >= 0.6 (umbral para mostrarlas).
create or replace function public.etiquetas_de_lugar(clave text)
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'etiqueta', e.etiqueta, 'valor', e.valor, 'evidencia', e.evidencia, 'fuente', e.fuente,
      'confianza', e.confianza, 'generado_en', e.generado_en)
    order by e.etiqueta, e.confianza desc), '[]'::jsonb)
  from etiquetas_lugar e
  where e.clave = etiquetas_de_lugar.clave and e.confianza >= 0.6
$$;

grant execute on function public.etiquetas_de_lugar(text) to anon, authenticated;
