# Rovalia MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un mapa web que calcula rutas a pie por perfil (silla, neuro, mayor, normal) en Providencia + Las Condes sobre un grafo propio en Supabase, y una vista para quien planifica que muestra dónde falla la calle.

**Architecture:** Un script Python (`etl/`) descarga OSM con OSMnx, calcula atributos por tramo (accesibilidad, ruido estimado, aglomeración, pendiente, banca cerca), suma las paradas de Red Movilidad (instantánea tomada con Croma) y lo carga en Supabase. En Supabase, PostGIS + pgRouting guardan el grafo y exponen funciones RPC (`ruta`, `capas`, `puntos_falla`). Un proyecto de Cloudflare Pages sirve el front (Vite + MapLibre) y sus Pages Functions hacen de Worker: llaman a las RPC y a Google Places guardando las claves en secreto.

**Tech Stack:** Python 3.13, OSMnx 2.x, GeoPandas, rasterio, psycopg 3, pytest · Supabase (Postgres 17, PostGIS, pgRouting) · TypeScript, Vite, MapLibre GL JS, Vitest, Wrangler (Cloudflare Pages + Functions) · Teselas OpenFreeMap (`https://tiles.openfreemap.org/styles/positron`).

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-design.md` (este plan cubre §7, mapa y rutas; la red de ayuda, §8, tiene su propio plan)

## Global Constraints

- Supabase project ref: `kfysmokfvcqryupexher` (org "Rovalia", `us-east-2`). No hay Docker en la máquina: no se usa Supabase local; las migraciones se aplican al proyecto remoto y los tests SQL corren dentro de una transacción que se revierte.
- Área: comunas **Providencia** y **Las Condes**. Recuadro de validación: lat `-33.48 … -33.35`, lon `-70.64 … -70.47`.
- **Un tramo sin información nunca se presenta como accesible**: `accesible_silla ∈ {'si','no','desconocido'}`, y la UI muestra "sin información" para `'desconocido'`.
- **De Google solo se guarda `place_id`.** Los atributos de Places se piden en el momento y no se persisten.
- Toda medida estimada lleva su fuente: `ruido_fuente ∈ {'mma_2011','estimado_tipo_via'}`; en la UI, el ruido y la aglomeración se etiquetan como "estimado".
- Perfiles válidos: `'silla' | 'neuro' | 'mayor' | 'normal'`. Cualquier otro valor se rechaza con error.
- Costos por perfil (spec §7.4):
  - `silla`: `largo_m` si `'si'`; `largo_m*3` si `'desconocido'`; excluido si `'no'`.
  - `neuro`: `largo_m*(1+2*ruido+2*aglomeracion)`.
  - `mayor`: `largo_m*(1+0.1*greatest(coalesce(pendiente_pct,0),0))`, multiplicado por `1.3` si `banca_cerca = false`.
  - `normal`: `largo_m`.
- Viaje de la demo: origen Metro Tobalaba (`-33.41812, -70.60165`), destino Hospital del Salvador (`-33.43402, -70.62487`). Coordenadas aproximadas: verificarlas en el mapa en Task 5 Step 5.
- Secretos nunca en el repo: `DATABASE_URL` (en `etl/.env`) y `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GOOGLE_PLACES_KEY` (en `web/.dev.vars` y como secretos de Pages). Los dos archivos van en `.gitignore`.
- Commits con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Origen o destino fuera del área o lejos de toda calle** (p. ej. un clic en el cerro): `ruta` debe devolver `{"error":"fuera_de_area"}` y no una ruta absurda ni un 500. Test en Task 4 y en Task 6.
2. **No existe ruta accesible para `silla`** (todos los caminos tienen un tramo `'no'`): `ruta` devuelve `{"error":"sin_ruta"}` y la UI lo dice claramente, sin caer silenciosamente a la ruta `normal`. Test en Task 4; manejo en la UI en Task 7.
3. **Tramos con datos nulos** (`pendiente_pct` null, `ruido` null): el costo nunca debe dar null ni NaN (pgRouting descartaría el tramo sin avisar). Test en Task 4.
4. **Origen y destino en el mismo nodo**: devuelve una ruta de largo 0 sin errores. Test en Task 4.
5. **Google Places falla o la clave no está configurada**: el detalle del lugar dice "información no disponible" y la ruta sigue funcionando. Test en Task 6.

---

## File Structure

```
.gitignore
etl/
  requirements.txt
  .env.example                 # DATABASE_URL=
  rovalia_etl/
    __init__.py
    atributos.py               # reglas puras: accesibilidad, ruido por tipo de vía
    red.py                     # OSMnx → GeoDataFrames de nodos y tramos con atributos
    lugares.py                 # OSM → lugares (bancas, baños, safepoints) + paradas Croma
    carga.py                   # escribe en Supabase (COPY)
    main.py                    # `python -m rovalia_etl.main` corre todo
  data/
    paradas_red_movilidad.json # instantánea de Croma (Task 3)
  tests/
    test_atributos.py
    test_red.py
    test_lugares.py
    test_sql_ruta.py           # tests de las funciones SQL contra Supabase (rollback)
    conftest.py
