# Rovalia: grafo (ingesta, escritura y consultas). Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El grafo de Rovalia en Supabase: calles de Providencia + Las Condes con atributos de accesibilidad por tramo, lugares y paradas unidos a la red, y las funciones SQL que usan el mapa (`ruta`, `capas`, `puntos_falla`) y la red de ayuda (`safepoint_cercano`).

**Architecture:** Un ETL en Python (`etl/`) con cuatro etapas separadas: **ingesta** (descarga OSM, DEM y paradas de Croma a `etl/cache/`, una sola vez), **transformación** (atributos por tramo y nodo, lugares, relaciones), **validación** (componente conexa principal, sin nulos donde no se permiten, todo dentro del área) y **escritura** (una sola transacción en Supabase: si algo falla, queda la carga anterior). En Supabase, PostGIS + pgRouting guardan el grafo y las funciones RPC lo consultan.

**Tech Stack:** Python 3.13, OSMnx 2.x, GeoPandas, NetworkX, rasterio, psycopg 3, pytest · Supabase (Postgres 17, PostGIS, pgRouting).

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-design.md` (§7.2, §7.3, §7.4, §8.1 para el safepoint del SOS, §9). Este plan **reemplaza las Tasks 1–5** de `docs/superpowers/plans/2026-12-05-rovalia-mvp.md`; las Tasks 6–8 de ese plan (API, mapa, despliegue) consumen lo que este produce, con los mismos nombres y formatos.

## Global Constraints

- Supabase project ref: `kfysmokfvcqryupexher` (org "Rovalia", `us-east-2`). Sin Docker: las migraciones se aplican al proyecto remoto con la herramienta MCP `apply_migration` y los tests SQL corren dentro de una transacción que se revierte.
- Área: comunas **Providencia** y **Las Condes**. Recuadro de validación: lat `-33.48 … -33.35`, lon `-70.64 … -70.47`.
- **Un tramo sin información nunca es accesible**: `accesible_silla ∈ {'si','no','desconocido'}`; sin datos ⇒ `'desconocido'`.
- **De Google solo se guarda `place_id`.**
- Toda medida estimada lleva su fuente: `ruido_fuente ∈ {'mma_2011','estimado_tipo_via'}` (en este plan siempre `'estimado_tipo_via'`).
- Perfiles: `'silla' | 'neuro' | 'mayor' | 'normal'`; cualquier otro ⇒ `raise exception 'perfil_invalido'`.
- Costos (spec §7.4):
  - `silla`: `largo_m` si `'si'`; `largo_m*3` si `'desconocido'`; excluido (`-1`) si `'no'`.
  - `neuro`: `largo_m*(1+2*coalesce(ruido,0.2)+2*coalesce(aglomeracion,0))`.
  - `mayor`: `largo_m*(1+0.1*greatest(coalesce(pendiente_pct,0),0))`, por `1.3` si `banca_cerca = false`.
  - `normal`: `largo_m`.
- Viaje de la demo: Metro Tobalaba (`-33.41812, -70.60165`) → Hospital del Salvador (`-33.43402, -70.62487`).
- `DATABASE_URL` (pooler de sesión) solo en `etl/.env`, que está en `.gitignore`. `etl/cache/` también se ignora; `etl/data/` (instantánea de Croma) sí se versiona.
- Comandos desde `etl/` con el venv: `.venv/Scripts/python -m pytest ...` (Windows, Git Bash).
- Commits con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Los tests SQL corren contra la base real**, que después de Task 8 tiene datos reales y la usa el equipo. Por eso: (a) todo grafo sintético va en una zona sin datos reales, alrededor de `(-34.50, -70.00)` (constante `ZONA_TEST` en `conftest.py`), nunca en Providencia/Las Condes; (b) `test_carga` no toca las tablas de `public`: corre con `search_path = rovalia_test` (esquema creado por la migración con las mismas tablas, sin RLS ni datos), así que el `truncate` no bloquea la API.
- Las funciones RPC son `security invoker` (la lectura ya la permite RLS a `anon`); así no las marca el advisor de seguridad.

## Review Focus

1. **Overpass caído o lento el día de la hackathon** (ya falló hoy al medir cobertura): una segunda corrida del ETL debe funcionar sin red, leyendo `etl/cache/`. Test en Task 2.
2. **Islas de la red** (patios, estacionamientos, veredas sueltas): si el origen se pega a una isla, `ruta` da `sin_ruta` aunque haya camino. Solo se carga la componente conexa más grande. Test en Task 5.
3. **Recarga que falla a la mitad** mientras el equipo usa la API: la base no puede quedar vacía; la escritura es una sola transacción. Test en Task 5.
4. **Tramos con nulos** (`pendiente_pct`, `ruido`, `aglomeracion`): el costo nunca es null ni NaN (pgRouting descartaría el tramo sin avisar). Test en Task 6.
5. **Punto fuera del área o mismo nodo de origen y destino**: `{"error":"fuera_de_area"}` y largo 0, respectivamente; nunca un 500. Tests en Task 6.

---

## File Structure

```
.gitignore
etl/
  requirements.txt
  .env.example                 # DATABASE_URL=
  rovalia_etl/
    __init__.py
    config.py                  # COMUNAS, BBOX, CACHE_DIR, rutas de archivos
    fuentes.py                 # ingesta con caché: OSM (red + features), DEM
    atributos.py               # reglas puras: accesibilidad, ruido por vía, incline
    red.py                     # grafo OSMnx → GeoDataFrames nodos/tramos con atributos
    lugares.py                 # lugares OSM, paradas Croma, banca_cerca
    relaciones.py              # lugar → nodo ('cerca_de')
    validar.py                 # componente principal + chequeos
    carga.py                   # escritura transaccional (COPY)
    main.py                    # python -m rovalia_etl.main [--sin-red]
  data/
    paradas_red_movilidad.json # instantánea de Croma (versionada)
  tests/
    conftest.py                # fixtures db y mini_red
    test_fuentes.py
    test_atributos.py
    test_red.py
    test_lugares.py
    test_relaciones.py
    test_validar.py
    test_carga.py
    test_sql.py                # esquema, ruta, capas, fallas, safepoint
