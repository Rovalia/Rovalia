# Grafo de Rovalia en Supabase: contrato de las RPC

Proyecto `kfysmokfvcqryupexher`.

> **Migraciones en producción:** se aplicaron con `apply_migration` y quedaron registradas con marcas de tiempo (`20261206004405`…) que no coinciden con los nombres de archivo de `supabase/migrations/`. No uses `supabase db push` sin antes alinear el historial (`supabase migration repair`): intentaría reaplicar todas. Una migración nueva se aplica sola, por ejemplo con `psql -f` o `apply_migration`. Datos de **Providencia y Las Condes** (OSM, Croma Red Movilidad, Copernicus DEM).
Todas las funciones se llaman por PostgREST con la clave `anon` (o con un usuario logueado, rol `authenticated`).
Las lecturas van por RPC (o por RLS, solo las filas propias). Los roles de la API **solo escriben** por estas RPC: `calificar`, `reportar_calificacion`, `avisar_peligro`, `quitar_peligro` y `valorar_trayecto`; además, cada persona escribe y borra su propia fila de `fichas`. No hay INSERT/UPDATE directo sobre `peligros`, `calificaciones` ni `encuestas_trayecto` (migración `20261206000020_escritura_solo_por_rpc.sql`): las RPC son las que validan.

```js
const { data, error } = await supabase.rpc("ruta", { o_lat, o_lon, d_lat, d_lon, perfil })
```

**Reglas para el front**

- Los `id` de tramos y lugares **cambian en cada carga** del ETL: no los guardes entre sesiones; sirven solo dentro de una respuesta. Para referirte a un lugar entre sesiones usa su `clave` (ver `capas`).
- Los errores "de negocio" vuelven como `200` con `{"error": "..."}`. Los de validación (`perfil_invalido`, `bbox_muy_grande`) vuelven como error de PostgREST (HTTP 400, `error.message` con ese texto).
- Ruido y aglomeración son **estimados** (`ruido_fuente = 'estimado_tipo_via'`): rotúlalos así.
- `accesible_silla = 'desconocido'` **no** significa accesible. Hoy es el 96,5 % de los tramos (ver Cobertura).

## `ruta(o_lat, o_lon, d_lat, d_lon, perfil) → jsonb`

`perfil ∈ 'silla' | 'neuro' | 'mayor' | 'normal'`. Busca el nodo más cercano en metros (≤ 150 m) a cada punto y corre `pgr_dijkstra` con el costo del perfil.

| Perfil | Costo por tramo |
|---|---|
| `silla` | `largo_m` si `'si'`; `largo_m × 3` si `'desconocido'`; excluido si `'no'` |
| `neuro` | `largo_m × (1 + 2·ruido + 2·aglomeración)` (ruido nulo cuenta 0,2) |
| `mayor` | `largo_m × (1 + 0,1·pendiente)`, × 1,3 si no hay banca a ≤ 75 m |
| `normal` | `largo_m` |

Respuesta real (Metro Tobalaba → Hospital del Salvador, `silla`, recortada a un tramo y un safepoint):

```json
{
  "perfil": "silla",
  "largo_m": 3299.7,
  "costo": 9402.8,
  "ruido_medio": 0.587,
  "tramos_desconocidos": 93,
  "geojson": {
    "type": "FeatureCollection",
    "features": [{
      "type": "Feature",
      "geometry": {"type": "LineString", "coordinates": [[-70.6018222, -33.4181239], [-70.6016376, -33.4182822]]},
      "properties": {"id": 30362, "accesible_silla": "desconocido", "ruido": 0.2,
                     "aglomeracion": 0.813, "pendiente_pct": null}
    }]
  },
  "safepoints": [{"id": 1128, "nombre": "Bibliometro", "tipo": "biblioteca", "lat": -33.4181528, "lon": -70.6017944}]
}
```

- `geojson.features` viene en el orden del recorrido.
- `ruido_medio` está ponderado por largo; `costo` es la suma del costo del perfil.
- `safepoints`: hasta 5 lugares tranquilos (parques, bibliotecas, templos y lugares con protocolo) a ≤ 75 m de algún nodo de la ruta, del más cercano al más lejano. `nombre` puede ser `null` (plazas sin nombre en OSM). Cada uno trae `protocolo` y `fuente_url` (ver `safepoint_cercano`).
- Mismo nodo de origen y destino: `largo_m = 0` y `features = []`.

El mismo viaje en los 4 perfiles (medido como `anon`, 0,2–0,45 s):

