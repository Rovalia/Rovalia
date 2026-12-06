# Grafo de Rovalia en Supabase: contrato de las RPC

Proyecto `kfysmokfvcqryupexher`. Datos de **Providencia y Las Condes** (OSM, Croma Red Movilidad, Copernicus DEM).
Todas las funciones se llaman por PostgREST con la clave `anon` (o con un usuario logueado, rol `authenticated`).
Ninguna escribe: los roles de la API solo pueden leer.

```js
const { data, error } = await supabase.rpc("ruta", { o_lat, o_lon, d_lat, d_lon, perfil })
```

**Reglas para el front**

- Los `id` de tramos y lugares **cambian en cada carga** del ETL: no los guardes entre sesiones; sirven solo dentro de una respuesta.
- Los errores "de negocio" vuelven como `200` con `{"error": "..."}`. Los de validación (`perfil_invalido`, `bbox_muy_grande`) vuelven como error de PostgREST (HTTP 400, `error.message` con ese texto).
- Ruido y aglomeración son **estimados** (`ruido_fuente = 'estimado_tipo_via'`): rotúlalos así.
- `accesible_silla = 'desconocido'` **no** significa accesible, y `'probable'` tampoco: muéstralos siempre como "sin confirmar", con su conteo (ver Cobertura).

## `ruta(o_lat, o_lon, d_lat, d_lon, perfil) → jsonb`

`perfil ∈ 'silla' | 'ciego' | 'neuro' | 'mayor' | 'normal'`. Busca el nodo más cercano en metros (≤ 150 m) a cada punto y corre `pgr_dijkstra` con el costo del perfil.

| Perfil | Costo por tramo |
|---|---|
| `silla` | `largo_m` si `'si'`; `× 1,2` si `'probable'`; `× 3` si `'desconocido'`; excluido si `'no'`. Además `× 5` si `eje_con_vereda_aparte` |
| `ciego` | `largo_m` × cruce (`'sonoro'` 1, `'semaforo_sin_sonido'` 2, `'desconocido'` 2,5, `'sin_semaforo'` 4) × 3 si `escalera_sin_pasamanos` × 5 si `eje_con_vereda_aparte` |
| `neuro` | `largo_m × (1 + 2·ruido + 2·aglomeración)` (ruido nulo cuenta 0,2) |
| `mayor` | `largo_m × (1 + 0,1·pendiente)`, × 1,3 si no hay banca a ≤ 75 m |
| `normal` | `largo_m` |

**Regla de `accesible_silla`** (spec §7.4.1; la calcula el ETL, en este orden):

| Tramo | Valor |
|---|---|
| `highway=steps` | `'no'` (`escalera`) |
| `wheelchair=no` | `'no'` (`wheelchair_no`) |
| cruce (`footway=crossing`, o eje con un nodo `highway=crossing`/`crossing=*` en un extremo) con algún rebaje `raised` | `'no'` (`sin_rebaje`) |
| `wheelchair=yes/limited` | `'si'` |
| cruce con rebaje `lowered`/`flush` en ambos extremos | `'si'` |
| vereda (`footway=sidewalk`) que no cae en lo anterior | `'probable'` |
| todo lo demás | `'desconocido'` |

**`cruce_ciego`** (`null` si el tramo no es un cruce): sale de los nodos de sus extremos y gana el más favorable. Semáforo (`highway=traffic_signals`, `crossing=traffic_signals` o `traffic_signals=*`) con `traffic_signals:sound=yes` → `'sonoro'`; semáforo sin ese `yes` → `'semaforo_sin_sonido'` (casi nadie etiqueta el `no`); `crossing=uncontrolled|unmarked|marked|zebra|no` → `'sin_semaforo'`; cualquier otro cruce → `'desconocido'`. **`escalera_sin_pasamanos`**: `highway=steps` sin `handrail=yes`.

El rebaje está en un nodo y solo afecta a los tramos que **cruzan**: una vereda que pasa por una esquina con rebaje `raised` sigue siendo transitable. `eje_con_vereda_aparte` marca los ejes de calle con `sidewalk`, `sidewalk:both`, `sidewalk:left` o `sidewalk:right` = `separate`: su vereda ya está dibujada aparte y `silla` la prefiere.