supabase/
  README.md                    # contrato de las RPC para el resto del equipo
  migrations/
    20261205000001_esquema.sql
    20261205000002_ruta.sql
    20261205000003_capas.sql
```

Decisiones de este plan (no están en la spec; revisarlas):
- `nodos` guarda además las etiquetas de cruce útiles (`kerb`, `semaforo_sonoro`, `tactil`): sirven para la vista de quien planifica y para el lazarillo futuro.
- `relaciones` se puebla con un solo tipo, `'cerca_de'` (lugar → nodo a ≤ 75 m), y `ruta` lo usa para encontrar safepoints. Es lo mínimo que hace del grafo de conocimiento algo que se consulta, no solo una tabla.
- Los ids de `lugares` los asigna el ETL (secuenciales desde 1), para poder escribir `relaciones` en la misma carga.
- `mayor` multiplica por 1,3 cualquier tramo sin banca a ≤ 75 m (la spec dice "tramos largos sin banca"; con tramos de calle de 50–150 m la diferencia es chica y la regla queda simple).
- `puntos_falla` mezcla tramos y nodos; cada feature lleva `capa ∈ {'tramo','nodo'}` para que el front los cuente por separado.

---

### Task 1: Esquema en Supabase

**Files:**
- Create: `.gitignore`, `etl/requirements.txt`, `etl/.env.example`, `etl/rovalia_etl/__init__.py`, `etl/rovalia_etl/config.py`, `etl/tests/conftest.py`, `etl/tests/test_sql.py`, `supabase/migrations/20261205000001_esquema.sql`

**Interfaces:**
- Produces (tablas, todas con `geom` en SRID 4326, índice GiST en `geom` y RLS con política `select` para `anon`):
  - `nodos(id bigint pk, geom geometry(Point,4326) not null, kerb text, semaforo_sonoro bool not null default false, tactil bool not null default false)`
  - `tramos(id bigint pk, source bigint not null references nodos, target bigint not null references nodos, geom geometry(LineString,4326) not null, largo_m float8 not null check (largo_m >= 0), pendiente_pct float8, ruido float8, ruido_fuente text, aglomeracion float8, accesible_silla text not null check (accesible_silla in ('si','no','desconocido')), motivo_no_accesible text, banca_cerca bool not null default false, osm_id bigint)` + índices en `source`, `target`.
  - `lugares(id bigint pk, tipo text not null, nombre text, geom geometry(Point,4326) not null, es_safepoint bool not null default false, atributos jsonb not null default '{}', fuente text not null, google_place_id text)` + índice parcial `where es_safepoint`.
  - `relaciones(origen_id bigint not null references lugares on delete cascade, destino_tipo text not null check (destino_tipo in ('nodo','tramo','lugar')), destino_id bigint not null, tipo text not null, atributos jsonb not null default '{}', primary key (origen_id, destino_tipo, destino_id, tipo))` + índice en `(destino_tipo, destino_id)`.
- Produces: `config.py` con `COMUNAS = ["Providencia", "Las Condes"]`, `BBOX = (-33.48, -70.64, -33.35, -70.47)` (min_lat, min_lon, max_lat, max_lon), `CACHE_DIR = Path(__file__).parents[1] / "cache"`, `DATA_DIR = Path(__file__).parents[1] / "data"`, `CRS_METROS = "EPSG:32719"`.
- Produces: esquema `rovalia_test` con `create table rovalia_test.X (like public.X including all)` para las cuatro tablas, más las FK equivalentes (`including all` no copia FKs). Solo lo usan los tests de carga.
- Produces: fixture pytest `db` (psycopg con `autocommit=False`, `yield conn`, `conn.rollback()` al final) y constante `ZONA_TEST = (-34.50, -70.00)`.

- [ ] **Step 1:** `.gitignore` con `etl/.env`, `etl/cache/`, `web/.dev.vars`, `__pycache__/`, `.venv/`, `node_modules/`, `dist/`, `.wrangler/`. `requirements.txt`: `osmnx>=2.0`, `geopandas`, `networkx`, `rasterio`, `pyarrow`, `psycopg[binary]>=3.2`, `python-dotenv`, `pytest`, `shapely>=2`. `.env.example`: `DATABASE_URL=`.
- [ ] **Step 2:** Poner en `etl/.env` la cadena de Supabase → Connect → **Session pooler** (la escribe el usuario, no se pega en el chat). `cd etl && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt`.
- [ ] **Step 3: Tests que fallan** en `test_sql.py`:

```python
def test_extensiones_y_tablas(db):
    ext = {r[0] for r in db.execute("select extname from pg_extension")}
    assert {"postgis", "pgrouting"} <= ext
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select to_regclass(%s)", (f"public.{t}",)).fetchone()[0]