supabase/
  migrations/
    20261205000001_esquema.sql
    20261205000002_ruta.sql
    20261205000003_capas.sql
web/
  package.json, tsconfig.json, vite.config.ts, wrangler.toml, .dev.vars.example
  index.html
  src/
    main.ts                    # arma el mapa y los controles
    api.ts                     # cliente de /api/*
    explicar.ts                # texto "por qué" comparando ruta vs normal
    capas.ts                   # capas MapLibre (ruta, normal, lugares, fallas)
  functions/api/
    ruta.ts                    # POST /api/ruta
    capas.ts                   # GET /api/capas?bbox=
    fallas.ts                  # GET /api/fallas?bbox=
    lugar/[placeId].ts         # GET /api/lugar/:placeId
    _validar.ts                # validación compartida (perfil, coordenadas, bbox)
  test/
    explicar.test.ts
    validar.test.ts
    lugar.test.ts
```

Decisión del plan (respecto a la spec §7.6/§7.7): el "Worker" se implementa como **Pages Functions** dentro de `web/functions/`, así front y back se despliegan juntos en un solo proyecto de Cloudflare. Es un Worker igual; la carpeta `worker/` de la spec no se crea. El agente con Claude (spec §7.6, extra) y el mapa de ruido MMA 2011 quedan fuera de este plan: el ruido se estima por tipo de vía.

---

> **Tasks 1–5 reemplazadas** por `docs/superpowers/plans/2026-12-05-rovalia-grafo.md` (grafo: ingesta, escritura y consultas). Se conservan abajo como referencia; las Tasks 6–8 consumen las RPC con los mismos nombres y formatos.

### Task 1: Esquema en Supabase

**Files:**
- Create: `supabase/migrations/20261205000001_esquema.sql`, `.gitignore`, `etl/requirements.txt`, `etl/.env.example`, `etl/tests/conftest.py`, `etl/tests/test_sql_ruta.py`

**Interfaces:**
- Produces: tablas `public.nodos(id bigint pk, geom geometry(Point,4326))`, `public.tramos(id bigint pk, source bigint, target bigint, geom geometry(LineString,4326), largo_m float8 not null, pendiente_pct float8, ruido float8, ruido_fuente text, aglomeracion float8, accesible_silla text not null check in ('si','no','desconocido'), motivo_no_accesible text, banca_cerca bool not null default false, osm_id bigint)`, `public.lugares(id bigserial pk, tipo text not null, nombre text, geom geometry(Point,4326) not null, es_safepoint bool not null default false, atributos jsonb not null default '{}', fuente text not null, google_place_id text)`, `public.relaciones(origen_id bigint, destino_id bigint, tipo text, atributos jsonb default '{}')`. Índices GiST en todas las `geom`; índices en `tramos(source)`, `tramos(target)`. RLS activado con política `select` para `anon` en las 4 tablas.
- Produces: fixture pytest `db` (conexión psycopg en transacción que se revierte al final de cada test).

- [ ] **Step 1:** Crear `.gitignore` con `etl/.env`, `web/.dev.vars`, `__pycache__/`, `.venv/`, `node_modules/`, `dist/`, `.wrangler/`, `etl/cache/`. Crear `etl/requirements.txt` con `osmnx>=2.0`, `geopandas`, `rasterio`, `psycopg[binary]>=3.2`, `python-dotenv`, `pytest`, `shapely>=2`. Crear `etl/.env.example` con `DATABASE_URL=`.
- [ ] **Step 2:** Pedir al usuario la cadena de conexión del pooler de sesión (Supabase → Connect → Session pooler) y guardarla en `etl/.env`. Crear venv e instalar: `cd etl && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt`.
- [ ] **Step 3: Test que falla** — en `etl/tests/test_sql_ruta.py`:

```python
def test_extensiones_y_tablas(db):
    ext = {r[0] for r in db.execute("select extname from pg_extension").fetchall()}
    assert {"postgis", "pgrouting"} <= ext
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select to_regclass(%s)", (f"public.{t}",)).fetchone()[0] is not None