Respuesta real (Metro Tobalaba → Hospital del Salvador, `silla`, recortada a un tramo y un safepoint):

```json
{
  "perfil": "silla",
  "largo_m": 3299.7,
  "costo": 9402.8,
  "ruido_medio": 0.587,
  "tramos_probables": 0,
  "tramos_desconocidos": 93,
  "cruces": {"sonoro": 0, "semaforo_sin_sonido": 0, "sin_semaforo": 0, "desconocido": 0},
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
- `tramos_probables` y `tramos_desconocidos`: cuántos tramos de la ruta son `'probable'` y `'desconocido'`, por separado. La tarjeta muestra los dos y nunca los presenta como accesibles.
- `cruces`: cuántos cruces de cada tipo de `cruce_ciego` tiene la ruta (en todos los perfiles). Un cruce partido en varios tramos seguidos cuenta una vez. Es información para prepararse, no una instrucción: la respuesta nunca da órdenes de movimiento.
- `properties` de cada tramo incluye también `eje_con_vereda_aparte` y `cruce_ciego`.
- `safepoints`: hasta 5 lugares tranquilos (parques, bibliotecas, templos) a ≤ 75 m de algún nodo de la ruta, del más cercano al más lejano. `nombre` puede ser `null` (plazas sin nombre en OSM).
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
| excepción `perfil_invalido` | perfil fuera de los cinco |

## `ruta_metro(o_lat, o_lon, d_lat, d_lon, perfil) → jsonb`

Ruta combinada a pie → Metro → a pie (spec §7.4.2), comparada con la ruta solo a pie. Mismos perfiles que `ruta`; no cambia `ruta` ni sus costos.

1. Toma las 3 estaciones más cercanas al origen y las 3 más cercanas al destino, a ≤ 1 km (centro de la estación = centro de sus andenes).
2. Para cada par: `ruta(origen → acceso de A)` + tren + `ruta(acceso de B → destino)`. El tren solo va en el sentido del viaje: la diferencia de `offset_s` entre los andenes, directo o con **una** combinación (+ 300 s).

**Por perfil** (spec §7.4.2):

| | `silla` | demás perfiles |
|---|---|---|
| Andenes | solo los accesibles (Croma) en el sentido del viaje, también los de la combinación: si el de la estación más cercana no lo es, se usa la siguiente | cualquiera |
| Acceso donde termina la caminata | uno con `wheelchair=yes`; si hay varios, el que tiene `elevator=yes`; si no, el más cercano | el más cercano (al origen o al destino) |
| Sin acceso que sirva | centro de la estación, y la estación aparece en `sin_acceso_etiquetado` | igual |

Los accesos son lugares `tipo = 'acceso_metro'` (OSM `railway=subway_entrance`), con `atributos = {estacion, ref, wheelchair, elevator}` y una relación `acceso_de` hacia su estación.
3. El tiempo en tren se pasa a metros equivalentes con la velocidad del perfil: `silla` 0,8 m/s, `mayor` 0,9 m/s, resto 1,2 m/s. `costo` = costo de las caminatas + esos metros.

```json
{
  "perfil": "normal",
  "costo": 344.0,
  "recomendada": "metro",
  "estaciones": {"subida": "TB-TOB", "bajada": "SA"},
  "largo_a_pie_m": 200.0,
  "tiempo_metro_s": 340,
  "sin_acceso_etiquetado": [],
  "segmentos": [
    {"tipo": "a_pie", "ruta": { ...misma forma que ruta()... }},
    {"tipo": "metro", "desde": "Tobalaba", "hasta": "Salvador", "tiempo_s": 340, "lineas": ["L1"],
     "combinaciones": 0, "combinacion": null, "anden_subida": "TB_L1_V2", "anden_bajada": "SA_L1_V2",
     "acceso_subida": {"id": 1201, "ref": "B", "nombre": null, "wheelchair": "yes", "elevator": "yes", "lat": -33.418, "lon": -70.601},
     "acceso_bajada": null,
     "geojson": {"type": "LineString", "coordinates": [[-70.6026, -33.4185], [-70.6259, -33.4328]]}},
    {"tipo": "a_pie", "ruta": { ...misma forma que ruta()... }}
  ],
  "solo_a_pie": { ...ruta(origen → destino), o su {"error": ...}... }
}
```

- `segmentos` va en orden; el de `tipo = 'metro'` se dibuja punteado (es una recta entre andenes, no el trazado del túnel).
- `recomendada`: `'metro'` si la combinación cuesta menos que caminar (o si a pie no hay ruta), si no `'a_pie'`. La combinación se devuelve igual, para mostrar la comparación.
- `combinacion`: estación donde se cambia de línea, si la hay.
- `acceso_subida` / `acceso_bajada`: el acceso usado, o `null` si se usó el centro de la estación (entonces la estación está en `sin_acceso_etiquetado` y la tarjeta debe decirlo). `anden_subida` / `anden_bajada`: los andenes usados.
- Andenes: tabla `metro_andenes` (estación, línea, sentido, orden, `offset_s`, accesible, `stop_id`), cargada por el ETL desde `etl/data/metro_andenes.json` (Croma Red Movilidad, líneas 1, 3, 4, 5 y 6 dentro del área). Tobalaba → Salvador por L1: 340 s.

Errores (`200` con `{"error": ...}`):

| Respuesta | Cuándo |
|---|---|
| `{"error":"sin_estaciones"}` | no hay estaciones a ≤ 1 km del origen o del destino |
| `{"error":"sin_ruta_metro"}` | hay estaciones, pero ningún par tiene tren en el sentido del viaje y caminatas posibles |
| excepción `perfil_invalido` | igual que en `ruta` |

## `capas(min_lat, min_lon, max_lat, max_lon) → jsonb`

FeatureCollection de puntos de `lugares` en el recuadro. `properties`: `id, tipo, nombre, es_safepoint, wheelchair_boarding, google_place_id`, y para los accesos de Metro `estacion, ref, wheelchair, elevator` (`null` en los demás tipos).

- `tipo ∈ parada | acceso_metro | banca | bano | parque | biblioteca | templo`.
- Paradas: las de Metro vienen de Croma (`wheelchair_boarding` real); las de bus, de OSM (`highway=bus_stop`; casi todas `unknown`).
- `google_place_id` hoy siempre es `null`.

Ejemplo real: `capas(-33.43, -70.62, -33.41, -70.60)` → 439 features en 0,6 s.

Error: excepción `bbox_muy_grande` si el recuadro mide más de 0,1° en alto o ancho, más o menos zoom 12. El front debe pedir "acerca el mapa".

## `puntos_falla(min_lat, min_lon, max_lat, max_lon) → jsonb`

Para la vista de quien planifica. FeatureCollection con tres capas, distinguidas por `properties.capa`:

- `capa = 'tramo'` (LineString): tramos con `accesible_silla ∈ ('no','desconocido')` (los `'probable'` no aparecen). `properties`: `id, accesible_silla, motivo_no_accesible` (`escalera | sin_rebaje | wheelchair_no | null`).
- `capa = 'nodo'` (Point): cruces con `kerb = 'raised'`. `properties`: `id, motivo = 'sin_rebaje'`.
- `capa = 'anden'` (Point): andenes de Metro **no accesibles** según Croma (`metro_andenes.accesible = false`), p. ej. Salvador hacia Los Domínicos. `properties`: `stop_id, estacion, nombre, linea, sentido`. Un andén accesible, o sin dato, no aparece.

Ejemplo real: el mismo recuadro → 2420 features en 0,54 s. Mismo error `bbox_muy_grande`.

## `desvio(min_lat, min_lon, max_lat, max_lon) → jsonb`

Índice de desvío para la vista de quien planifica (spec §7.5). FeatureCollection de celdas de ~300 m (Polygon) de la tabla `desvio_celdas`. `properties`:

- `pct_desconocido`: % de los tramos recorridos (en la ruta `normal` de los pares de la celda) que son `'desconocido'`. **Es la capa por defecto**: si se mostrara solo la razón de largos, Las Condes, casi sin datos, se vería accesible.
- `razon_mediana`: mediana de largo `silla` / largo `normal` (`null` si ningún par tuvo ruta `silla`).
- `pct_sin_ruta`: % de pares sin ruta `silla`.
- `n_pares`: pares con ruta `normal` (hasta 10), `id`, `comuna` (`null` si no se pudo rotular).

Mismo error `bbox_muy_grande` que `capas`. La tabla la llena `etl/rovalia_etl/desvio.py` después de la carga (`python -m rovalia_etl.desvio [--semilla N]`, sin recargar el grafo): por celda, 10 pares al azar con origen en un nodo de la celda y destino a 300–1.500 m, `ruta(silla)` y `ruta(normal)` para cada uno. La semilla es fija: dos corridas sobre la misma carga dan las mismas celdas. Al terminar informa cuántas celdas, pares y rutas calculó y cuánto tardó.

## `safepoint_cercano(lat, lon) → jsonb`

Para el SOS (spec §8.1). De los 10 safepoints más cercanos en línea recta (≤ 2 km), elige el de **menor costo `neuro`**, es decir, la ruta más tranquila y no necesariamente la más corta.

```json
{"safepoint": {"id": 1128, "nombre": "Bibliometro", "tipo": "biblioteca", "lat": -33.4181528, "lon": -70.6017944},
 "ruta": { ...misma forma que ruta(..., 'neuro')... }}