def test_accesible_silla_rechaza_valor_invalido(db):
    db.execute("insert into nodos(id,geom) values (-1,'SRID=4326;POINT(-70.00 -34.50)'),(-2,'SRID=4326;POINT(-70.001 -34.50)')")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("insert into tramos(id,source,target,geom,largo_m,accesible_silla) values (-1,-1,-2,'SRID=4326;LINESTRING(-70.00 -34.50,-70.001 -34.50)',10,'quizas')")

def test_anon_puede_leer_pero_no_escribir(db):
    db.execute("set local role anon")
    db.execute("select count(*) from tramos")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into lugares(id,tipo,geom,fuente) values (-1,'banca','SRID=4326;POINT(-70.00 -34.50)','test')")

def test_esquema_de_test_existe(db):
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select to_regclass(%s)", (f"rovalia_test.{t}",)).fetchone()[0]
```

- [ ] **Step 4:** `.venv/Scripts/python -m pytest tests/test_sql.py -v` → FAIL.
- [ ] **Step 5:** Escribir la migración (`create extension if not exists postgis; create extension if not exists pgrouting;`, tablas, índices, RLS, políticas) y aplicarla con `apply_migration` (nombre `esquema`).
- [ ] **Step 6:** Tests → PASS.
- [ ] **Step 7: Commit** — `git add .gitignore etl supabase && git commit -m "feat(grafo): esquema con PostGIS y pgRouting"`.

### Task 2: Ingesta con caché

**Files:**
- Create: `etl/rovalia_etl/fuentes.py`, `etl/tests/test_fuentes.py`, `etl/data/paradas_red_movilidad.json`

**Interfaces:**
- Consumes: `config.COMUNAS`, `config.CACHE_DIR`.
- Produces: `red_osm(comunas: list[str], cache_dir: Path) -> networkx.MultiDiGraph`. Si existe `cache_dir/red_walk.graphml`, lo lee con `ox.load_graphml` y **no toca la red**; si no, descarga con `ox.graph_from_place([f"{c}, Santiago, Chile" for c in comunas], network_type="walk", simplify=False)`, simplifica con `ox.simplify_graph(g, node_attrs_include=["kerb","crossing","traffic_signals:sound","tactile_paving"])` y lo guarda con `ox.save_graphml`. **Por qué no `simplify=True`:** la simplificación por defecto borra los nodos intermedios aunque tengan etiquetas, y con ellos casi todos los `kerb` (de los que depende `accesible_silla`). Test: un grafo `simplify=False` con un nodo intermedio `kerb=lowered` conserva ese nodo después de `red_osm`.
- Produces: `features_osm(comunas: list[str], tags: dict, nombre: str, cache_dir: Path) -> GeoDataFrame`, misma lógica con `cache_dir/f"{nombre}.parquet"` (`ox.features_from_place` → `to_parquet` / `read_parquet`).
- Produces: `dem(cache_dir: Path) -> Path | None` (antes de dar el archivo por bueno, verificar con rasterio que sus `bounds` contienen `BBOX`; si no, `None`): descarga una vez `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S34_00_W071_00_DEM/Copernicus_DSM_COG_10_S34_00_W071_00_DEM.tif` a `cache_dir/dem_s34_w071.tif`; si la descarga falla, devuelve `None` (la pendiente cae al tag `incline`).
- Produces: `etl/data/paradas_red_movilidad.json`: lista de `{stop_id, name, kind, latitude, longitude, wheelchair_boarding, route_codes, systems}`.

Antes de descargar, `ox.settings.useful_tags_way += ["footway","wheelchair","incline","surface","sidewalk"]` y `ox.settings.useful_tags_node += ["kerb","crossing","traffic_signals:sound","tactile_paving"]` (va en `fuentes.py`, a nivel de módulo, porque deben estar puestos antes de la descarga). Si Overpass responde con error, reintentar una vez con `ox.settings.overpass_url = "https://overpass.kumi.systems/api"`.

- [ ] **Step 1: Instantánea de Croma** (la hace el agente con la herramienta MCP, no el código): grilla de centros sobre `BBOX` cada 0,03°, `red_movilidad_stops_search(latitude, longitude, radius_m=2500, per_page=100, page=1..total_pages)`, deduplicar por `stop_id`, quedarse con las paradas dentro de `BBOX` y guardar el JSON. Verificar que esté `"Tobalaba"` y que haya > 300 paradas.
- [ ] **Step 2: Tests que fallan** en `test_fuentes.py` (sin red: se usa `monkeypatch` sobre `ox.graph_from_place` y `ox.features_from_place`):

```python
def test_red_se_descarga_una_vez_y_luego_sale_de_cache(tmp_path, monkeypatch):
    llamadas = []
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: llamadas.append(1) or grafo_chico())
    red_osm(["X"], tmp_path); red_osm(["X"], tmp_path)
    assert len(llamadas) == 1 and (tmp_path / "red_walk.graphml").exists()