def test_accesible_silla_rechaza_valor_invalido(db):
    import psycopg, pytest
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("insert into tramos(id,source,target,largo_m,accesible_silla) values (-1,-1,-2,10,'quizas')")
```

  `conftest.py`: fixture `db` que lee `DATABASE_URL` con `dotenv`, abre `psycopg.connect(..., autocommit=False)`, hace `yield conn` y `conn.rollback()` al final.
- [ ] **Step 4:** Correr `cd etl && .venv/Scripts/python -m pytest tests/test_sql_ruta.py -v` → FAIL (falta `postgis`/tablas).
- [ ] **Step 5:** Escribir la migración (`create extension if not exists postgis; create extension if not exists pgrouting;` + tablas, índices, RLS y políticas de la sección Interfaces) y aplicarla al proyecto `kfysmokfvcqryupexher` con la herramienta MCP `apply_migration` de Supabase (nombre `esquema`).
- [ ] **Step 6:** Correr los tests → PASS.
- [ ] **Step 7: Commit** — `git add .gitignore etl supabase && git commit -m "feat: esquema Supabase con PostGIS y pgRouting"`.

### Task 2: Atributos de tramos desde OSM

**Files:**
- Create: `etl/rovalia_etl/__init__.py`, `etl/rovalia_etl/atributos.py`, `etl/rovalia_etl/red.py`, `etl/tests/test_atributos.py`, `etl/tests/test_red.py`

**Interfaces:**
- Produces: `accesibilidad_silla(tags_tramo: dict, kerb_extremos: list[str|None]) -> tuple[str, str|None]` (devuelve `(accesible_silla, motivo)`).
- Produces: `ruido_por_via(highway: str|None) -> float`.
- Produces: `descargar_red(comunas: list[str]) -> tuple[GeoDataFrame, GeoDataFrame]` (nodos con `id, geom, kerb`; tramos con `id, source, target, geom, largo_m, osm_id, highway, footway, wheelchair, incline` + atributos calculados).
- Produces: `calcular_atributos(nodos, tramos, pois: GeoDataFrame, dem_path: str|None) -> GeoDataFrame` que agrega `accesible_silla, motivo_no_accesible, ruido, ruido_fuente, aglomeracion, pendiente_pct`.

Reglas (esto es lo que el implementador no puede adivinar):

| Caso | `accesible_silla`, motivo |
|---|---|
| `highway=steps` | `'no'`, `'escalera'` |
| `wheelchair=no` | `'no'`, `'wheelchair_no'` |
| algún extremo con `kerb=raised` | `'no'`, `'sin_rebaje'` |
| `wheelchair=yes` o `limited`, o ambos extremos con `kerb ∈ {lowered, flush}` | `'si'`, `None` |
| todo lo demás | `'desconocido'`, `None` |

Ruido por tipo de vía: `motorway/trunk → 1.0`, `primary → 0.85`, `secondary → 0.65`, `tertiary → 0.45`, `residential/unclassified/service → 0.25`, `living_street/pedestrian → 0.15`, `footway/path/steps/cycleway/None → 0.2`. Para un tramo `footway=sidewalk` o `footway=crossing`, el ruido es el de la **vía vehicular más cercana a ≤ 20 m** (`geopandas.sjoin_nearest(max_distance=20)` en EPSG:32719); si no hay ninguna, `0.2`. `ruido_fuente='estimado_tipo_via'` siempre.

Aglomeración: `min(1, n_pois_50m / 15) * 0.7 + (0.3 si hay una estación de metro a ≤ 150 m)`, donde los POIs son los nodos OSM con `shop` o `amenity ∈ {restaurant, cafe, fast_food, bank, pharmacy, bar}`.

Pendiente: si existe `dem_path`, `ox.elevation.add_node_elevations_raster` + `ox.elevation.add_edge_grades(add_absolute=True)` → `pendiente_pct = grade_abs*100`. Si no hay DEM, se parsea `incline` (`"8%"` → `8.0`, `"up"/"down"` → `None`). DEM: Copernicus GLO-30 `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S34_00_W071_00_DEM/Copernicus_DSM_COG_10_S34_00_W071_00_DEM.tif`, descargado a `etl/cache/`.

- [ ] **Step 1: Tests que fallan** — `test_atributos.py`:

```python
from rovalia_etl.atributos import accesibilidad_silla, ruido_por_via

