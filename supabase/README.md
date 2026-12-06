# Grafo de Rovalia en Supabase: contrato de las RPC

Proyecto `kfysmokfvcqryupexher`. Datos de **Providencia y Las Condes** (OSM, Croma Red Movilidad, Copernicus DEM).
Todas las funciones se llaman por PostgREST con la clave `anon` (o con un usuario logueado, rol `authenticated`).
Ninguna escribe: los roles de la API solo pueden leer.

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
| excepción `perfil_invalido` | perfil fuera de los cuatro |

## `capas(min_lat, min_lon, max_lat, max_lon) → jsonb`

FeatureCollection de puntos de `lugares` en el recuadro. `properties`: `id, clave, tipo, nombre, es_safepoint, wheelchair_boarding, google_place_id`.

- `clave`: identificador **estable entre cargas** (no cambia si el lugar cambia de nombre o de tipo en OSM). Es lo que guardan calificaciones y etiquetas. Formato: `osm:<node|way|relation>/<id>` para lugares de OSM; `metro:<stop_id>` para estaciones de Metro (código de Croma tal cual, p. ej. `metro:TB-TOB`).

- `tipo ∈ parada | banca | bano | parque | biblioteca | templo`.
- Paradas: las de Metro vienen de Croma (`wheelchair_boarding` real); las de bus, de OSM (`highway=bus_stop`; casi todas `unknown`).
- `google_place_id` hoy siempre es `null`.

Ejemplo real: `capas(-33.43, -70.62, -33.41, -70.60)` → 439 features en 0,6 s.

Error: excepción `bbox_muy_grande` si el recuadro mide más de 0,1° en alto o ancho, más o menos zoom 12. El front debe pedir "acerca el mapa".

## `puntos_falla(min_lat, min_lon, max_lat, max_lon) → jsonb`

Para la vista de quien planifica. FeatureCollection con dos capas, distinguidas por `properties.capa`:

- `capa = 'tramo'` (LineString): tramos con `accesible_silla ∈ ('no','desconocido')`. `properties`: `id, accesible_silla, motivo_no_accesible` (`escalera | sin_rebaje | wheelchair_no | null`).
- `capa = 'nodo'` (Point): cruces con `kerb = 'raised'`. `properties`: `id, motivo = 'sin_rebaje'`.

Ejemplo real: el mismo recuadro → 2420 features en 0,54 s. Mismo error `bbox_muy_grande`.

## `safepoint_cercano(lat, lon) → jsonb`

Para el SOS (spec §8.1). De los 10 safepoints más cercanos en línea recta (≤ 2 km), elige el de **menor costo `neuro`**, es decir, la ruta más tranquila y no necesariamente la más corta.

```json
{"safepoint": {"id": 1128, "nombre": "Bibliometro", "tipo": "biblioteca", "lat": -33.4181528, "lon": -70.6017944},
 "ruta": { ...misma forma que ruta(..., 'neuro')... }}
```

Respuesta real desde Metro Tobalaba, en 0,45 s. Error: `{"error":"sin_safepoint"}` si no hay ninguno a ≤ 2 km con ruta.

## Cobertura de la carga actual

| | |
|---|---|
| Nodos / tramos | 23.366 / 30.445 |
| Tramos `accesible_silla` | desconocido 96,5 % · no 2,8 % · sí 0,6 % |
| Motivos de `'no'` | sin_rebaje 586 · escalera 238 · wheelchair_no 35 |
| Lugares | paradas 728 · bancas 681 · parques 362 · templos 86 · baños 57 · bibliotecas 19 |
| Paradas accesibles | 34 de 728 (4,7 %): las 33 estaciones de Metro y una parada de bus |
| Pendiente | 42,6 % de los tramos con dato (DEM en tramos ≥ 30 m, si no `incline`); p95 11,8 % |

**Para el pitch:** el 96,5 % de las veredas y cruces de Providencia y Las Condes no tiene información de accesibilidad en OpenStreetMap.

## Migraciones y carga

- Las migraciones están en `migrations/` y se aplican con `apply_migration` (MCP). La versión remota es la hora en que se aplicó, no el prefijo del archivo.
- Jobs periódicos (`clave_y_jobs`): `pg_cron` + `pg_net` llaman a Edge Functions con el header `x-cron-token` (secreto de Vault `cron_token`, generado en SQL; nadie lo ve). Para programar uno, en una migración: `select programar_job('<nombre>', '<cron>', '<funcion>')`. La Edge Function valida el header con `cron_token_valido(token)` usando la service role. Ninguna de las dos es llamable con `anon`/`authenticated`.
- `esquema_grants` se aplicó aparte; su SQL está al final de `20261205000001_esquema.sql`.
- Recargar los datos: `cd etl && .venv/Scripts/python -m rovalia_etl.main`, o con `--sin-red` para usar solo `etl/cache/`. La escritura va en una sola transacción: si falla, queda la carga anterior.
- Tests: `cd etl && .venv/Scripts/python -m pytest`. Corren contra la base real: los grafos sintéticos están lejos del área (alrededor de -34.50, -70.00) dentro de transacciones que se revierten, y la carga se prueba en el esquema `rovalia_test`.

## Etiquetas (clasificador)

## `etiquetas_de_lugar(clave) → jsonb`

Etiquetas inferidas por un modelo (Claude, `claude-haiku-5-5`) a partir de comentarios de Rovalia, `description`/`wheelchair:description` de OSM y la página de los lugares curados. Solo las de `confianza >= 0.6`. Lista vacía si no hay.

```json
[{"etiqueta": "rampa", "valor": "si", "evidencia": "Acceso por rampa lateral", "fuente": "osm",
  "confianza": 0.9, "generado_en": "2026-12-06T04:00:12Z"}]
```

- `etiqueta ∈ entrada_con_escalon, rampa, bano_accesible, ascensor, ruidoso, tranquilo, sala_calma, personal_capacitado, hora_silenciosa`; `valor ∈ si | no`; `fuente ∈ calificacion | osm | curado`. Una por `(etiqueta, fuente)`.
- `evidencia` es una frase citada literalmente de un texto de entrada (lo que no se encuentra tal cual se descarta).
- **Rótulo obligatorio:** muéstralas **aparte** de los datos verificados, rotuladas **"según comentarios"** y con la frase de evidencia. No cambian `accesible_silla` ni los costos de ruta.

**Job.** Edge Function `clasificar` (`verify_jwt = false`, valida `x-cron-token`), jobs `clasificar` (cada 15 min, lugares con comentarios nuevos desde la última pasada) y `clasificar-completo` (04:00 UTC, todos los lugares con texto; body `{"completo": true}` con la sobrecarga `programar_job(nombre, cron, funcion, cuerpo jsonb)`). Sin el secreto `ANTHROPIC_API_KEY` (Supabase → Edge Functions → Secrets) responde `{"omitido": "sin_clave"}` y no hace nada. Funciones internas, solo `service_role`: `textos_a_clasificar(completo)`, `guardar_etiquetas(clave, fuentes, etiquetas, modelo)`, `clasificador_marcar_pasada(hasta)`. La marca de la última pasada vive en `privado.clasificador_estado` (no expuesta).