def test_con_cache_no_usa_la_red(tmp_path, monkeypatch):
    ox.save_graphml(grafo_chico(), tmp_path / "red_walk.graphml")
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: pytest.fail("usó la red"))
    assert red_osm(["X"], tmp_path).number_of_nodes() == 3

def test_features_cacheadas_en_parquet(tmp_path, monkeypatch): ...  # mismo patrón, 1 llamada, archivo f"{nombre}.parquet"

def test_simplificar_conserva_kerb(tmp_path, monkeypatch):
    # grafo_lineal_con_kerb(): 3 nodos en línea, el del medio con kerb="lowered" y grado 2
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: grafo_lineal_con_kerb())
    g = red_osm(["X"], tmp_path)
    assert any(d.get("kerb") == "lowered" for _, d in g.nodes(data=True))

def test_paradas_snapshot_valido():
    p = json.loads((DATA_DIR / "paradas_red_movilidad.json").read_text("utf-8"))
    assert len(p) > 300 and any("Tobalaba" in x["name"] for x in p)
    assert len({x["stop_id"] for x in p}) == len(p)
```

  `grafo_chico()` es un helper del archivo: `MultiDiGraph` con `crs="EPSG:4326"`, 3 nodos con `x, y` y 2 aristas con `length`.
- [ ] **Step 3:** Correr → FAIL. **Step 4:** Implementar `fuentes.py`. **Step 5:** Correr → PASS.
- [ ] **Step 6:** Descarga real una vez: `.venv/Scripts/python -c "from rovalia_etl.fuentes import red_osm, dem; from rovalia_etl.config import *; g=red_osm(COMUNAS, CACHE_DIR); print(g.number_of_nodes(), g.number_of_edges()); print(dem(CACHE_DIR))"`. Esperado: > 5000 nodos y el `.tif` en `etl/cache/`.
- [ ] **Step 7: Commit** — `git commit -m "feat(grafo): ingesta OSM, DEM y paradas Croma con caché"`.

### Task 3: Nodos y tramos con atributos

**Files:**
- Create: `etl/rovalia_etl/atributos.py`, `etl/rovalia_etl/red.py`, `etl/tests/test_atributos.py`, `etl/tests/test_red.py`
- Modify: `etl/tests/conftest.py` (fixture `mini_red`)

**Interfaces:**
- Consumes: `red_osm`, `features_osm`, `dem` de Task 2.
- Produces: `accesibilidad_silla(tags: dict, kerb_extremos: list[str | None]) -> tuple[str, str | None]`.
- Produces: `ruido_por_via(highway: str | list | None) -> float` (si OSMnx entrega una lista, usa el valor más ruidoso).
- Produces: `parse_incline(valor: str | None) -> float | None` (`"8%"` → `8.0`, `"-5%"` → `5.0`, `"up"`/`"down"`/basura → `None`).
- Produces: `agregar_pendiente(g: MultiDiGraph, dem_path: Path | None) -> MultiDiGraph`: si hay DEM, `ox.elevation.add_node_elevations_raster` + `ox.elevation.add_edge_grades(add_absolute=True)` y, por arista, `pendiente_pct = min(grade_abs*100, 25)` **solo si `length >= 30`** (en tramos más cortos el DEM de 30 m, que además es de superficie e incluye edificios, da pendientes falsas); en los demás, o sin DEM, `pendiente_pct = parse_incline(incline)`. Se llama **antes** de `red_a_gdfs`, porque trabaja sobre el grafo.
- Produces: `red_a_gdfs(g: MultiDiGraph) -> tuple[GeoDataFrame, GeoDataFrame]` (lleva `pendiente_pct` de las aristas a los tramos): `nodos(id, geom, kerb, semaforo_sonoro, tactil)` y `tramos(id, source, target, geom, largo_m, osm_id, highway, footway, wheelchair, incline)`. La red es no dirigida: se colapsa cada par `u→v`/`v→u` a un solo tramo (`ox.convert.to_undirected`). Ids de tramo secuenciales desde 1; `source`/`target` = `osmid`. `osm_id` = primer valor si es lista.
- Produces: `calcular_atributos(nodos, tramos, pois: GeoDataFrame, metro: GeoDataFrame) -> GeoDataFrame` que agrega `accesible_silla, motivo_no_accesible, ruido, ruido_fuente, aglomeracion` (la pendiente ya viene de `agregar_pendiente`).
- Produces: fixture `mini_red` (en `conftest.py`): `(nodos, tramos)` sintéticos en EPSG:4326 cerca de `ZONA_TEST`: una `primary`, una vereda paralela a 10 m, una vereda a 40 m de toda vía (**conectada** al resto por un tramo de enlace), un tramo `steps`, y un tramo suelto no conectado al resto (el único que debe caer en `componente_principal`).

Reglas:

| Caso | `accesible_silla`, motivo |
|---|---|
| `highway=steps` | `'no'`, `'escalera'` |
| `wheelchair=no` | `'no'`, `'wheelchair_no'` |
| algún extremo con `kerb=raised` | `'no'`, `'sin_rebaje'` |
| `wheelchair ∈ {yes, limited}`, o ambos extremos con `kerb ∈ {lowered, flush}` | `'si'`, `None` |
| todo lo demás | `'desconocido'`, `None` |

- Ruido por vía: `motorway/trunk 1.0`, `primary 0.85`, `secondary 0.65`, `tertiary 0.45`, `residential/unclassified/service 0.25`, `living_street/pedestrian 0.15`, `footway/path/steps/cycleway/None 0.2`. Tramos `footway ∈ {sidewalk, crossing}` toman el ruido de la vía vehicular más cercana a ≤ 20 m (`sjoin_nearest(max_distance=20)` en `CRS_METROS`); sin vía cercana, `0.2`. `ruido_fuente = 'estimado_tipo_via'`.
- Aglomeración: `min(1, n_pois_50m/15)*0.7 + (0.3 si hay estación de metro a ≤ 150 m)`. POIs: `shop=True` o `amenity ∈ {restaurant, cafe, fast_food, bank, pharmacy, bar}`. Metro: `railway=station` + `station=subway`.
- Pendiente: ver `agregar_pendiente`.
- Nodos: `semaforo_sonoro = (traffic_signals:sound == "yes")`, `tactil = (tactile_paving == "yes")`.

- [ ] **Step 1: Tests que fallan** — `test_atributos.py`:

```python
def test_escalera(): assert accesibilidad_silla({"highway": "steps"}, [None, None]) == ("no", "escalera")
def test_kerb_raised(): assert accesibilidad_silla({"highway": "footway"}, ["raised", "lowered"]) == ("no", "sin_rebaje")
def test_rebajes_ambos(): assert accesibilidad_silla({"highway": "footway"}, ["lowered", "flush"]) == ("si", None)
def test_sin_datos_nunca_si():
    assert accesibilidad_silla({"highway": "footway"}, [None, None]) == ("desconocido", None)
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", None]) == ("desconocido", None)
def test_ruido(): assert (ruido_por_via("primary"), ruido_por_via(["residential", "primary"]), ruido_por_via(None)) == (0.85, 0.85, 0.2)
def test_incline(): assert (parse_incline("8%"), parse_incline("-5%"), parse_incline("up"), parse_incline(None)) == (8.0, 5.0, None, None)
```

  `test_red.py` (con `mini_red`, sin DEM): la vereda a 10 m de la `primary` tiene `ruido == 0.85`; la de 40 m, `0.2`; el tramo `steps` es `('no','escalera')`; `agregar_pendiente(g, None)` deja `pendiente_pct == 8.0` en una arista con `incline="8%"`; con un DEM sintético (GeoTIFF de 3×3 escrito con rasterio en `tmp_path`), una arista de 10 m toma `incline` y no el DEM, y ninguna pasa de 25; `ruido`, `aglomeracion` y `accesible_silla` no tienen nulos. Con un grafo de dos aristas opuestas `u→v` y `v→u`, `red_a_gdfs` devuelve **un** tramo.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar `atributos.py` y `red.py`. **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(grafo): atributos de tramos y nodos"`.