def test_escalera_no_accesible():
    assert accesibilidad_silla({"highway": "steps"}, [None, None]) == ("no", "escalera")

def test_kerb_raised_no_accesible():
    assert accesibilidad_silla({"highway": "footway"}, ["raised", "lowered"]) == ("no", "sin_rebaje")

def test_rebajes_en_ambos_extremos_es_accesible():
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", "flush"]) == ("si", None)

def test_sin_datos_es_desconocido_nunca_si():
    assert accesibilidad_silla({"highway": "footway"}, [None, None]) == ("desconocido", None)
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", None]) == ("desconocido", None)

def test_ruido_por_via():
    assert ruido_por_via("primary") == 0.85
    assert ruido_por_via("residential") == 0.25
    assert ruido_por_via(None) == 0.2
```

  `test_red.py` (usa un grafo sintético de 3 tramos con GeoDataFrames armados a mano, sin red): una vereda paralela a 10 m de una `primary` recibe `ruido == 0.85`; una vereda a 40 m de cualquier vía recibe `0.2`; un tramo con `incline="8%"` y sin DEM recibe `pendiente_pct == 8.0`; ningún valor de `ruido`, `aglomeracion` o `accesible_silla` queda nulo.
- [ ] **Step 2:** `.venv/Scripts/python -m pytest tests/test_atributos.py tests/test_red.py -v` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar `atributos.py` con las reglas de la tabla.
- [ ] **Step 4:** Implementar `red.py`: `descargar_red` con `ox.settings.useful_tags_way += ["footway","wheelchair","incline","surface","sidewalk"]`, `ox.settings.useful_tags_node += ["kerb","crossing","traffic_signals:sound","tactile_paving"]`, `ox.graph_from_place([f"{c}, Santiago, Chile" for c in comunas], network_type="walk", simplify=True)` y `ox.graph_to_gdfs`. Los ids de tramo son secuenciales desde 1; `source`/`target` son los `osmid` de los nodos. `calcular_atributos` con las reglas de arriba.
- [ ] **Step 5:** Tests → PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat(etl): atributos de accesibilidad, ruido, aglomeración y pendiente"`.

### Task 3: Lugares, safepoints y paradas

**Files:**
- Create: `etl/rovalia_etl/lugares.py`, `etl/data/paradas_red_movilidad.json`, `etl/tests/test_lugares.py`
- Modify: `etl/rovalia_etl/red.py` (columna `banca_cerca`)

**Interfaces:**
- Consumes: `tramos` de Task 2.
- Produces: `lugares_osm(comunas: list[str]) -> GeoDataFrame` con columnas `tipo, nombre, geom, es_safepoint, atributos, fuente='osm'`.
- Produces: `paradas_croma(path: str) -> GeoDataFrame` con `tipo='parada'`, `nombre`, `geom`, `es_safepoint=False`, `atributos={"stop_id","wheelchair_boarding","lineas":[...]}`, `fuente='croma_red_movilidad'`.
- Produces: `marcar_banca_cerca(tramos, lugares, radio_m=75) -> GeoDataFrame` (agrega `banca_cerca: bool`).