| Perfil | largo_m | ruido_medio | tramos_desconocidos |
|---|---|---|---|
| normal | 3039 | 0,617 | 81 |
| silla | 3300 | 0,587 | 93 |
| neuro | 3805 | 0,277 | 85 |
| mayor | 3209 | 0,626 | 91 |

Errores:

| Respuesta | Cuándo |
|---|---|
| `{"error":"fuera_de_area"}` | origen o destino sin nodo a ≤ 150 m (fuera de Providencia/Las Condes) |
| `{"error":"muy_lejos"}` | origen y destino a más de 10 km en línea recta (si además un extremo está fuera del área, gana `fuera_de_area`) |
| `{"error":"sin_ruta"}` | no hay camino para ese perfil (p. ej. `silla` con solo escaleras). **No** muestres la ruta normal en su lugar |
| excepción `perfil_invalido` | perfil fuera de los cuatro |

## `capas(min_lat, min_lon, max_lat, max_lon) → jsonb`

FeatureCollection de puntos de `lugares` en el recuadro. `properties`: `id, clave, tipo, nombre, es_safepoint, wheelchair_boarding, google_place_id, categoria, wheelchair, toilets_wheelchair, estacion, estado, fuente_url` (las que no aplican al tipo vienen `null`).

- `clave`: identificador **estable entre cargas** (no cambia si el lugar cambia de nombre o de tipo en OSM). Es lo que guardan calificaciones y etiquetas. Formato: `osm:<node|way|relation>/<id>` para lugares de OSM; `metro:<stop_id>` para estaciones de Metro (código de Croma tal cual, p. ej. `metro:TB-TOB`); `metro:<stop_id>:asc:<lat>,<lon>` para ascensores (coordenadas a 5 decimales); `curado:<slug>` para lugares de la carga curada.

- `tipo ∈ parada | banca | bano | parque | biblioteca | templo | comercio | ascensor | municipal | safepoint`.
- `comercio` (OSM `shop=*` y `amenity` restaurant, cafe, fast_food, bank, pharmacy, bar): `categoria` es el valor de `amenity` o `shop:<valor>` (p. ej. `cafe`, `shop:supermarket`); `wheelchair` y `toilets_wheelchair` son el tag de OSM tal cual (`yes | limited | no | designated`…) o `null`. **`null` es "sin información", no accesible**: hoy solo 141 de 4.053 comercios traen `wheelchair`.
- `ascensor`: accesos de tipo ascensor de metro.cl. `estacion` es el `stop_id`; su estado (por estación) está en `estado_metro_estacion(estacion)`.
- `municipal` y `safepoint`: lugares de la carga curada (`etl/data/lugares_curados.json`). Los lugares curados (también los OSM a los que la carga les agregó datos) traen `estado` y `fuente_url`: con `estado = 'fuente_publica'` muestra "según fuente pública" con el enlace; solo `'verificado'` se muestra como verificado. `estado = null`: el lugar no tiene datos curados.
- Paradas: las de Metro vienen de Croma (`wheelchair_boarding` real); las de bus, de OSM (`highway=bus_stop`; casi todas `unknown`).
- `google_place_id`: sale de la tabla `google_place_ids` (por `clave`); `null` mientras el Worker no haya buscado ese lugar. Ver "Google Places".

Ejemplo real: `capas(-33.43, -70.62, -33.41, -70.60)` → 1.658 features (con los comercios).

Error: excepción `bbox_muy_grande` si el recuadro mide más de 0,1° en alto o ancho, más o menos zoom 12. El front debe pedir "acerca el mapa".

## `puntos_falla(min_lat, min_lon, max_lat, max_lon) → jsonb`

Para la vista de quien planifica. FeatureCollection con dos capas, distinguidas por `properties.capa`:

- `capa = 'tramo'` (LineString): tramos con `accesible_silla ∈ ('no','desconocido')`. `properties`: `id, accesible_silla, motivo_no_accesible` (`escalera | sin_rebaje | wheelchair_no | null`).
- `capa = 'nodo'` (Point): cruces con `kerb = 'raised'`. `properties`: `id, motivo = 'sin_rebaje'`.

Ejemplo real: el mismo recuadro → 2420 features en 0,54 s. Mismo error `bbox_muy_grande`.

## `safepoint_cercano(lat, lon) → jsonb`