### Task 4: Lugares, paradas y relaciones

**Files:**
- Create: `etl/rovalia_etl/lugares.py`, `etl/rovalia_etl/relaciones.py`, `etl/tests/test_lugares.py`, `etl/tests/test_relaciones.py`

**Interfaces:**
- Consumes: `features_osm` (Task 2), `nodos`, `tramos` (Task 3), `mini_red`.
- Produces: `lugares_osm(features: GeoDataFrame) -> GeoDataFrame` con `tipo, nombre, geom (punto; centroide en CRS_METROS para polígonos), geom_original (la geometría OSM tal cual; no se carga a la base, solo sirve para medir distancias), es_safepoint, atributos, fuente='osm'`. Las paradas tienen `geom_original = geom`.
- Produces: `paradas_croma(path: Path) -> GeoDataFrame` con `tipo='parada'`, `nombre`, `geom`, `es_safepoint=False`, `atributos={"stop_id","wheelchair_boarding","lineas":[...],"sistemas":[...]}`, `fuente='croma_red_movilidad'`.
- Produces: `unir_lugares(*gdfs) -> GeoDataFrame` que concatena y asigna `id` secuencial desde 1.
- Produces: `marcar_banca_cerca(tramos, lugares, radio_m: float = 75) -> GeoDataFrame` (agrega `banca_cerca: bool`).
- Produces: `cerca_de(lugares, nodos, radio_m: float = 75) -> DataFrame` con columnas `origen_id, destino_tipo='nodo', destino_id, tipo='cerca_de', atributos={"distancia_m": int}`, medida **desde `geom_original`** (un parque grande tiene el centroide a cientos de metros de la calle, pero su borde está junto a ella); un lugar sin nodos a ≤ 75 m no genera filas. `marcar_banca_cerca` también usa `geom_original`.

