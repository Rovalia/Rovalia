# Rovalia: documento de diseño

**Fecha:** 2026-12-05
**Estado:** borrador para revisión del equipo
**Track:** 01 · Sociedad, Ciudades y Territorio (CChC)

> Convención: lo que decidió el equipo va sin marca. Lo que propuso Claude y el equipo todavía no ha confirmado va marcado como **[propuesta]**.

---

## 1. Intención

La información con que se planifican las ciudades está dispersa y es ilegible (enunciado del track). En movilidad esto le pega más fuerte a quien menos margen tiene. Para una persona en silla de ruedas, una persona neurodivergente o un adulto mayor, la "ruta más corta" de Google Maps puede pasar por una vereda sin rebaje, por una avenida ensordecedora o por una cuesta sin dónde sentarse.

**Rovalia es movilidad inteligente para personas con discapacidad, neurodivergentes y de tercera edad.** Junta en un solo grafo datos que hoy no se hablan entre sí (calles de OpenStreetMap, transporte público, ruido, lugares) y calcula rutas según lo que necesita cada persona.

Esos mismos datos, vistos al revés, muestran **dónde falla la ciudad**. Eso es lo que le sirve a quien planifica, y es lo que conecta el proyecto con el track.

## 2. Para quién

| Perfil | Qué necesita de una ruta |
|---|---|
| Persona en silla de ruedas / movilidad reducida | Tramos transitables: rebajes en los cruces, sin escaleras y paradas de transporte accesibles |
| Persona neurodivergente | Poco ruido y poca gente; *safepoints* (lugares tranquilos donde parar) cerca del camino |
| Adulto mayor | Pocas pendientes, trayectos cortos entre lugares de descanso (bancas, plazas) |
| Quien planifica (municipio, CChC) | Ver dónde la ciudad obliga a desviarse o donde no hay información |

**Fase posterior (fuera de alcance ahora):** guía en tiempo real para personas ciegas (el "lazarillo digital"), posiblemente sobre la base de Soundscape (ver §9).

## 3. Historia de la demo **[propuesta]**

**Mismo viaje, tres personas.** De **Metro Tobalaba** (zona muy concurrida, junto al Costanera Center) al **Hospital del Salvador** (Providencia).

1. **Silla de ruedas:** la ruta evita tramos sin rebaje y escaleras.
2. **Neurodivergente:** la ruta va por calles tranquilas en lugar de por Av. Providencia, y muestra safepoints en el camino.
3. **Adulto mayor:** la ruta evita pendientes y pasa por bancas y plazas.

En el mapa se ven **tres rutas distintas para el mismo origen y destino**. Al final, la **vista para quien planifica** muestra los tramos donde la ruta accesible tuvo que desviarse o donde no hay datos.

## 4. Objetivos, no-objetivos y anti-objetivos

**Objetivos**
- Rutas a pie por perfil, en **Providencia y Las Condes**, calculadas sobre un grafo propio.
- Un grafo de conocimiento que una calles, paradas de transporte, lugares y safepoints.
- Un mapa web donde se elige el perfil, el origen y el destino, y se ve la ruta con su explicación ("evita 2 tramos sin rebaje").
- Una vista para quien planifica con los puntos de falla.

**No-objetivos (por ahora)**
- Guía en tiempo real para personas ciegas.
- App nativa (iOS o Android).
- Cobertura de todo Santiago.
- Sensores, cámaras o medición en vivo de aglomeración.
- Cuentas de usuario y reportes de la comunidad (pueden quedar como idea en el pitch).

**Anti-objetivos (cosas que harían fracasar el proyecto aunque "funcione")**
- **Dar falsa confianza.** Que un tramo no tenga información **no significa que sea accesible**. La ruta debe decir "sin información" y nunca presentarlo como seguro.
- **Romper los términos de Google.** No se guardan datos de Google Places en la base; solo el `place_id` (ver §6).
- **Una demo bonita sin datos reales detrás.** Los datos pueden ser aproximados, pero deben venir de fuentes reales y decir cuál es cada una.

## 5. Restricciones

- **Tiempo de hackathon:** se prioriza que la demo funcione de punta a punta sobre la completitud.
- **Stack decidido por el equipo:** **Cloudflare** para el front y **Supabase** para el back.
- **Área:** Providencia + Las Condes.
- **Google Maps Platform:** sus términos solo permiten guardar `place_id`; el resto se consulta en el momento.
- **Antigüedad de los datos:** el mapa de ruido del Gran Santiago (MMA) es de 2011.
- **Cobertura de OSM sin medir:** no sabemos cuántas veredas y cruces tienen etiquetas de accesibilidad en el área. Hay que medirlo al cargar.

## 6. Enfoques considerados