Para el SOS (spec §8.1). De los 10 safepoints más cercanos en línea recta (≤ 2 km), elige el de **menor costo `neuro`**, es decir, la ruta más tranquila y no necesariamente la más corta. Entre los que cuestan hasta 1,2 × el mínimo, **prefiere uno con protocolo** (sala de calma, personal capacitado u hora silenciosa).

```json
{"safepoint": {"id": 1128, "nombre": "Bibliometro", "tipo": "biblioteca", "lat": -33.4181528, "lon": -70.6017944,
               "protocolo": null, "fuente_url": null},
 "ruta": { ...misma forma que ruta(..., 'neuro')... }}
```

`protocolo` (también en cada elemento de `ruta(...).safepoints`), o `null` si no hay dato:

```json
{"sala_calma": true, "personal_capacitado": true,
 "hora_silenciosa": {"dias": "miércoles", "desde": "10:30", "hasta": "11:30"}}
```

Cada clave aparece solo si la fuente la da; dentro de `hora_silenciosa`, `dias`/`desde`/`hasta` pueden ser `null` (la fuente no dio el horario: no se inventa). Muéstralo con su fuente: "Hora silenciosa miércoles 10:30–11:30 · según mallplaza.com" (`fuente_url`). Hoy los safepoints con protocolo son los Unimarc y Sodimac del área (regla por marca) y Mallplaza Los Dominicos, todos `fuente_publica`.

Respuesta real desde Metro Tobalaba, en 0,45 s. Error: `{"error":"sin_safepoint"}` si no hay ninguno a ≤ 2 km con ruta.

## `estado_metro_estacion(estacion) → jsonb`

Estado de una estación de Metro del área y de sus ascensores, leído de metro.cl cada 5 minutos por la Edge Function `estado-metro` (job de `pg_cron`). `estacion` es el `stop_id` de Croma, el mismo de `capas` (`clave = 'metro:TB-TOB'` → `estacion = 'TB-TOB'`; en los ascensores, `atributos.estacion`).

```json
{"estacion": "TB-TOB", "abierta": true, "ascensores_fuera": 1, "ascensores_total": 7,
 "ascensores": [{"descripcion": "Ascensor de acceso ubicado en Av. Tobalaba con Av. Providencia (vereda sur) ...", "disponible": false},
                {"descripcion": "Ascensor Hall de combinación Línea 1 dirección San Pablo hacia Andén Línea 4 dirección Tobalaba", "disponible": true}],
 "actualizado_en": "2026-12-06T03:54:28.594+00:00", "ascensores_actualizado_en": "2026-12-06T03:54:28.594+00:00"}
```

- El estado es **por estación**: la lista textual de metro.cl no se puede emparejar con certeza con los puntos `tipo = 'ascensor'` de `capas`. Muestra "1 de 7 ascensores fuera de servicio" + la lista.
- `abierta`: todas sus líneas operativas (en combinaciones, `false` si alguna está cerrada). `null` si metro.cl no la informó nunca.
- Si una lectura falla, se conserva el último dato: muestra su hora. `actualizado_en` es la de `abierta`; `ascensores_actualizado_en` la de la lista. `ascensores`, `ascensores_fuera` y `ascensores_total` son `null` si la ficha nunca se pudo leer.
- Error: `{"error":"sin_dato"}` si la estación no está en la tabla.
- Tabla `estado_metro` (lectura pública): la escribe solo la Edge Function con la service role; la recarga del ETL no la toca.

## Google Places (contrato para el Worker)

Tabla `google_place_ids(clave text primary key, place_id text not null, buscado_en timestamptz)`. La recarga del ETL **no** la toca. `anon`/`authenticated` solo leen; escribe el Worker con la service role (secreto de Cloudflare). De Google **solo se guarda `place_id`** (términos de Google): nada de nombres, reseñas ni accesibilidad.

El Worker del MVP (`GET /api/lugar/:clave`, no implementado aquí):

1. Si la `clave` no está en `google_place_ids`: Places Text Search (New) con `textQuery = nombre` y `locationBias` círculo de 50 m en las coordenadas del lugar; si hay resultado, `upsert` de `(clave, place_id, buscado_en = now())` con la service role.
2. Place Details con field mask `displayName,accessibilityOptions,googleMapsUri`; se muestra tal cual, con la atribución de Google, sin guardarlo.
3. `reviews` solo si la persona toca "ver reseñas de Google" (tarifa más cara); no se guardan ni alimentan el clasificador.
4. Límite: 30 búsquedas por minuto por IP.