Tipos OSM → `tipo`, `es_safepoint`: `amenity=bench → 'banca', False`; `amenity=toilets → 'bano', False`; `leisure ∈ {park, garden} → 'parque', True`; `amenity=library → 'biblioteca', True`; `amenity=place_of_worship → 'templo', True`.

- [ ] **Step 1: Tests que fallan** — `test_lugares.py`: `paradas_croma(DATA_DIR / "paradas_red_movilidad.json")` tiene una fila con `"Tobalaba"` en `nombre` y `wheelchair_boarding ∈ {"accessible","not_accessible","unknown"}`; un feature sintético `amenity=library` sale `('biblioteca', True)` y un polígono `leisure=park` sale como `Point`; `unir_lugares` da ids `1..n` sin repetir; con `mini_red`, un tramo a 50 m de una banca tiene `banca_cerca=True` y uno a 120 m, `False`. `test_relaciones.py`: un lugar a 30 m de un nodo y a 100 m de otro genera exactamente una fila, con `destino_id` del primero y `atributos["distancia_m"] == 30` (± 2); un lugar a 200 m de todo no genera filas; un parque poligonal de 400 × 400 m cuyo borde está a 20 m de un nodo (centroide a > 200 m) genera la fila con `distancia_m ≈ 20`.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar (todas las distancias en `CRS_METROS`; `sjoin` con `buffer(radio_m)` para `cerca_de`). **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(grafo): lugares, paradas y relaciones cerca_de"`.

### Task 5: Validación y escritura transaccional

**Files:**
- Create: `etl/rovalia_etl/validar.py`, `etl/rovalia_etl/carga.py`, `etl/rovalia_etl/main.py`, `etl/tests/test_validar.py`, `etl/tests/test_carga.py`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: `componente_principal(nodos, tramos) -> tuple[GeoDataFrame, GeoDataFrame]` (se queda con la componente conexa más grande; borra los nodos y tramos del resto).
- Produces: `validar(nodos, tramos, lugares, relaciones) -> list[str]`: lista de problemas, vacía si todo está bien. Chequea: `tramos.source/target` existen en `nodos`; `largo_m` no nulo y ≥ 0; `accesible_silla` en el dominio; `ruido` y `aglomeracion` sin nulos y en `[0,1]`; todas las geometrías dentro de `BBOX` ampliado 0,01°; `relaciones.destino_id` existe en `nodos`.
- Produces: `cargar(conn, nodos, tramos, lugares, relaciones, esquema: str = "public") -> dict[str, int]`: **en una sola transacción** hace `truncate relaciones, tramos, lugares, nodos` y `COPY` de las cuatro en `esquema` (geometrías como EWKT, `atributos` como JSON, sin `geom_original`); hace `commit` solo si todo salió bien; si algo falla, `rollback` y vuelve a lanzar la excepción. Devuelve los conteos. No tiene parámetros solo para tests: los tests usan `esquema="rovalia_test"` y una conexión propia que sí hace commit.
- Produces: `python -m rovalia_etl.main [--sin-red]` corre ingesta → transformación → `componente_principal` → `validar` (si hay problemas, los imprime y sale con código 1 **sin escribir**) → `cargar` → imprime cobertura: `% tramos si/no/desconocido`, `lugares por tipo`, `n paradas`, `% paradas accesibles`, `nodos descartados por islas`. Con `--sin-red`, si falta algo en `etl/cache/`, falla con un mensaje claro en vez de descargar.

- [ ] **Step 1: Tests que fallan** — `test_validar.py`: con `mini_red`, `componente_principal` elimina el tramo suelto y sus nodos; `validar` sobre datos sanos devuelve `[]`; con un `ruido` nulo devuelve un problema que menciona `ruido`; con un tramo cuyo `target` no existe, uno que menciona `target`. `test_carga.py` (fixture `conn_test`: conexión nueva a `DATABASE_URL`; al final hace `truncate` de las cuatro tablas de `rovalia_test` y cierra; nunca toca `public`):

```python
def contar(conn, t): return conn.execute(f"select count(*) from rovalia_test.{t}").fetchone()[0]

def test_cargar_escribe_y_cuenta(conn_test, datos_chicos):
    n = cargar(conn_test, *datos_chicos, esquema="rovalia_test")
    assert n == {"nodos": 4, "tramos": 3, "lugares": 2, "relaciones": 2}
    assert contar(conn_test, "tramos") == 3

def test_falla_a_la_mitad_no_deja_tablas_vacias(conn_test, datos_chicos):
    cargar(conn_test, *datos_chicos, esquema="rovalia_test")   # "carga anterior", con commit real
    malos = romper_relaciones(datos_chicos)   # origen_id que no está en lugares → viola la FK en el COPY de relaciones, el último
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        cargar(conn_test, *malos, esquema="rovalia_test")
    assert contar(conn_test, "tramos") == 3 and contar(conn_test, "relaciones") == 2
```

  (`datos_chicos` y `romper_relaciones` son helpers de `test_carga.py`, con coordenadas en `ZONA_TEST`. Ojo: `relaciones.destino_id` no tiene FK, porque apunta a nodos, tramos o lugares según `destino_tipo`; por eso el dato roto es `origen_id`.)
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar `validar.py`, `carga.py`, `main.py`. **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(grafo): validación y escritura transaccional"`.