| Enfoque | Qué es | A favor | En contra |
|---|---|---|---|
| A. Python en memoria (OSMnx + NetworkX) | Grafo en memoria, rutas con NetworkX | El más rápido de prototipar | No es una base de datos; hace falta un servidor Python aparte |
| B. Neo4j (AuraDB) | Base de grafos con Cypher | Muy visual; cómodo para un agente | Rutas con costos incómodas; un servicio más fuera del stack |
| **C. Supabase: Postgres + PostGIS + pgRouting** | Grafo en tablas; rutas con `pgr_dijkstra` | Encaja en el stack decidido; una sola base para todo; API lista | Montarlo es algo más lento |

**Elegido: C.** El equipo decidió Supabase para el back, y Supabase ofrece pgRouting (verificado en su documentación). Así el grafo de calles, el grafo de conocimiento y las rutas viven en una sola base. OSMnx (de A) se usa solo en el script de carga.

## 7. Diseño

### 7.1 Arquitectura

```
Fuentes                            Carga (Python, se corre una vez)       Supabase
─────────                          ───────────────────────────────        ─────────────────────────────
OpenStreetMap (OSMnx/Overpass) ─┐                                       ┌ calles: nodos y tramos (PostGIS)
Croma: Red Movilidad (paradas) ─┼──► etl/ normaliza y calcula ─────────►├ lugares, safepoints, paradas
Mapa de ruido MMA 2011 ─────────┤      los atributos por tramo          ├ relaciones (grafo de conocimiento)
Elevación (DEM) ────────────────┘                                       └ función ruta(origen, destino, perfil)
                                                                                     ▲
Cloudflare Pages (mapa MapLibre + OSM) ──► Cloudflare Worker ────────────────────────┘
                                                └──► Google Places (en el momento; se guarda solo place_id)
```

### 7.2 Fuentes de datos

| Fuente | Qué aporta | Cómo |
|---|---|---|
| **OpenStreetMap** | Red peatonal y etiquetas: `wheelchair`, `kerb`, `tactile_paving`, `highway=steps`, `incline`, `crossing`, `traffic_signals:sound`, `amenity=bench`, `amenity=toilets`, parques, bibliotecas | OSMnx, red `walk`, con las etiquetas extra pedidas explícitamente |
| **Croma: Red Movilidad** | Paradas de Metro, bus y tren de Santiago con `wheelchair_boarding` y líneas | `red_movilidad_stops_search` por radio sobre el área. Verificado: devuelve accesibilidad por parada |
| **Mapa de ruido MMA (2011)** | Nivel de ruido por calle | **[propuesta]** Si el formato no es utilizable (p. ej. solo PDF), se aproxima el ruido según el tipo de vía de OSM (`trunk`/`primary` = ruidoso, `residential`/`footway` = tranquilo) y la fuente se marca como "estimada" |
| **Elevación** | Pendiente de cada tramo | **[propuesta]** DEM público (SRTM o Copernicus 30 m) mediante `osmnx.elevation`; si no se alcanza, la etiqueta `incline` de OSM |
| **Google Places** | Atributos de accesibilidad de negocios (`accessibilityOptions`: entrada, baño, estacionamiento) | Desde el Worker, en el momento, para los lugares que se muestran; solo se guarda `place_id` |

**Aglomeración [propuesta]:** no hay datos en vivo. Se usa un puntaje estático por tramo según la densidad de comercio cercano (OSM `shop`/`amenity`), la cercanía a estaciones grandes y el tipo de vía. Se presenta como estimación.

### 7.3 Modelo de datos **[propuesta]**

```sql
-- Grafo de calles (pgRouting)
nodos(id bigint pk, geom geometry(Point,4326))
tramos(
  id bigint pk, source bigint, target bigint, geom geometry(LineString,4326),
  largo_m float,
  pendiente_pct float,        -- null = sin dato
  ruido float,                -- 0..1
  ruido_fuente text,          -- 'mma_2011' | 'estimado_tipo_via'
  aglomeracion float,         -- 0..1, estimado
  accesible_silla text,       -- 'si' | 'no' | 'desconocido'
  motivo_no_accesible text,   -- 'escalera' | 'sin_rebaje' | ...
  osm_id bigint
)

-- Grafo de conocimiento
lugares(id pk, tipo text, nombre text, geom geometry(Point,4326),
        es_safepoint bool, atributos jsonb, fuente text, google_place_id text)
        -- tipo: 'parada' | 'banca' | 'bano' | 'parque' | 'biblioteca' | 'templo' | ...
relaciones(origen_id, destino_id, tipo text, atributos jsonb)
        -- tipo: 'cerca_de' (lugar↔tramo/nodo), 'sirve_linea', 'es_safepoint_de', ...
```