## Recintos interiores: `ruta_recinto` y `plano_recinto`

Para la demo en el salón (`recinto = 'auditorio-demo'`). Es un grafo de pasillos **aparte** del de calles, con coordenadas locales en metros: `x` va del escenario al fondo, `y` hacia abajo en el plano y el origen es la esquina de arriba del escenario. Nada de lat/lon: se dibuja como plano SVG, no sobre MapLibre.

```js
const { data } = await supabase.rpc("ruta_recinto", { recinto: "auditorio-demo", origen: "R1", destino: "Peluquería Calma", perfil: "neuro" })
const { data: plano } = await supabase.rpc("plano_recinto", { recinto: "auditorio-demo" })
```

- `origen` y `destino`: código de **baliza** (`R1`…`R15`, el QR pegado en ese cruce de pasillos), de **puesto** (`A1`…`A63`, se llega por su `nodo_acceso`) o **nombre del local** del puesto (`"Peluquería Calma"`). No distingue mayúsculas, y en los nombres tampoco tildes.
- **Locales.** Un puesto puede tener un local (`recinto_puestos.nombre` y `categoria`). En la demo son 19 de 63, con nombres inventados, repartidos al azar con semilla fija (salen siempre iguales) y espaciados: nunca dos pegados ni frente a frente cruzando un pasillo. Los locales con protocolo son zonas `lugar_con_protocolo` del tamaño de su puesto (`protocolo-a5`) y los ruidosos sin protocolo, zonas `ruido` (`ruido-a34`).
- Costo de un tramo: `largo_m × Π (1 + severidad·k)` sobre las zonas activas a ≤ `recintos.margen_zona_m` de su punto medio (las zonas se dibujan sobre los puestos; el margen alcanza el pasillo de al lado). Un `accidente` con severidad 1 excluye el tramo en todos los perfiles.

| `tipo` de zona | normal | neuro | silla | mayor | ciego |
|---|---|---|---|---|---|
| `congestion` | 0,3 | 4 | 2 | 1,5 | 2 |
| `ruido` (local sin protocolo) | 0 | 3 | 0 | 0,5 | 0,5 |
| `zona_silenciosa`, `lugar_con_protocolo` | sin costo: son refugios y se anuncian | | | | |

```json
{"perfil": "neuro", "largo_m": 29.1, "costo": 29.1,
 "puntos": [{"x": 2.2, "y": 6.9, "baliza": "R1", "lat": null, "lon": null}],
 "balizas": ["R1", "R14", "R4", "R11", "R7"],
 "avisos": [{"codigo": "protocolo-a5", "tipo": "lugar_con_protocolo", "refugio": true, "puesto": "A5", "lugar": "Peluquería Calma",
             "baliza_previa": "R11", "a_m": 28.1, "nombre": "Peluquería Calma (A5)",
             "mensaje": "En A5 está Peluquería Calma, con protocolo para personas neurodivergentes."}],
 "evitadas": [{"codigo": "accidente-a28", "tipo": "accidente", "nombre": "Accidente (A28, A29)"}]}
```

- `puntos` (recortado aquí) y `balizas` van en el orden del recorrido. `balizas` es la secuencia de QR que la persona va a ver.
- `avisos`: zonas activas que la ruta toca (o refugios a ≤ margen + 1 m), una vez cada una, en el orden del recorrido. `mensaje` es el texto para leer en voz alta. Para ubicar el aviso, usa `puesto` (si la zona es un local, su propio puesto; si no, el puesto junto al que se va caminando cuando aparece: "a la altura de A32"), `lugar` (el local de ese puesto, `null` si está libre: "junto a Electro Chispa") y `baliza_previa` (la última baliza antes de ella), **no** `a_m`: las medidas del salón son estimadas y `a_m` sirve solo para ordenar.
- `evitadas`: zonas negativas activas que la ruta no toca.
- Errores (`200`): `{"error":"recinto_desconocido"}`, `{"error":"punto_desconocido","codigo":"Z99"}`, `{"error":"sin_ruta"}`. Excepción `perfil_invalido`.
- `plano_recinto` devuelve `recinto`, `nodos`, `tramos`, `puestos` (con `nombre` y `categoria`) y `zonas` (polígonos en GeoJSON, coordenadas en metros) para dibujar el plano.

**Demo en vivo.** Las zonas `dinamica` (congestiones y accidente) se prenden y apagan con `activa`, solo con la clave de servicio o desde el panel (los roles de la API solo leen). `recinto_zonas` está en la publicación `supabase_realtime`: la app se suscribe y vuelve a pedir la ruta.