### Task 6: Ruta por perfil

**Files:**
- Create: `supabase/migrations/20261205000002_ruta.sql`
- Modify: `etl/tests/test_sql.py`

**Interfaces:**
- Consumes: tablas de Task 1 (no necesita datos reales: los tests usan un grafo sintético, así que esta tarea puede hacerse justo después de Task 1 si el equipo del front necesita la API antes).
- Produces: `public.costo_tramo(t public.tramos, perfil text) returns float8` (`-1` excluye; nunca null), `immutable`.
- Produces: `public.ruta(o_lat float8, o_lon float8, d_lat float8, d_lon float8, perfil text) returns jsonb`. Éxito: `{"perfil", "geojson": FeatureCollection de LineStrings con propiedades accesible_silla, ruido, aglomeracion, pendiente_pct, "largo_m", "ruido_medio" (ponderado por largo), "tramos_desconocidos", "safepoints": [{"id","nombre","tipo","lat","lon"}]}`. Errores: `{"error":"fuera_de_area"}` (sin nodo a ≤ 150 m de origen o destino) y `{"error":"sin_ruta"}`. Perfil inválido → `raise exception 'perfil_invalido'`.

Enfoque: nodo más cercano con `order by geom <-> punto limit 1` + `ST_DWithin(geom::geography, punto::geography, 150)`; tramos limitados a `ST_Expand` del recuadro origen-destino + 0,015°; `pgr_dijkstra(sql, o, d, directed := false)` con `cost = reverse_cost = costo_tramo(t, perfil)`. Safepoints: lugares `es_safepoint` con una relación `'cerca_de'` hacia algún nodo de la ruta, distintos, ordenados por `distancia_m`, máximo 5. Si el nodo de origen y el de destino son el mismo, se devuelve sin llamar a `pgr_dijkstra` (que daría vacío, o sea `sin_ruta`): `largo_m = 0`, `geojson` vacío. `stable`, `security invoker`, `set search_path = public`, `grant execute ... to anon`.

- [ ] **Step 1: Tests que fallan** — grafo sintético con ids negativos cerca de `ZONA_TEST` (lejos de los datos reales, para que el nodo más cercano siempre sea sintético): dos caminos A→B, corto (100 m) y largo (160 m), y un parque con relación `cerca_de` a un nodo del camino largo. La fixture `grafo_dos_caminos` recibe por parámetro (`indirect`) los atributos del camino corto.

```python
def test_silla_evita_escalera(db, grafo_dos_caminos):      # corto 'no'
    r = ruta(db, "silla"); assert r["largo_m"] == pytest.approx(160, rel=0.05)
    assert [s["tipo"] for s in r["safepoints"]] == ["parque"]
def test_normal_toma_el_corto(db, grafo_dos_caminos):
    assert ruta(db, "normal")["largo_m"] == pytest.approx(100, rel=0.05)
def test_neuro_evita_ruido(db, grafo_dos_caminos):         # corto ruido=1, aglomeracion=1
    assert ruta(db, "neuro")["largo_m"] == pytest.approx(160, rel=0.05)
def test_mayor_evita_pendiente(db, grafo_dos_caminos):     # corto pendiente_pct=12, sin banca
    assert ruta(db, "mayor")["largo_m"] == pytest.approx(160, rel=0.05)
def test_desconocido_penaliza_no_excluye(db, grafo_dos_caminos):  # corto 'desconocido', largo 400 m 'si'
    r = ruta(db, "silla"); assert r["largo_m"] == pytest.approx(100, rel=0.05) and r["tramos_desconocidos"] >= 1
def test_sin_ruta_para_silla(db, grafo_dos_caminos):       # ambos 'no'
    assert ruta(db, "silla") == {"error": "sin_ruta"}
def test_fuera_de_area(db):
    assert db.execute("select ruta(-33.0,-71.5,-33.42,-70.61,'normal')").fetchone()[0] == {"error": "fuera_de_area"}
def test_nulos_no_rompen_costo(db, grafo_dos_caminos):     # pendiente_pct, ruido, aglomeracion null
    assert "error" not in ruta(db, "mayor") and "error" not in ruta(db, "neuro")
def test_mismo_nodo(db, grafo_dos_caminos):
    assert ruta_entre(db, A, A, "normal")["largo_m"] == 0
def test_perfil_invalido(db, grafo_dos_caminos):
    with pytest.raises(psycopg.errors.RaiseException): ruta(db, "auto")
```

- [ ] **Step 2:** Correr → FAIL. **Step 3:** Escribir y aplicar la migración (`apply_migration`, nombre `ruta`). **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(grafo): ruta por perfil con pgRouting"`.

### Task 7: Capas, puntos de falla y safepoint más cercano

**Files:**
- Create: `supabase/migrations/20261205000003_capas.sql`
- Modify: `etl/tests/test_sql.py`