```

Respuesta real desde Metro Tobalaba, en 0,45 s. Error: `{"error":"sin_safepoint"}` si no hay ninguno a ≤ 2 km con ruta.

## Recintos interiores: `ruta_recinto` y `plano_recinto`

Para la demo en el salón (`recinto = 'auditorio-demo'`). Es un grafo de pasillos **aparte** del de calles, con coordenadas locales en metros: `x` va del escenario al fondo, `y` hacia abajo en el plano y el origen es la esquina de arriba del escenario. Nada de lat/lon: se dibuja como plano SVG, no sobre MapLibre.

```js
const { data } = await supabase.rpc("ruta_recinto", { recinto: "auditorio-demo", origen: "R1", destino: "A47", perfil: "neuro" })
const { data: plano } = await supabase.rpc("plano_recinto", { recinto: "auditorio-demo" })
```

- `origen` y `destino`: código de **baliza** (`R1`…`R13`, el QR pegado en ese cruce de pasillos) o de **puesto** (`A1`…`A63`, se llega por su `nodo_acceso`). No distingue mayúsculas.
- Costo de un tramo: `largo_m × Π (1 + severidad·k)` sobre las zonas activas a ≤ `recintos.margen_zona_m` de su punto medio (las zonas se dibujan sobre los puestos; el margen alcanza el pasillo de al lado). Un `accidente` con severidad 1 excluye el tramo en todos los perfiles.

| `tipo` de zona | normal | neuro | silla | mayor | ciego |
|---|---|---|---|---|---|
| `congestion` | 0,3 | 4 | 2 | 1,5 | 2 |
| `ruido` (local sin protocolo) | 0 | 3 | 0 | 0,5 | 0,5 |
| `zona_silenciosa`, `lugar_con_protocolo` | sin costo: son refugios y se anuncian | | | | |

```json
{"perfil": "neuro", "largo_m": 40.8, "costo": 40.8,
 "puntos": [{"x": 2.2, "y": 6.9, "baliza": "R1"}, {"x": 8.8, "y": 6.9, "baliza": "R2"}],
 "balizas": ["R1", "R2", "R4", "R11", "R7", "R8", "R6"],
 "avisos": [{"codigo": "peluqueria", "tipo": "lugar_con_protocolo", "refugio": true, "a_m": 19.7,
             "nombre": "Peluquería con protocolo de neurodivergencia (A4, A5, A12, A13)", "mensaje": "..."}],
 "evitadas": [{"codigo": "accidente-a10", "tipo": "accidente", "nombre": "Accidente (A10, A11, A28, A29)"}]}