Tipos OSM → `tipo`, `es_safepoint`: `amenity=bench → 'banca', False`; `amenity=toilets → 'bano', False`; `leisure=park|garden → 'parque', True`; `amenity=library → 'biblioteca', True`; `amenity=place_of_worship → 'templo', True`. Los parques se guardan como su centroide.

- [ ] **Step 1: Instantánea de Croma** (la hace el agente con la herramienta MCP, no el código): recorrer una grilla de centros sobre el recuadro del área cada 0,03° con `red_movilidad_stops_search(latitude, longitude, radius_m=2500, per_page=100, page=1..total_pages)`, deduplicar por `stop_id` y guardar la lista en `etl/data/paradas_red_movilidad.json` con los campos `stop_id, name, kind, latitude, longitude, wheelchair_boarding, route_codes, systems`. Verificar que incluya `"Tobalaba"` y que haya > 300 paradas.
- [ ] **Step 2: Tests que fallan** — `test_lugares.py`: `paradas_croma("data/paradas_red_movilidad.json")` devuelve una fila con `nombre` que contiene `"Tobalaba"` y `atributos["wheelchair_boarding"]` en `{"accessible","not_accessible","unknown"}`; con un GeoDataFrame sintético, un tramo a 50 m de una banca tiene `banca_cerca=True` y uno a 120 m tiene `False`; un lugar `amenity=library` sale con `tipo='biblioteca'` y `es_safepoint=True`.
- [ ] **Step 3:** Correr → FAIL.
- [ ] **Step 4:** Implementar `lugares.py` (`ox.features_from_place` con los tags de la tabla) y `marcar_banca_cerca` (buffer en EPSG:32719).
- [ ] **Step 5:** Correr → PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat(etl): lugares, safepoints y paradas de Red Movilidad"`.

### Task 4: Función de rutas por perfil

**Files:**
- Create: `supabase/migrations/20261205000002_ruta.sql`
- Modify: `etl/tests/test_sql_ruta.py`

**Interfaces:**
- Consumes: tablas de Task 1.
- Produces: `public.costo_tramo(t public.tramos, perfil text) returns float8` (devuelve `-1` para excluir; nunca null).
- Produces: `public.ruta(o_lat float8, o_lon float8, d_lat float8, d_lon float8, perfil text) returns jsonb`. Éxito: `{"perfil", "geojson": <FeatureCollection de LineStrings con propiedades accesible_silla, ruido, aglomeracion, pendiente_pct>, "largo_m", "ruido_medio", "tramos_desconocidos", "safepoints": [{"nombre","tipo","lat","lon"}]}`. Errores: `{"error":"fuera_de_area"}` si origen o destino no tiene nodo a ≤ 150 m; `{"error":"sin_ruta"}` si pgRouting no devuelve camino. Perfil inválido → `raise exception 'perfil_invalido'`.

Enfoque: nodo más cercano con `order by geom <-> point limit 1` y `ST_DWithin(geography, 150)`; subconsulta de tramos limitada a `ST_Expand` del recuadro origen-destino más 0,015°; `pgr_dijkstra(sql, o, d, directed := false)` con `cost = reverse_cost = costo_tramo(t, perfil)`; safepoints = `lugares where es_safepoint` a ≤ 100 m de la ruta, máximo 5. `security definer`, `stable`, con `grant execute ... to anon`.

- [ ] **Step 1: Tests que fallan** — cada test inserta un grafo sintético con ids negativos cerca de `(-33.42, -70.61)`: dos caminos A→B, uno corto (100 m) y uno largo (160 m).