**Interfaces:**
- Consumes: Task 6 (`ruta`).
- Produces: `public.capas(min_lat, min_lon, max_lat, max_lon float8) returns jsonb` → FeatureCollection de `lugares` en el recuadro (propiedades `id, tipo, nombre, es_safepoint, wheelchair_boarding, google_place_id`).
- Produces: `public.puntos_falla(min_lat, min_lon, max_lat, max_lon float8) returns jsonb` → FeatureCollection de tramos con `accesible_silla in ('no','desconocido')` en el recuadro (propiedades `capa='tramo', id, accesible_silla, motivo_no_accesible`) más nodos con `kerb = 'raised'` (propiedades `capa='nodo', id, motivo='sin_rebaje'`).
- Produces: `public.safepoint_cercano(lat float8, lon float8) returns jsonb` (para el SOS, spec §8.1): elige entre los 10 safepoints más cercanos en línea recta el de menor `ruta(...,'neuro').largo_m`, y devuelve `{"safepoint": {"id","nombre","tipo","lat","lon"}, "ruta": <respuesta de ruta>}`; `{"error":"sin_safepoint"}` si ninguno está a ≤ 2 km o ninguno tiene ruta.
- Las tres: `stable`, `security invoker`, `set search_path = public`, `grant execute ... to anon`. Recuadros de más de 0,1° × 0,1° → `raise exception 'bbox_muy_grande'` (protege la API de consultas de toda el área). **Aviso al front (Task 6–7 del MVP):** con zoom ≤ 12 el recuadro visible pasa ese límite; la API debe responder 400 `{"error":"bbox_muy_grande"}` y el mapa pedir "acerca el mapa" en vez de fallar. Va en `supabase/README.md`.

- [ ] **Step 1: Tests que fallan** (todo en `ZONA_TEST`) — `test_capas_filtra_por_bbox` (un lugar dentro, uno fuera; vuelve solo el de dentro); `test_puntos_falla_excluye_si` (tramos 'si','no','desconocido' → vuelven 2 tramos, con `capa='tramo'`; un nodo `kerb='raised'` vuelve con `capa='nodo'`); `test_bbox_muy_grande` (raise); `test_safepoint_cercano_elige_por_ruta` (dos safepoints: el más cercano en línea recta solo se alcanza por un tramo con `ruido=1`, el otro por calle tranquila; gana el segundo); `test_safepoint_lejano` (sin safepoints a ≤ 2 km → `{"error":"sin_safepoint"}`).
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Escribir y aplicar la migración (`apply_migration`, nombre `capas`). **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(grafo): capas, puntos de falla y safepoint más cercano"`.

### Task 8: Carga real, prueba de humo y contrato para el equipo

**Files:**
- Create: `supabase/README.md`

**Interfaces:**
- Consumes: todo.
- Produces: datos reales en Supabase y `supabase/README.md` con, por cada RPC (`ruta`, `capas`, `puntos_falla`, `safepoint_cercano`): firma, ejemplo de llamada con `supabase-js` (`supabase.rpc("ruta", {o_lat, o_lon, d_lat, d_lon, perfil})`), una respuesta real recortada y la lista de errores posibles.

- [ ] **Step 1:** `cd etl && .venv/Scripts/python -m rovalia_etl.main`. Esperado: termina sin error, `nodos > 5000`, `tramos > 10000`, `paradas > 300`, y el resumen de cobertura impreso.
- [ ] **Step 2:** `.venv/Scripts/python -m rovalia_etl.main --sin-red` → misma salida sin descargar nada (prueba de la caché).
- [ ] **Step 3: Prueba de humo** con `execute_sql` (MCP): `select ruta(-33.41812,-70.60165,-33.43402,-70.62487, p)` para los 4 perfiles. Esperado: los 4 con `geojson`, y al menos 2 perfiles con `largo_m` distinto de `normal`. Si `silla` da `sin_ruta`, revisar con datos reales la regla de `kerb=raised` y el motivo más frecuente (`select motivo_no_accesible, count(*) from tramos group by 1`) antes de seguir. `select safepoint_cercano(-33.42, -70.61)` devuelve un safepoint. Cordura de la pendiente: `select percentile_cont(0.95) within group (order by pendiente_pct) from tramos` < 15. Que los tests sigan pasando ahora que hay datos reales: `.venv/Scripts/python -m pytest -v`.
- [ ] **Step 4:** Revisar `get_advisors` (seguridad) del proyecto y corregir lo que marque sobre las tablas o funciones de este plan.
- [ ] **Step 5:** Escribir `supabase/README.md` con las respuestas reales del Step 3. Anotar en el PR #1 los % de cobertura de accesibilidad (dato para el pitch: "el X % de las veredas no tiene información").
- [ ] **Step 6: Commit** — `git commit -m "docs(grafo): contrato de las RPC y carga real"` y push.

## Si falta tiempo (spec §9)

Orden: Tasks 1, 6 (para desbloquear al front con datos sintéticos), 2, 3, 5 (sin lugares: `lugares` y `relaciones` vacías), 8; después 4 y 7. Sin DEM, la pendiente sale de `incline` y el perfil `mayor` se apoya casi solo en `banca_cerca`.