```sql
update recinto_zonas set activa = not activa, actualizado_en = now()
where recinto_id = 'auditorio-demo' and codigo = 'accidente-a28';
```

Con las medidas por defecto, de R1 (escenario) a R6 (fondo): sin el accidente (A28 y A29), `normal` va derecho por el pasillo central (28,2 m, R1 R2 R4 R5 R6) y `neuro` baja un pasillo para no pasar junto a los locales ruidosos de A24 y A34 ni la congestión de A31 (36,6 m, R1 R14 R4 R6). Con el accidente, `normal` rodea por el pasillo de abajo y cruza la congestión de A31 (32,4 m, R1 R14 R15 R6) y `neuro` rodea por más abajo (36,6 m, R1 R10 R9 R6).

**Georreferencia (opcional).** `recintos.origen` es la lat/lon del punto (0, 0) del plano (la esquina de arriba del escenario) y `recintos.giro_grados` el rumbo, desde el norte y en sentido horario, de la línea que va del escenario al fondo; el eje y del plano queda 90° a su derecha. Con eso:

- `ruta_recinto` agrega `lat` y `lon` a cada punto (vienen `null` si el recinto no tiene `origen`).
- `capa_recinto(recinto)` devuelve el salón como FeatureCollection en lat/lon para MapLibre: `properties.capa` es `'puesto'` (con `nombre` y `categoria`), `'zona'` (con `tipo`, `activa`, `severidad`) o `'baliza'`. Sin `origen`: `{"error":"sin_georreferencia"}`.
- `recinto_a_wgs84(recinto, geom)` pasa cualquier geometría del plano a lat/lon (rota y traslada en UTM 19S y corrige la convergencia, así que el giro es respecto del norte verdadero).

La ruta se sigue calculando en metros: adentro el celular se ubica por las balizas, no por GPS.

**Seed.** `cd etl && .venv/Scripts/python -m rovalia_etl.salon [--puesto-ancho 1.8 --puesto-fondo 0.9 --pasillo-v 1.2 --pasillo-h 1.2 --escenario 1.6] [--origen LAT LON --giro GRADOS]` escribe `supabase/seeds/salon_auditorio.sql`, que borra y vuelve a crear el recinto. Las medidas por defecto son una estimación: hay que medir el salón y volver a generarlo.

## Cobertura de la carga actual

| | |
|---|---|
| Nodos / tramos | 23.366 / 30.445 |
| Tramos `accesible_silla` | desconocido 96,5 % · no 2,8 % · sí 0,6 % |
| Motivos de `'no'` | sin_rebaje 586 · escalera 238 · wheelchair_no 35 |
| Lugares | comercios 4.053 · paradas 728 · bancas 681 · parques 362 · templos 86 · baños 57 · ascensores de Metro 42 · bibliotecas 19 · municipales 6 |
| Comercios con `wheelchair` | 141 de 4.053 (3,5 %) |
| Curados | 15 (0 verificados): 5 Unimarc + 3 Sodimac (regla por marca), Mallplaza Los Dominicos, 6 dependencias municipales de Providencia |
| Safepoints | 476 (9 con protocolo) |
| Estado de Metro | 33 estaciones, 123 ascensores en las fichas (3 fuera de servicio al 2026-12-06) |
| Paradas accesibles | 34 de 728 (4,7 %): las 33 estaciones de Metro y una parada de bus |
| Pendiente | 42,6 % de los tramos con dato (DEM en tramos ≥ 30 m, si no `incline`); p95 11,8 % |

**Para el pitch:** el 96,5 % de las veredas y cruces de Providencia y Las Condes no tiene información de accesibilidad en OpenStreetMap.

## `ruta_transporte(o_lat, o_lon, d_lat, d_lon, perfil, salida default now()) → jsonb`

Como `ruta`, pero puede combinar caminata con Metro y micros. Sin el límite de 10 km. Mismos campos que `ruta` (cada feature trae `modo`: `a_pie`, `metro` o `bus`, y en transporte `linea` y `color`), más:

```json
{"minutos": 12, "largo_m": 5823, "largo_pie_m": 252,
 "etapas": [
   {"modo": "a_pie", "largo_m": 164, "minutos": 2},
   {"modo": "metro", "linea": "L1", "linea_id": "L1", "linea_nombre": "Línea 1", "color": "#C8102E", "direccion": "Los Dominicos",
    "paradas": 6, "desde": {"id": "TB-TOB", "nombre": "Tobalaba", "lat": -33.418, "lon": -70.601},
    "hasta": {"id": "LD", "nombre": "Los Dominicos", "lat": -33.408, "lon": -70.545},
    "espera_min": 1, "viaje_min": 7, "minutos": 8, "largo_m": 5400, "afluencia": {"indice": 0.57, "nivel": "media"}},
   {"modo": "a_pie", "largo_m": 88, "minutos": 1}],
 "transporte": {"fuente": "GTFS_20261114_v2.zip", "cargado_en": "..."}}
```

- **Modelo por frecuencias** (no por horario): cada línea y sentido es un patrón (`transporte_patrones`) con sus paradas en el área, el tiempo entre paradas de un viaje típico de día hábil y la espera media (mitad del intervalo entre 7:00 y 21:00). El grafo suma al peatonal aristas de acceso (calle ↔ parada, hasta 150 m), subir, viaje y bajar (`transporte_aristas`, ids negativos). Si caminar es lo mejor, una sola etapa a pie.
- **Costo:** metros a pie equivalentes (segundos × 1,2 m/s). Subir suma la espera y un castigo por perfil (normal 60 s, mayor 180 s, silla y neuro 240 s).
- **Afluencia** (`transporte_afluencia`, por línea, sentido, tipo de día y media hora): subidas promedio de DTPM (validaciones Bip!, abril 2026) en todas las paradas de la línea, repartidas entre las líneas que comparten parada, por vehículo que pasa y por parada; normalizada al percentil 95 del modo en día laboral (1 = colapsada). Es una estimación, no un conteo a bordo. **Neuro:** no sube a una línea con 0,8 o más y el viaje pesa hasta 3,5 veces según la afluencia; mayor y silla, algo más. Se mira la hora de `salida` + 10 min, en hora de Santiago (los festivos cuentan por su día de la semana). `nivel_afluencia(indice)` → baja (< 0,35), media (< 0,6), alta (< 0,8), muy alta.
- **Silla:** solo estaciones de Metro con ascensores y todos funcionando (`estado_metro`, cada 5 min) y buses accesibles (`wheelchair_accessible`); una parada de micro sin dato cuesta 1,5 veces. Una estación cerrada no se usa con ningún perfil.
- Errores: `fuera_de_area`, `sin_ruta`; `perfil_invalido` como excepción.
- `afluencia_linea(linea, sentido, tipo_dia default hoy) → jsonb`: índice y nivel por media hora, para mostrarlos.
- Carga: `cd etl && .venv/Scripts/python -m rovalia_etl.transporte` (descarga a `etl/cache/` el GTFS vigente y las subidas de dtpm.cl; para otro GTFS, `--zip`). Reemplaza las tablas `transporte_*`; no toca el grafo peatonal.

## Migraciones y carga

- Las migraciones están en `migrations/` y se aplican con `apply_migration` (MCP). La versión remota es la hora en que se aplicó, no el prefijo del archivo.
- Jobs periódicos (`clave_y_jobs`): `pg_cron` + `pg_net` llaman a Edge Functions con el header `x-cron-token` (secreto de Vault `cron_token`, generado en SQL; nadie lo ve). Para programar uno, en una migración: `select programar_job('<nombre>', '<cron>', '<funcion>')`. La Edge Function valida el header con `cron_token_valido(token)` usando la service role. Ninguna de las dos es llamable con `anon`/`authenticated`.
- `esquema_grants` se aplicó aparte; su SQL está al final de `20261205000001_esquema.sql`.
- Carga curada: `etl/data/lugares_curados.json` (formato en `etl/rovalia_etl/curados.py`). Para marcar un dato como verificado, cambia `estado` a `"verificado"` con `verificado_en` (`YYYY-MM-DD`) y recarga.
- Recargar los datos: `cd etl && .venv/Scripts/python -m rovalia_etl.main`, o con `--sin-red` para usar solo `etl/cache/`. La escritura va en una sola transacción: si falla, queda la carga anterior.
- Tests: `cd etl && .venv/Scripts/python -m pytest`. Los grafos sintéticos están lejos del área (alrededor de -34.50, -70.00) dentro de transacciones que se revierten, y la carga se prueba en el esquema `rovalia_test`. Aun así escriben y bloquean tablas mientras corren, así que **los tests con base solo corren si `DATABASE_URL` apunta a `localhost`/`127.0.0.1`**; si apunta a otra base (por ejemplo la de producción en `etl/.env`) se omiten con un aviso y corren solo los tests sin base (segundos).
  - Contra producción, a sabiendas (unos 6 min, como antes): `ROVALIA_TESTS_EN_PRODUCCION=1 .venv/Scripts/python -m pytest`.
  - Contra un stack local (necesita Docker y la CLI de Supabase), desde la raíz del repo:

    ```bash
    supabase init                     # solo la primera vez: crea supabase/config.toml (no está versionado)
    supabase start                    # Postgres local en 127.0.0.1:54322
    export LOCAL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
    for f in supabase/migrations/*.sql; do psql "$LOCAL" -v ON_ERROR_STOP=1 -f "$f" || break; done
    psql "$LOCAL" -f supabase/seeds/salon_auditorio.sql     # opcional: test_salon_db.py lo genera solo
    cd etl && DATABASE_URL=$LOCAL .venv/Scripts/python -m pytest
    ```

    Las migraciones se aplican con `psql` y en orden de nombre (también sirve `supabase db reset`). No hace falta la carga del ETL: los tests arman sus propios datos en ZONA_TEST o en `rovalia_test`. Todavía no se probó de punta a punta con un stack local; si una migración falla, revisa que el stack traiga las extensiones que usa (`postgis`, `pgrouting`, `pg_cron`, `pg_net`).

