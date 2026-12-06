-- Consultas de la demo contra la base local, después de la carga real:
--   psql -h localhost -p 55432 -U postgres -d rovalia -f supabase/local/demo.sql
-- Viaje de la demo: Metro Tobalaba (-33.41812, -70.60165) → Hospital del Salvador (-33.43402, -70.62487).
\pset pager off
\timing on

\echo '== ruta a pie, por perfil: largo, tramos probable / desconocido, cruces =='
select p.perfil,
       round((r ->> 'largo_m')::numeric) as largo_m,
       r ->> 'tramos_probables' as probables,
       r ->> 'tramos_desconocidos' as desconocidos,
       r -> 'cruces' as cruces,
       r ->> 'error' as error
from unnest(array['normal', 'silla', 'ciego', 'neuro', 'mayor']) as p(perfil),
     lateral (select ruta(-33.41812, -70.60165, -33.43402, -70.62487, p.perfil) as r) x;

\echo '== ruta_metro, por perfil: estaciones, accesos, andenes, tiempo en tren, recomendación =='
select p.perfil,
       r -> 'estaciones' as estaciones,
       r -> 'segmentos' -> 1 -> 'acceso_subida' ->> 'ref' as acceso_subida,
       r -> 'segmentos' -> 1 -> 'acceso_bajada' ->> 'ref' as acceso_bajada,
       r -> 'segmentos' -> 1 ->> 'anden_subida' as anden_subida,
       r -> 'segmentos' -> 1 ->> 'anden_bajada' as anden_bajada,
       r ->> 'tiempo_metro_s' as tren_s,
       round((r ->> 'largo_a_pie_m')::numeric) as a_pie_m,
       r -> 'sin_acceso_etiquetado' as sin_acceso,
       r ->> 'recomendada' as recomendada,
       r ->> 'error' as error
from unnest(array['normal', 'silla', 'ciego', 'mayor']) as p(perfil),
     lateral (select ruta_metro(-33.41812, -70.60165, -33.43402, -70.62487, p.perfil) as r) x;

\echo '== accesos de Metro de Tobalaba y Salvador =='
select atributos ->> 'estacion' as estacion, atributos ->> 'ref' as ref,
       atributos ->> 'wheelchair' as wheelchair, atributos ->> 'elevator' as elevator, nombre
from lugares
where tipo = 'acceso_metro' and atributos ->> 'estacion' in ('TB-TOB', 'SA')
order by 1, 2;

\echo '== puntos_falla alrededor de Salvador: features por capa =='
select f -> 'properties' ->> 'capa' as capa, count(*)
from jsonb_array_elements(puntos_falla(-33.44, -70.635, -33.425, -70.615) -> 'features') f
group by 1 order by 1;

\echo '== andenes no accesibles (toda el área) =='
select stop_id, nombre, linea, sentido from metro_andenes where accesible = false;

\echo '== desvio: celdas en el recuadro de la demo (vacío si no se corrió rovalia_etl.desvio) =='
select count(*) as celdas,
       round(avg((f -> 'properties' ->> 'pct_desconocido')::numeric), 1) as pct_desconocido_medio,
       round(avg((f -> 'properties' ->> 'pct_sin_ruta')::numeric), 1) as pct_sin_ruta_medio
from jsonb_array_elements(desvio(-33.44, -70.63, -33.41, -70.59) -> 'features') f;