```python
def test_silla_evita_escalera(db, grafo_dos_caminos):   # corto con accesible_silla='no'
    r = ruta(db, "silla");  assert r["largo_m"] == pytest.approx(160, rel=0.05)
def test_normal_toma_el_corto(db, grafo_dos_caminos):
    r = ruta(db, "normal"); assert r["largo_m"] == pytest.approx(100, rel=0.05)
def test_neuro_evita_ruido(db, grafo_dos_caminos):      # corto con ruido=1, aglomeracion=1
    assert ruta(db, "neuro")["largo_m"] == pytest.approx(160, rel=0.05)
def test_desconocido_penaliza_pero_no_excluye(db, grafo_dos_caminos):  # corto 'desconocido', largo 400 m 'si'
    assert ruta(db, "silla")["largo_m"] == pytest.approx(100, rel=0.05)
def test_sin_ruta_para_silla(db, grafo_dos_caminos):    # ambos caminos 'no'
    assert ruta(db, "silla") == {"error": "sin_ruta"}
def test_fuera_de_area(db):
    assert db.execute("select ruta(-33.0,-71.5,-33.42,-70.61,'normal')").fetchone()[0] == {"error": "fuera_de_area"}
def test_nulos_no_rompen_costo(db, grafo_dos_caminos):  # pendiente_pct y ruido null
    assert "error" not in ruta(db, "mayor") and "error" not in ruta(db, "neuro")
def test_mismo_nodo(db, grafo_dos_caminos):
    assert ruta_entre(db, A, A, "normal")["largo_m"] == 0
def test_perfil_invalido(db, grafo_dos_caminos):
    with pytest.raises(psycopg.errors.RaiseException): ruta(db, "auto")
```

  (`ruta`, `ruta_entre` y la fixture `grafo_dos_caminos` son helpers de este archivo; la fixture recibe por parámetro los atributos del camino corto.)
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Escribir la migración con `costo_tramo` y `ruta` según Interfaces y los costos de Global Constraints; aplicarla con MCP `apply_migration` (nombre `ruta`).
- [ ] **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(db): ruta por perfil con pgRouting"`.

### Task 5: Carga real y capas

**Files:**
- Create: `etl/rovalia_etl/carga.py`, `etl/rovalia_etl/main.py`, `supabase/migrations/20261205000003_capas.sql`
- Modify: `etl/tests/test_sql_ruta.py`

**Interfaces:**
- Consumes: Tasks 2 y 3.
- Produces: `cargar(conn, nodos, tramos, lugares) -> dict[str,int]` (vacía las 4 tablas y hace `COPY`; devuelve conteos).
- Produces: `public.capas(min_lat, min_lon, max_lat, max_lon float8) returns jsonb` → FeatureCollection de `lugares` en el recuadro (propiedades `tipo, nombre, es_safepoint, wheelchair_boarding, google_place_id`).
- Produces: `public.puntos_falla(min_lat, min_lon, max_lat, max_lon float8) returns jsonb` → FeatureCollection de tramos con `accesible_silla in ('no','desconocido')` en el recuadro, con propiedades `accesible_silla, motivo_no_accesible`.
- Produces: `python -m rovalia_etl.main` imprime un resumen de cobertura: `% tramos si / no / desconocido`, `n lugares por tipo`, `n paradas`.

- [ ] **Step 1: Tests que fallan** — `test_capas_filtra_por_bbox` (un lugar sintético dentro y uno fuera; solo vuelve el de dentro) y `test_puntos_falla_excluye_si` (tramos 'si','no','desconocido'; vuelven 2).
- [ ] **Step 2:** Correr → FAIL. Escribir y aplicar la migración `capas`. Correr → PASS.
- [ ] **Step 3:** Implementar `carga.py` y `main.py` (Providencia + Las Condes, DEM a `etl/cache/`, conexión desde `DATABASE_URL`).
- [ ] **Step 4:** Ejecutar `cd etl && .venv/Scripts/python -m rovalia_etl.main`. Esperado: termina sin error, imprime el resumen; `nodos > 5000`, `tramos > 10000`. **Anotar los % de cobertura de accesibilidad en el PR** (es un dato para el pitch).
- [ ] **Step 5:** Prueba de humo sobre los datos reales: `select ruta(-33.41812,-70.60165,-33.43402,-70.62487, p)` para los 4 perfiles. Esperado: los 4 devuelven `geojson` y al menos dos perfiles difieren de `normal` en `largo_m`. Si `silla` devuelve `sin_ruta`, revisar la regla de `kerb=raised` con datos reales antes de seguir.
- [ ] **Step 6: Commit** — `git commit -m "feat(etl): carga real de Providencia y Las Condes; capas y puntos de falla"`.