## Calificaciones

Lo que la gente cuenta de un lugar (spec §6.3). Se guardan por `clave` de lugar (no por `id`), en `calificaciones`, y la recarga del ETL no las toca. Si un lugar desaparece de la carga, sus calificaciones quedan pero no se muestran.

Para calificar o reportar hay que iniciar sesión con Supabase Auth (la misma cuenta de la red de ayuda): el cliente de Supabase manda el JWT y `auth.uid()` identifica a la persona. Leer el resumen es público. `anon` no lee la tabla; cada persona autenticada solo ve y borra sus propias filas (RLS); crear o cambiar la propia es solo por `calificar` (sin INSERT/UPDATE directo), y nunca puede escribir `reportes`, `oculta`, `usuario_id` ni `creado_en`.

### `calificar(clave, entrada_silla, bano_accesible, protocolo_crisis, ruido, comentario) → jsonb`

Guarda la calificación propia: una por persona y lugar, la nueva reemplaza a la anterior. Respuestas `si | no | no_se` (o `null`), `ruido` 1–3 (o `null`), `comentario` opcional, máx. 500 caracteres. Se califican comercios, safepoints y curados; ascensores, paradas y bancas no.

```js
await supabase.rpc('calificar', {clave: 'osm:node/123', entrada_silla: 'si', bano_accesible: 'no_se',
                                 protocolo_crisis: 'no', ruido: 2, comentario: 'Rampa por el costado'})
// → {"id": 7, "clave": "osm:node/123", "entrada_silla": "si", ..., "creado_en": "...", "oculta": false}
```

Errores: `no_autenticado` (sin sesión), `clave_desconocida` (la clave no está en `lugares` o es ascensor/parada/banca); un valor fuera de rango da error de `check`.

### `reportar_calificacion(id) → void`

Reporta una calificación: el botón "reportar" de cada comentario usa el `id` que trae `resumen_calificaciones`. Reportar dos veces la misma no suma. Con 3 reportes la calificación queda `oculta`: su comentario deja de mostrarse hasta revisión manual (`update calificaciones set oculta = false` con service role). Errores: `no_autenticado`, `calificacion_desconocida`.

### `resumen_calificaciones(clave) → jsonb`

Público (`anon`). Nunca dice quién calificó.

```json
{"n": 5,
 "entrada_silla": {"si": 4, "no": 1, "no_se": 0},
 "bano_accesible": {"si": 1, "no": 2, "no_se": 2},
 "protocolo_crisis": {"si": 0, "no": 0, "no_se": 5},
 "ruido_medio": 1.8,
 "comentarios": [{"id": 7, "texto": "Rampa por el costado", "creado_en": "2026-12-06T12:00:00+00:00"}]}
```

`n` y los conteos incluyen todas las calificaciones vigentes; `comentarios` son los 20 más recientes no ocultos; su `id` es el de la calificación, no el de la persona. Para mostrar: "4 de 5 personas pudieron entrar en silla". Sin calificaciones: `n = 0`, `ruido_medio = null`, `comentarios = []`.

## Etiquetas (clasificador)