### 7.4 Rutas por perfil **[propuesta]**

Una función SQL `ruta(origen geography, destino geography, perfil text)` busca el nodo más cercano a cada punto, ejecuta `pgr_dijkstra` con un costo por perfil y devuelve la geometría, el largo y una lista de "por qué" (tramos evitados, safepoints cercanos).

| Perfil | Costo del tramo |
|---|---|
| `silla` | `largo_m` si `accesible_silla='si'`; `largo_m × 3` si es `'desconocido'`; **excluido** si es `'no'` |
| `neuro` | `largo_m × (1 + 2·ruido + 2·aglomeracion)` |
| `mayor` | `largo_m × (1 + 0.1·max(pendiente_pct,0))`, con una penalización extra en tramos largos sin banca cerca |
| `normal` | `largo_m` (sirve de comparación en la demo) |

Los pesos son un punto de partida y se ajustan para que la demo se vea sensata.

### 7.5 Front (Cloudflare Pages) **[propuesta]**

- Mapa **MapLibre GL** con teselas OSM, sin el mapa de Google.
- Selector de perfil, origen y destino (precargados con el viaje de la demo).
- Ruta dibujada y comparada con la ruta `normal`; tarjeta con el "por qué".
- Safepoints, bancas y paradas accesibles como capas.
- **Vista para quien planifica:** tramos `accesible_silla='no'` o `'desconocido'` en rojo/gris, y los puntos donde la ruta accesible se desvía más de la normal.

### 7.6 Worker (Cloudflare)

- Guarda en secreto las claves de Google y de Supabase (service role, si hace falta).
- Endpoints: `/ruta` (llama a la RPC de Supabase) y `/lugar/:place_id` (consulta Google Places en el momento).
- **Extra si sobra tiempo [propuesta]:** un agente con Claude que responde preguntas en lenguaje natural ("¿dónde hay un lugar tranquilo cerca de Los Leones?") usando como herramientas consultas a Supabase.

### 7.7 Estructura del repo **[propuesta]**

```
etl/            script Python de carga (OSMnx, Croma, ruido, elevación → Supabase)
supabase/       migraciones SQL (tablas, índices, función ruta)
web/            front estático para Cloudflare Pages
worker/         Cloudflare Worker
docs/           diseño y planes
```

## 8. Riesgos y cómo se manejan

| Riesgo | Mitigación |
|---|---|
| OSM tiene pocas etiquetas de accesibilidad en el área | Medirlo al principio. Mostrar "desconocido" honestamente y convertirlo en argumento: la vista para quien planifica muestra justo ese vacío de información |
| El mapa de ruido 2011 no se puede usar | Ruido estimado por tipo de vía, marcado como estimado |
| La API de Croma no permite descargar todas las paradas del área de una vez | Recorrer el área con búsquedas por radio en grilla (hasta 5 km, 100 por página) |
| pgRouting lento sobre el área completa | Limitar la subconsulta de tramos a un recuadro alrededor de origen y destino |
| Se acaba el tiempo | Orden de prioridad: (1) carga OSM + ruta `silla`/`normal`, (2) mapa web, (3) perfiles `neuro` y `mayor`, (4) vista para quien planifica, (5) Google Places, (6) agente |

## 9. Trabajo futuro (para el pitch)

- **Lazarillo digital** para personas ciegas, partiendo de Soundscape (código abierto, MIT): `soundscape-community/soundscape` (iOS) y `soundscape-community/soundscape-web-client` (web, TypeScript). Ojo: ya existe una app chilena llamada "Lazarillo", así que no conviene usar ese nombre.
- Reportes de la comunidad (vereda rota, obra sin señalizar) que alimentan el grafo.
- Datos en vivo de aglomeración y ruido (sensores, afluencia del Metro).
- Más comunas.

## 10. Qué queda a criterio de quien construye

- Librerías concretas del front (framework o JS plano) y del Worker.
- El detalle de los pesos de costo, mientras la demo muestre diferencias claras entre perfiles.
- Cómo se divide el `etl/` en pasos.

## 11. Decisiones tomadas por Claude que el equipo debe revisar

1. La historia de la demo (Tobalaba → Hospital del Salvador, tres perfiles).
2. MapLibre + OSM en vez del mapa de Google en el front.
3. Que la navegación a pie la haga pgRouting y no la API de rutas de Google.
4. El ruido estimado por tipo de vía como respaldo del mapa 2011.
5. La aglomeración como puntaje estático estimado.
6. La elevación desde un DEM público para el perfil de adulto mayor.
7. El modelo de datos y las fórmulas de costo (§7.3 y §7.4).
8. El agente con Claude como extra, no como parte del núcleo.
9. La estructura de carpetas del repo.