### Task 6: API (Pages Functions)

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/wrangler.toml`, `web/.dev.vars.example`, `web/functions/api/_validar.ts`, `web/functions/api/ruta.ts`, `web/functions/api/capas.ts`, `web/functions/api/fallas.ts`, `web/functions/api/lugar/[placeId].ts`, `web/test/validar.test.ts`, `web/test/lugar.test.ts`

**Interfaces:**
- Consumes: RPC `ruta`, `capas`, `puntos_falla` vía `POST {SUPABASE_URL}/rest/v1/rpc/<fn>` con headers `apikey` y `Authorization: Bearer {SUPABASE_ANON_KEY}`.
- Produces: `validarRuta(body: unknown): {ok: true, valor: {origen:[lat,lon], destino:[lat,lon], perfil: Perfil}} | {ok: false, error: string}`; `type Perfil = 'silla'|'neuro'|'mayor'|'normal'`; `validarBbox(q: URLSearchParams)` análogo.
- Produces: `POST /api/ruta` body `{origen:[lat,lon], destino:[lat,lon], perfil}` → JSON de la RPC (400 si no valida); `GET /api/capas?bbox=minLat,minLon,maxLat,maxLon`; `GET /api/fallas?bbox=...` (si la RPC responde `bbox_muy_grande`, la API devuelve 400 `{"error":"bbox_muy_grande"}`; recuadro máximo 0,1° × 0,1°); `GET /api/lugar/:placeId` → `{nombre, accesibilidad: {entrada, bano, estacionamiento, asientos} | null, disponible: boolean}`. Llama a Places API (New) `GET https://places.googleapis.com/v1/places/{id}` con `X-Goog-Api-Key` y `X-Goog-FieldMask: displayName,accessibilityOptions`. No guarda nada.

- [ ] **Step 1:** `cd web && npm init -y && npm i -D typescript vite vitest wrangler @cloudflare/workers-types && npm i maplibre-gl`. Crear `wrangler.toml` (`name="rovalia"`, `pages_build_output_dir="dist"`, `compatibility_date="2026-12-01"`) y `.dev.vars.example` con las 3 variables.
- [ ] **Step 2: Tests que fallan** — `validar.test.ts`: perfil `'auto'` → `ok:false`; coordenada fuera del recuadro del área (`[-33.0,-71.5]`) → `ok:false`; el viaje de la demo con `'silla'` → `ok:true`. `lugar.test.ts` (con `fetch` simulado): Google responde 200 con `accessibilityOptions.wheelchairAccessibleEntrance=true` → `accesibilidad.entrada === true`; Google responde 403 → `{disponible:false, accesibilidad:null}` con status 200; sin `GOOGLE_PLACES_KEY` → `{disponible:false}`.
- [ ] **Step 3:** `npx vitest run` → FAIL.
- [ ] **Step 4:** Implementar `_validar.ts` y las 4 funciones (`onRequestPost` / `onRequestGet`).
- [ ] **Step 5:** `npx vitest run` → PASS. Luego `npx wrangler pages dev` con `.dev.vars` y `curl -X POST localhost:8788/api/ruta -d '{"origen":[-33.41812,-70.60165],"destino":[-33.43402,-70.62487],"perfil":"silla"}'` → JSON con `geojson`.
- [ ] **Step 6: Commit** — `git commit -m "feat(api): rutas, capas, fallas y lugares en Pages Functions"`.

### Task 7: Mapa web

**Files:**
- Create: `web/index.html`, `web/vite.config.ts`, `web/src/main.ts`, `web/src/api.ts`, `web/src/explicar.ts`, `web/src/capas.ts`, `web/test/explicar.test.ts`

**Interfaces:**
- Consumes: endpoints de Task 6.
- Produces: `explicar(ruta: RespuestaRuta, normal: RespuestaRuta): string[]` — frases cortas en español para la tarjeta "por qué".