### `etiquetas_de_lugar(clave) → jsonb`

Etiquetas inferidas por un modelo (Claude, `claude-haiku-5-5`) a partir de comentarios de Rovalia, `description`/`wheelchair:description` de OSM y, de los lugares curados, su frase propia (`accesibilidad.detalle`) o, si no tienen, la página de su `fuente_url`. El modelo recibe el nombre del lugar e ignora frases sobre otros lugares; una hora silenciosa no lo hace "tranquilo". Solo las de `confianza >= 0.6`. Lista vacía si no hay.

```json
[{"etiqueta": "rampa", "valor": "si", "evidencia": "Acceso por rampa lateral", "fuente": "osm",
  "confianza": 0.9, "generado_en": "2026-12-06T04:00:12Z"}]
```

- `etiqueta ∈ entrada_con_escalon, rampa, bano_accesible, ascensor, ruidoso, tranquilo, sala_calma, personal_capacitado, hora_silenciosa`; `valor ∈ si | no`; `fuente ∈ calificacion | osm | curado`. Una por `(etiqueta, fuente)`.
- `evidencia` es una frase citada literalmente de un texto de entrada (lo que no se encuentra tal cual se descarta).
- **Rótulo obligatorio:** muéstralas **aparte** de los datos verificados, rotuladas **"según comentarios"** y con la frase de evidencia. No cambian `accesible_silla` ni los costos de ruta.

**Job.** Edge Function `clasificar` (`verify_jwt = false`, valida `x-cron-token`), jobs `clasificar` (cada 15 min, lugares con comentarios nuevos desde la última pasada) y `clasificar-completo` (04:00 UTC, todos los lugares con texto; body `{"completo": true}` con la sobrecarga `programar_job(nombre, cron, funcion, cuerpo jsonb)`). Sin el secreto `ANTHROPIC_API_KEY` (Supabase → Edge Functions → Secrets) responde `{"omitido": "sin_clave"}` y no hace nada. Funciones internas, solo `service_role`: `textos_a_clasificar(completo)`, `guardar_etiquetas(clave, fuentes, etiquetas, modelo)`, `clasificador_marcar_pasada(hasta)`. La marca de la última pasada vive en `privado.clasificador_estado` (no expuesta).

## Panel principal de Cerca: peligros, encuestas y contactos

Migración `20261206000015_panel_principal.sql`. Las funciones que escriben piden sesión (anónima sirve) y lanzan `no_autenticado` si no la hay. Desde la migración `20261206000020` son la única vía de escritura: `avisar_peligro` y `valorar_trayecto` son `security definer` y no hay INSERT directo en `peligros` ni `encuestas_trayecto`. La tabla además exige `vence_en ≤ creado_en + 31 días`.

- `avisar_peligro(lat, lon, tipo, descripcion) → jsonb`: `tipo ∈ obstaculo | vereda_rota | sin_rampa | obra | agua | poca_luz | transito | otro`, `descripcion` ≤ 200 (opcional). Vence a los 7 días (30 si es `obra`). Máximo 20 avisos por persona en 24 h (`demasiados_avisos`). Errores: `peligro_invalido`, `coordenadas_invalidas`.
- `peligros(min_lat, min_lon, max_lat, max_lon) → jsonb`: GeoJSON de los vigentes en el recuadro (hasta 300, los más nuevos primero). `properties`: `id, tipo, descripcion, creado_en, propio` (si lo avisó quien consulta). Nunca devuelve `usuario_id`. Valida el recuadro como `capas`.
- `quitar_peligro(id) → boolean`: borra un aviso propio; `false` si no es tuyo o no existe.
- `valorar_trayecto(perfil, o_lat, o_lon, d_lat, d_lon, destino_clave, largo_m, llego, valoracion, accesible, ruido, comentario) → jsonb`: `llego ∈ si | con_dificultad | no`, `valoracion` 1–5, `accesible ∈ si | en_parte | no | null`, `ruido` 1–3 o `null`, `comentario` ≤ 500. Cada persona solo ve sus encuestas (RLS). Error: `encuesta_invalida`.
- `fichas` suma `contactos` (jsonb, hasta 5 `{nombre ≤ 50, telefono: dígitos, espacios y + inicial (3–20), relacion? ≤ 40}`) y `perfil_ruta` (`silla | neuro | mayor | normal`, por defecto `normal`).

Tests: `etl/tests/test_panel.py` y `etl/tests/test_escritura_rpc.py`.