```

- `puntos` (recortado aquí) y `balizas` van en el orden del recorrido. `balizas` es la secuencia de QR que la persona va a ver.
- `avisos`: zonas activas que la ruta toca (o refugios a ≤ margen + 1 m), una vez cada una, ordenadas por `a_m` = metros desde el origen. `mensaje` es el texto para leer en voz alta.
- `evitadas`: zonas negativas activas que la ruta no toca.
- Errores (`200`): `{"error":"recinto_desconocido"}`, `{"error":"punto_desconocido","codigo":"Z99"}`, `{"error":"sin_ruta"}`. Excepción `perfil_invalido`.
- `plano_recinto` devuelve `recinto`, `nodos`, `tramos`, `puestos` y `zonas` (polígonos en GeoJSON, coordenadas en metros) para dibujar el plano.

**Demo en vivo.** Las zonas `dinamica` (congestiones y accidente) se prenden y apagan con `activa`, solo con la clave de servicio o desde el panel (los roles de la API solo leen). `recinto_zonas` está en la publicación `supabase_realtime`: la app se suscribe y vuelve a pedir la ruta.

```sql
update recinto_zonas set activa = not activa, actualizado_en = now()
where recinto_id = 'auditorio-demo' and codigo = 'accidente-a10';
```

Con las medidas por defecto, de R1 (escenario) a R6 (fondo): sin el accidente, `normal` va derecho por el pasillo central (28,2 m) y `neuro` sube para esquivar la congestión de A31 (32,4 m). Con el accidente, `normal` rodea por abajo cruzando esa congestión (32,4 m) y `neuro` rodea por arriba pasando por la peluquería (40,8 m).

**Seed.** `cd etl && .venv/Scripts/python -m rovalia_etl.salon [--puesto-ancho 1.8 --puesto-fondo 0.9 --pasillo-v 1.2 --pasillo-h 1.2 --escenario 1.6]` escribe `supabase/seeds/salon_auditorio.sql`, que borra y vuelve a crear el recinto. Las medidas por defecto son una estimación: hay que medir el salón y volver a generarlo.

## Cobertura de la carga actual

| | |
|---|---|
| Nodos / tramos | 23.377 / 30.456 |
| Tramos `accesible_silla` | desconocido 74,8 % · probable 23,1 % · no 2,0 % · sí 0,1 % (antes de la regla de §7.4.1: desconocido 96,5 %) |
| Por comuna | Providencia: desconocido 67,4 % · probable 27,9 % · no 4,5 % · sí 0,2 %. Las Condes: desconocido 79,2 % · probable 20,2 % · no 0,5 % |
| Motivos de `'no'` | sin_rebaje 333 (ahora solo en cruces) · escalera 238 · wheelchair_no 35 |
| Lugares | paradas 728 · bancas 681 · parques 362 · templos 86 · accesos de Metro 66 · baños 57 · bibliotecas 19 |
| Metro | 76 andenes (L1, L3–L6 en el área); no accesible: Salvador hacia Los Domínicos. Accesos con ascensor: Tobalaba B, Salvador C |
| Paradas accesibles | 34 de 728 (4,7 %): las 33 estaciones de Metro y una parada de bus |
| Pendiente | 42,6 % de los tramos con dato (DEM en tramos ≥ 30 m, si no `incline`); p95 11,8 % |

**Para el pitch:** el 96,5 % de los tramos de Providencia y Las Condes no tiene etiquetas de accesibilidad en OpenStreetMap. Contando las veredas dibujadas como `probable`, sigue sin información el 67,4 % en Providencia y el 79,2 % en Las Condes.

## Migraciones y carga

- Las migraciones están en `migrations/` y se aplican con `apply_migration` (MCP). La versión remota es la hora en que se aplicó, no el prefijo del archivo.
- `esquema_grants` se aplicó aparte; su SQL está al final de `20261205000001_esquema.sql`.
- Recargar los datos: `cd etl && .venv/Scripts/python -m rovalia_etl.main`, o con `--sin-red` para usar solo `etl/cache/`. La escritura va en una sola transacción: si falla, queda la carga anterior.
- Base local para los tests (sin tocar el proyecto compartido): `supabase/local/aplicar.sh` recrea la base `rovalia` en un Postgres con PostGIS y pgRouting y aplica `bootstrap.sql` (roles `anon`/`authenticated` y esquema `extensions`, como en Supabase) y todas las migraciones. Variables: `PSQL`, `PGHOST`, `PGPORT`, `PGUSER`. Luego `DATABASE_URL=postgresql://postgres@localhost:<puerto>/rovalia` en el entorno (tiene prioridad sobre `etl/.env`).
- Tests: `cd etl && .venv/Scripts/python -m pytest`. Corren contra la base de `DATABASE_URL`: los grafos sintéticos están lejos del área (alrededor de -34.50, -70.00) dentro de transacciones que se revierten, y la carga se prueba en el esquema `rovalia_test`.