Comportamiento de la página:
- Selector de perfil con 4 botones (Silla de ruedas, Neurodivergente, Adulto mayor, Normal); origen y destino precargados con el viaje de la demo y editables con clic en el mapa (primer clic = origen, segundo = destino).
- Al elegir perfil se pide la ruta del perfil y la `normal`; la del perfil se dibuja gruesa y en color, la normal fina y gris punteada. Los tramos `'desconocido'` de la ruta se dibujan en gris con la leyenda "sin información".
- Tarjeta "por qué" con las frases de `explicar`, más los safepoints del camino.
- Capas conmutables: safepoints, bancas, paradas accesibles (`wheelchair_boarding='accessible'`). Clic en un lugar con `google_place_id` → `/api/lugar/:id` y popup con accesibilidad o "información no disponible".
- Botón **"Vista planificador"**: oculta la ruta y muestra `/api/fallas` del recuadro visible: tramos (`properties.capa = 'tramo'`) `'no'` en rojo y `'desconocido'` en gris, y nodos (`capa = 'nodo'`, solera sin rebaje) como puntos rojos, con un contador de cada tipo. Si el recuadro es muy grande (zoom bajo, error `bbox_muy_grande`), muestra "Acerca el mapa para ver los puntos de falla" en vez de fallar.
- Paradas: las estaciones de Metro vienen de Croma (con `wheelchair_boarding`); las paradas de bus vienen de OSM y se muestran como "accesibilidad sin información".
- Error `sin_ruta` → mensaje "No encontramos un camino accesible para este perfil" (nunca muestra la ruta normal en su lugar). Error `fuera_de_area` → "Rovalia por ahora cubre Providencia y Las Condes". Error `muy_lejos` (origen y destino a más de 10 km en línea recta) → "El origen y el destino están muy lejos: Rovalia calcula rutas a pie de hasta 10 km".
- Ruido y aglomeración se rotulan como "estimado".

- [ ] **Step 1: Test que falla** — `explicar.test.ts`: ruta 1,8 km vs normal 1,5 km → incluye `"300 m más larga que la ruta directa"`; `ruido_medio` 0,3 vs 0,7 → incluye `"Más tranquila"`; `tramos_desconocidos = 3` → incluye `"3 tramos sin información de accesibilidad"`; 2 safepoints → incluye `"2 lugares tranquilos en el camino"`.
- [ ] **Step 2:** `npx vitest run test/explicar.test.ts` → FAIL. Implementar `explicar.ts`. → PASS.
- [ ] **Step 3:** Implementar `index.html`, `main.ts`, `api.ts`, `capas.ts` (estilo `https://tiles.openfreemap.org/styles/positron`, centro `[-70.61, -33.425]`, zoom 14).
- [ ] **Step 4:** Verificación en navegador (skill `run`): `npm run build && npx wrangler pages dev`. Revisar: los 4 perfiles dibujan rutas; al menos `silla` o `neuro` difiere visiblemente de la normal; la vista planificador muestra tramos rojos y grises; un destino fuera del área (p. ej. un clic en Maipú) muestra el mensaje de fuera de área.
- [ ] **Step 5: Commit** — `git commit -m "feat(web): mapa con rutas por perfil y vista planificador"`.

### Task 8: Despliegue

**Files:**
- Modify: `README.md` (cómo correr ETL, migraciones, web; fuentes de datos y licencias: OSM ODbL, Red Movilidad vía Croma, Copernicus DEM)

- [ ] **Step 1:** Requiere la cuenta de Cloudflare del equipo: `npx wrangler login`, `npx wrangler pages project create rovalia`, y `npx wrangler pages secret put` para `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GOOGLE_PLACES_KEY`.
- [ ] **Step 2:** `npm run build && npx wrangler pages deploy dist`. Esperado: URL `https://rovalia.pages.dev` (o similar). Repetir en esa URL las comprobaciones de Task 7 Step 4.
- [ ] **Step 3:** Escribir el README y hacer el commit: `git commit -m "docs: README con instrucciones y fuentes"`; push a `Romain`.

---

## Prioridad si falta tiempo (spec §9)

Tasks 1 → 2 → 4 → 5 dan rutas reales en la base; 6 → 7 dan la demo. Si aprieta el tiempo: en Task 3, saltar las paradas (Step 1) y quedarse con los lugares OSM; en Task 6, saltar `/api/lugar` (Google). Mantener siempre la vista planificador: es lo que conecta con el track.
