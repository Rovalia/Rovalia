# Información de lugares — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lugares con clave estable, comercios y ascensores de Metro en el mapa, estado de Metro en vivo, lugares curados con protocolo, calificaciones de Rovalia y un clasificador de textos con Claude; todo en base de datos, ETL y jobs (sin front).

**Architecture:** El ETL de Python sigue cargando `lugares` entera, ahora con `clave` estable. Las tablas que no salen del ETL (`estado_metro`, `google_place_ids`, `calificaciones`, `etiquetas_lugar`) viven aparte y la recarga no las toca. Los jobs periódicos son Edge Functions de Supabase (TypeScript) disparadas por `pg_cron` + `pg_net`; su lógica pura vive en módulos `.ts` testeados con `node --test`.

**Tech Stack:** Python 3.13 (GeoPandas, psycopg3, pytest), PostgreSQL/PostGIS en Supabase `kfysmokfvcqryupexher`, Supabase Edge Functions (Deno), Node 26 (`node --test`, strip de tipos nativo) para testear la lógica TS, API de Anthropic (`claude-haiku-5-5`).

**Spec:** `docs/superpowers/specs/2026-12-06-rovalia-info-lugares-design.md`

## Global Constraints

- Migraciones en `supabase/migrations/`, aplicadas con la herramienta MCP `apply_migration` (nombre = nombre del archivo sin prefijo). Prefijos reservados por línea: Task 0 → `20261206000007`; línea A → `0008`–`0009`; línea B → `0010`; línea C → `0011`. No uses un prefijo de otra línea.
- Tests Python: `cd etl && .venv/Scripts/python -m pytest`. Corren contra la base real: datos sintéticos en ZONA_TEST (-34.50, -70.00) dentro de la transacción del fixture `db` (se revierte); la carga se prueba en el esquema `rovalia_test`.
- Tests TS: `node --test supabase/functions/<fn>/*.test.ts`. La lógica pura va en un módulo aparte (sin imports de Deno ni `npm:`) para que Node la cargue.
- `DATABASE_URL` vive solo en `etl/.env`; nunca se imprime.
- De Google solo se guarda `place_id`. Las reseñas de Google no se guardan ni se usan como entrada del clasificador.
- Las tablas `estado_metro`, `google_place_ids`, `calificaciones`, `etiquetas_lugar` **no** se borran en `carga.cargar`.
- Los roles `anon`/`authenticated` solo leen, salvo `calificaciones` (cada usuario inserta/edita las suyas). Las escrituras de sistema usan `service_role`.
- Lectores de metro.cl: User-Agent `Mozilla/5.0 (compatible; RovaliaBot/0.1)`, una petición por URL por ciclo.
- Lo que no es verificado se rotula: curados `estado = 'fuente_publica'` hasta que el equipo los confirme; etiquetas del clasificador separadas de datos verificados.
- RPC nuevas: `language sql|plpgsql`, `stable`, `security invoker`, `set search_path = public, extensions`, con `grant execute` a `anon, authenticated`; documentadas en `supabase/README.md` con el estilo actual.
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Una recarga del ETL con un lugar OSM que cambió de tipo o de nombre: su `clave` debe seguir igual y sus calificaciones seguir visibles (Task 0 `test_clave_estable_entre_cargas`).
2. metro.cl caído o con HTML cambiado: el job conserva el último `estado_metro` y no escribe filas vacías (Task A4 `parsea_ficha sin ascensores → null`, `job no sobrescribe con vacío`).
3. Dos lugares OSM con la misma clave (nodo y vía con igual id): `validar` debe rechazar duplicados (Task 0 `test_validar_clave_duplicada`).
4. Una regla por marca sin locales en el área: el ETL no falla y no crea nada (Task A5 `test_regla_brand_sin_locales`).
5. El clasificador devuelve una etiqueta fuera del vocabulario o sin evidencia: se descarta, no se guarda (Task C1 `descarta etiquetas fuera de vocabulario`).

---

## Orden y paralelismo

```
Task 0 (rama info-lugares-base, sobre Romain)  ──►  merge a Romain
   ├── Línea A: Tasks A1–A5  (rama info-lugares-a)
   ├── Línea B: Task B1      (rama info-lugares-b)
   └── Línea C: Tasks C1–C2  (rama info-lugares-c)
```

Las tres líneas parten del commit de Task 0 y corren en paralelo. Todas comparten la base remota: B y C solo crean tablas y funciones nuevas; solo A recarga datos reales (último paso de A5). Conflictos esperables al integrar: `etl/rovalia_etl/main.py` (A) y `supabase/README.md` (A, B, C agregan secciones al final; el integrador las une).

---

### Task 0: Clave estable e infraestructura de jobs

**Files:**
- Create: `supabase/migrations/20261206000007_clave_y_jobs.sql`
- Modify: `etl/rovalia_etl/lugares.py`, `etl/rovalia_etl/carga.py`, `etl/rovalia_etl/validar.py`
- Test: `etl/tests/test_lugares.py`, `etl/tests/test_validar.py`, `etl/tests/test_carga.py`, `etl/tests/test_sql.py`

**Interfaces:**
- Produces:
  - Columna `lugares.clave text not null unique` (también en `rovalia_test.lugares`).
  - `lugares_osm(features)` y `paradas_croma(path)` devuelven columna `clave`: OSM `f"osm:{element}/{id}"` (columnas `element`, `id` del caché; `element ∈ node|way|relation`); Croma `f"metro:{stop_id}"` (stop_id tal cual, p. ej. `metro:TB-TOB`).
  - `validar(...)` agrega el problema `"lugares.clave: N duplicadas"` cuando corresponde.
  - `carga.COLUMNAS["lugares"]` incluye `"clave"`.
  - Extensiones `pg_cron` y `pg_net` habilitadas. Secreto de Vault `cron_token` (32 bytes aleatorios generados en SQL, nunca impresos).
  - `public.cron_token_valido(token text) returns boolean` — `security definer`, `execute` solo para `service_role` (revocado de `public`, `anon`, `authenticated`). Las Edge Functions la llaman con la service role para validar el header `x-cron-token`.
  - `public.programar_job(nombre text, cron text, funcion text) returns void` — `security definer`, solo `postgres`/`service_role`; hace `cron.schedule(nombre, cron, $$select net.http_post(url := '<SUPABASE_URL>/functions/v1/<funcion>', headers := jsonb_build_object('x-cron-token', <token de vault>))$$)`. Las líneas A y C la usan en sus migraciones.

- [ ] **Step 1: Tests que fallan**

```python
# test_lugares.py
def test_lugares_osm_clave(features_osm_min):   # fixture: GeoDataFrame con element/id como el caché
    g = lugares_osm(features_osm_min)
    assert set(g["clave"]) == {"osm:node/1", "osm:way/2"}

def test_paradas_croma_clave(tmp_path):         # JSON con stop_id "TB-TOB"
    assert paradas_croma(ruta).iloc[0]["clave"] == "metro:TB-TOB"

def test_clave_estable_entre_cargas(features_osm_min):
    otra = features_osm_min.copy(); otra.loc[0, "name"] = "Nuevo nombre"
    assert list(lugares_osm(features_osm_min)["clave"]) == list(lugares_osm(otra)["clave"])

# test_validar.py
def test_validar_clave_duplicada(...):  # dos lugares con clave "osm:node/1"
    assert any("lugares.clave" in p for p in validar(...))

# test_carga.py
def test_carga_guarda_clave(...):  # cargar en rovalia_test; select clave from rovalia_test.lugares → claves esperadas

# test_sql.py
def test_cron_token_valido_no_es_publico(db):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("set local role anon; select cron_token_valido('x')")
```

- [ ] **Step 2:** `pytest tests/test_lugares.py tests/test_validar.py tests/test_carga.py tests/test_sql.py -k "clave or cron"` → FAIL (columna/función inexistente).
- [ ] **Step 3:** Migración `20261206000007_clave_y_jobs.sql`: `alter table public.lugares add column clave text`; `update lugares set clave = 'legacy:' || id`; `set not null`; `unique`. Lo mismo en `rovalia_test.lugares`. Extensiones, secreto de Vault (`vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'cron_token')`), y las dos funciones. Aplicar con `apply_migration` nombre `clave_y_jobs`.
- [ ] **Step 4:** Implementar `clave` en `lugares.py` (agregar a `COLUMNAS`), en `carga.COLUMNAS`, y el chequeo en `validar`.
- [ ] **Step 5:** Suite completa → PASS (78 + nuevos).
- [ ] **Step 6:** Recarga real `cd etl && .venv/Scripts/python -m rovalia_etl.main --sin-red` → "Cargado:" sin problemas; `select count(*) from lugares where clave like 'legacy:%'` → 0.
- [ ] **Step 7:** Documentar `clave` en `supabase/README.md` (sección `capas`: nueva propiedad `clave`; agregarla al `jsonb_build_object` de `capas` en la misma migración) y commit.

---

### Task A1: Comercios como lugares

**Files:** Modify `etl/rovalia_etl/lugares.py`, `etl/rovalia_etl/main.py`; Test `etl/tests/test_lugares.py`

**Interfaces:**
- Consumes: `clave` (Task 0); `pois` ya filtrado en `main.construir`.
- Produces: `lugares_comercio(pois: gpd.GeoDataFrame) -> gpd.GeoDataFrame` con `tipo='comercio'`, `es_safepoint=False`, `fuente='osm'`, `clave` OSM, `atributos = {categoria, wheelchair?, toilets_wheelchair?, brand?, description?}` (claves ausentes si OSM no trae el tag; `categoria` = valor de `amenity` o `shop:<valor>`). `capas` acepta `tipo='comercio'` sin cambios.

- [ ] **Step 1:** Tests: `test_comercio_atributos` (pois con `amenity=cafe`, `wheelchair=no`, `brand=X` → `atributos == {"categoria":"cafe","wheelchair":"no","brand":"X"}`); `test_comercio_shop` (`shop=bakery` → `categoria == "shop:bakery"`); `test_comercio_sin_wheelchair_no_inventa` (sin tag → `"wheelchair" not in atributos`).
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar y sumarlo en `main.construir` a `unir_lugares(...)` (con `recortar_lugares`). **Step 4:** PASS. **Step 5:** Commit.

### Task A2: `google_place_ids`

**Files:** Create `supabase/migrations/20261206000008_metro_google.sql` (compartida con A4); Test `etl/tests/test_sql.py`

**Interfaces:**
- Produces: tabla `google_place_ids(clave text primary key, place_id text not null, buscado_en timestamptz not null default now())`; RLS select para `anon, authenticated`; escritura solo `service_role`. `capas` devuelve `google_place_id` desde un `left join google_place_ids using (clave)` (en vez de la columna de `lugares`).
- Contrato documentado para el Worker del MVP (no se implementa aquí): buscar con Places Text Search (`displayName` + `locationBias` círculo 50 m), guardar `place_id` con service role; Place Details con field mask `displayName,accessibilityOptions,googleMapsUri`; `reviews` solo a pedido; límite 30 búsquedas/min por IP.

- [ ] **Step 1:** Tests: `test_capas_usa_google_place_ids` (insert lugar sintético + fila en `google_place_ids` → `capas` del recuadro trae ese `place_id`); `test_google_place_ids_anon_no_escribe` (insert como `anon` → `InsufficientPrivilege`).
- [ ] **Step 2–4:** FAIL → migración (aplicar) → PASS. **Step 5:** README: sección "Google Places (contrato para el Worker)". Commit.

### Task A3: Ascensores de Metro (ETL)

**Files:** Create `etl/rovalia_etl/metro.py`, `etl/tests/fixtures/metro_estaciones_TB.js`, `etl/tests/test_metro.py`; Modify `etl/rovalia_etl/main.py`

**Interfaces:**
- Produces:
  - `parsear_accesos(js: str) -> list[dict]` → `[{"lat": float, "lon": float, "tipo": str, "nombre": str}]` desde el arreglo `var accesos = [...]` de `metro.cl/js/estaciones.php?estacion=<COD>`.
  - `codigos_metro(stop_id: str) -> list[str]` → `"TB-TOB"` → `["TB","TOB"]`.
  - `ascensores_metro(paradas: gpd.GeoDataFrame, cache_dir: Path, sin_red: bool) -> gpd.GeoDataFrame` — por cada parada Croma y cada código, baja el JS (caché en `cache/metro/<COD>.js`), toma accesos `tipo == 'D'`, deduplica por coordenada redondeada a 5 decimales, y devuelve lugares `tipo='ascensor'`, `fuente='metro.cl'`, `clave=f"metro:{stop_id}:asc:{lat:.5f},{lon:.5f}"`, `atributos={"estacion": stop_id, "nombre_estacion": name}`.

- [ ] **Step 1:** Guardar como fixture el JS real de Tobalaba (ya inspeccionado: 2 accesos `'D'`, 6 accesos `'aX'`). Tests: `test_parsear_accesos_tobalaba` (8 accesos; 2 con `tipo == 'D'`; primero `lat == -33.41848`); `test_codigos_metro` (`"TB-TOB" → ["TB","TOB"]`, `"AL" → ["AL"]`); `test_ascensores_dedup_y_clave` (dos códigos que devuelven el mismo `'D'` → una fila; clave `metro:TB-TOB:asc:-33.41848,-70.60150`); `test_ascensores_sin_red_sin_cache` → `SinCache`.
- [ ] **Step 2–4:** FAIL → implementar (HTTP con `requests`, el User-Agent de Global Constraints) → PASS. Agregar a `main.construir`. **Step 5:** Commit.

### Task A4: Estado de Metro (Edge Function `estado-metro`)

**Files:** Create `supabase/functions/estado-metro/index.ts`, `supabase/functions/estado-metro/parsear.ts`, `supabase/functions/estado-metro/parsear.test.ts`, fixtures `supabase/functions/estado-metro/fixtures/{estadoRedDetalle.json,ficha_TB.html}`; Modify `supabase/migrations/20261206000008_metro_google.sql`

**Interfaces:**
- Consumes: `cron_token_valido`, `programar_job` (Task 0); códigos de estación del área (lista fija en `parsear.ts`, la misma de `etl/data/paradas_red_movilidad.json`, códigos separados por `-`).
- Produces:
  - Tabla `estado_metro(estacion text primary key, abierta boolean, ascensores jsonb, actualizado_en timestamptz not null)`; `estacion` = `stop_id` de Croma (p. ej. `TB-TOB`); `ascensores = [{"descripcion": text, "disponible": bool}]` o `null` si la ficha no se pudo leer. RLS select `anon, authenticated`.
  - RPC `estado_metro_estacion(estacion text) returns jsonb` → `{estacion, abierta, ascensores_fuera: int, ascensores_total: int, ascensores, actualizado_en}`.
  - `parsear.ts`: `estadoEstaciones(json: unknown): Map<string, boolean>` (código → abierta, `estado == "1"`); `ascensoresDeFicha(html: string): {descripcion: string, disponible: boolean}[] | null` (bloque tras `<strong>Ascensores</strong>` hasta `<strong>Escaleras</strong>`; `font-color-rojo` o `fa-exclamation-triangle` → `disponible=false`; deduplicar descripciones repetidas; `null` si no encuentra el bloque).
  - Job `estado-metro` cada 5 min vía `programar_job('estado-metro', '*/5 * * * *', 'estado-metro')`.

- [ ] **Step 1:** Fixtures: guardar la respuesta real de `estadoRedDetalle.php` y el HTML real de la ficha de Tobalaba. Tests (`node:test`): `estadoEstaciones` marca `SP` abierta; `ascensoresDeFicha(ficha_TB)` devuelve ascensores con al menos uno `disponible=false` y sin descripciones repetidas; `ascensoresDeFicha("<html></html>") === null`.
- [ ] **Step 2:** `node --test supabase/functions/estado-metro/` → FAIL. **Step 3:** Implementar `parsear.ts`. **Step 4:** PASS.
- [ ] **Step 5:** `index.ts`: valida `x-cron-token` con `cron_token_valido` (service role, `SUPABASE_SERVICE_ROLE_KEY` del entorno); lee estado + fichas; hace upsert por estación. **Si `ascensoresDeFicha` da `null`, no toca `ascensores` de esa estación** (solo `abierta` y `actualizado_en` si el JSON de estado llegó). Si el JSON de estado falla, no escribe nada. Responde `{actualizadas: n}`.
- [ ] **Step 6:** Tabla, RPC y `programar_job` en la migración 0008; test SQL `test_estado_metro_estacion` (fila sintética `estacion='ZZ'` con 3 ascensores, 1 no disponible → `ascensores_fuera == 1`, `ascensores_total == 3`). Aplicar migración; desplegar con MCP `deploy_edge_function` (`verify_jwt: false`, la función valida el token).
- [ ] **Step 7:** Verificación real: invocar una vez el job (`select net.http_post(...)` igual al del cron) y `select count(*) from estado_metro` → 33. README: sección `estado_metro_estacion`. Commit.

### Task A5: Lugares curados y safepoints con protocolo

**Files:** Create `etl/rovalia_etl/curados.py`, `etl/data/lugares_curados.json`, `etl/tests/test_curados.py`, `supabase/migrations/20261206000009_safepoint_protocolo.sql`; Modify `etl/rovalia_etl/main.py`

**Interfaces:**
- Consumes: `lugares` unidos (OSM + comercios + Croma + ascensores) con `clave`.
- Produces:
  - Formato de `lugares_curados.json`: lista de entradas. Entrada de lugar: `{"clave": "curado:<slug>" | "<clave existente>", "nombre", "lat"?, "lon"?, "tipo"?, "protocolo": {"sala_calma"?: bool, "personal_capacitado"?: bool, "hora_silenciosa"?: {"dias": str|null, "desde": "HH:MM"|null, "hasta": "HH:MM"|null}}, "accesibilidad"?: {...}, "fuente_url": str, "estado": "fuente_publica"|"verificado", "verificado_en": "YYYY-MM-DD"|null}`. Entrada de regla: `{"regla": "brand", "brand": str, "protocolo", "fuente_url", "estado", "verificado_en"}`.
  - `aplicar_curados(lugares: gpd.GeoDataFrame, curados: list[dict]) -> gpd.GeoDataFrame`: una entrada con clave existente fusiona `atributos.protocolo`, `atributos.fuente_url`, `atributos.estado`, `atributos.verificado_en` y pone `es_safepoint=True` si algún protocolo es verdadero o tiene `hora_silenciosa`; con `curado:` y coordenadas crea un lugar nuevo (`fuente='curado'`, `tipo` por defecto `'safepoint'`); las reglas `brand` se aplican antes y las entradas por local las sobrescriben. Entrada inválida (sin `fuente_url`, `estado` fuera de dominio, `verificado` sin fecha) → `ValueError` con la clave.
  - `ruta`/`safepoint_cercano` devuelven `protocolo` y `fuente_url` en cada safepoint; `safepoint_cercano` elige, entre los candidatos con costo ≤ 1,2 × el mínimo, uno con protocolo si existe.
- Contenido inicial del JSON (todo `estado: "fuente_publica"`, `verificado_en: null`; horarios nulos si la fuente no los da): regla `Unimarc` (hora silenciosa, fuente supermercadoaldia.cl), regla `Sodimac` (hora silenciosa, fuente sodimac.cl), Mallplaza Los Dominicos (hora silenciosa, fuente mallplaza.com/cl/losdominicos/hora-silenciosa), y las dependencias de Providencia de providencia.cl/provi/site/artic/20190930/pags/20190930155353.html con `accesibilidad` según el texto (ubicadas por geocodificación de la dirección; si no se pueden ubicar, se omiten y se anota en el commit).

- [ ] **Step 1:** Tests: `test_curado_fusiona_existente`; `test_curado_nuevo_con_coordenadas`; `test_regla_brand_aplica_a_todos_los_locales` (3 comercios `brand=Unimarc` → los 3 con protocolo); `test_local_sobrescribe_regla`; `test_regla_brand_sin_locales` (no falla, no crea filas); `test_curado_invalido` (`verificado` sin fecha → `ValueError`); test SQL `test_safepoint_cercano_prefiere_protocolo` (dos safepoints sintéticos, el con protocolo 10 % más caro → elegido; 30 % más caro → no).
- [ ] **Step 2–4:** FAIL → implementar + migración 0009 (aplicar) → PASS.
- [ ] **Step 5:** Integrar en `main.construir` después de `unir_lugares`; `cobertura` agrega una línea `curados: N (verificados M)`.
- [ ] **Step 6:** Suite completa → PASS. Recarga real con red: `python -m rovalia_etl.main` (baja los JS de Metro) → "Cargado:"; reportar en el commit los conteos de `comercio`, `ascensor` y curados.
- [ ] **Step 7:** README: tipos nuevos en `capas`, `protocolo` en safepoints, tabla de cobertura actualizada. Commit.

---

### Task B1: Calificaciones de Rovalia

**Files:** Create `supabase/migrations/20261206000010_calificaciones.sql`, `etl/tests/test_calificaciones.py`

**Interfaces:**
- Consumes: `lugares.clave` (Task 0); `auth.users` de Supabase.
- Produces:
  - Tabla `calificaciones(id bigserial pk, clave text not null, usuario_id uuid not null references auth.users on delete cascade default auth.uid(), entrada_silla text check in ('si','no','no_se'), bano_accesible text check (ídem), protocolo_crisis text check (ídem), ruido smallint check between 1 and 3, comentario text check (char_length <= 500), creado_en timestamptz default now(), reportes int not null default 0, oculta boolean not null default false, unique (clave, usuario_id))`.
  - RLS: `authenticated` puede `insert`/`update`/`delete` solo filas con `usuario_id = auth.uid()` y no puede cambiar `reportes` ni `oculta` (grant de columnas). `anon` no lee la tabla.
  - Tabla `reportes_calificacion(calificacion_id bigint, usuario_id uuid default auth.uid(), primary key (calificacion_id, usuario_id))`; trigger que recalcula `calificaciones.reportes` y pone `oculta = true` al llegar a 3.
  - RPC `calificar(clave text, entrada_silla text, bano_accesible text, protocolo_crisis text, ruido smallint, comentario text) returns jsonb` — upsert de la propia (una por persona y lugar); error `clave_desconocida` si la clave no está en `lugares` o es de tipo `ascensor|parada|banca`; `no_autenticado` si `auth.uid()` es nulo.
  - RPC `reportar_calificacion(id bigint) returns void`.
  - RPC `resumen_calificaciones(clave text) returns jsonb` → `{n, entrada_silla: {si, no, no_se}, bano_accesible: {...}, protocolo_crisis: {...}, ruido_medio, comentarios: [{texto, creado_en}]}` (solo no ocultos, máx. 20, sin `usuario_id`). Ejecutable por `anon`.

- [ ] **Step 1:** Tests (con `set local role authenticated; set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}'` y usuarios sintéticos en `auth.users` dentro de la transacción): `test_calificar_y_resumen`; `test_una_por_persona_reemplaza`; `test_anon_no_califica` (`no_autenticado`); `test_no_edita_ajena`; `test_tipo_no_calificable` (`clave_desconocida` para un ascensor); `test_tres_reportes_ocultan`; `test_resumen_sin_usuario_id`; `test_anon_no_lee_tabla`.
- [ ] **Step 2–4:** FAIL → migración (aplicar) → PASS. Correr `get_advisors` (security) → sin hallazgos nuevos.
- [ ] **Step 5:** README: sección "Calificaciones" (contrato para el front: login con Supabase Auth, `calificar`, `reportar_calificacion`, `resumen_calificaciones`). Commit.

---

### Task C1: Clasificador (lógica y tabla)

**Files:** Create `supabase/functions/clasificar/clasificador.ts`, `supabase/functions/clasificar/clasificador.test.ts`, `supabase/migrations/20261206000011_etiquetas.sql`, `etl/tests/test_etiquetas.py`

**Interfaces:**
- Produces:
  - Tabla `etiquetas_lugar(clave text, etiqueta text check in (<vocabulario>), valor text check in ('si','no'), evidencia text not null, fuente text check in ('calificacion','osm','curado'), confianza real check between 0 and 1, modelo text, generado_en timestamptz default now(), primary key (clave, etiqueta, fuente))`. RLS select `anon, authenticated`.
  - Tabla `clasificador_estado(id int primary key default 1, ultima_pasada timestamptz)`.
  - RPC `etiquetas_de_lugar(clave text) returns jsonb` → lista con `confianza >= 0.6` (umbral fijado aquí).
  - `VOCABULARIO = ["entrada_con_escalon","rampa","bano_accesible","ascensor","ruidoso","tranquilo","sala_calma","personal_capacitado","hora_silenciosa"]`.
  - `armarPrompt(textos: {fuente: string, texto: string}[]): {system: string, user: string}`; `parsearSalida(salida: unknown, textos): Etiqueta[]` — descarta etiquetas fuera de `VOCABULARIO`, `valor` fuera de `si|no`, `evidencia` vacía o que **no aparezca literalmente** en alguno de los textos de entrada, y `confianza` fuera de [0,1].
  - Llamada a Anthropic: `POST https://api.anthropic.com/v1/messages`, modelo `claude-haiku-5-5`, salida estructurada por tool use con un esquema `{etiquetas: [{etiqueta, valor, evidencia, confianza}]}`.

- [ ] **Step 1:** Tests TS: `descarta etiquetas fuera de vocabulario`; `descarta evidencia que no está en los textos`; `acepta etiqueta válida con evidencia literal`; `armarPrompt incluye el vocabulario y cada texto con su fuente`. Test SQL: `test_etiquetas_umbral` (dos filas sintéticas, confianza 0.5 y 0.8 → solo la segunda); `test_anon_no_escribe_etiquetas`.
- [ ] **Step 2–4:** FAIL → implementar + migración (aplicar) → PASS. Commit.

### Task C2: Clasificador (job)

**Files:** Create `supabase/functions/clasificar/index.ts`; Modify `supabase/migrations/20261206000011_etiquetas.sql`

**Interfaces:**
- Consumes: C1; `cron_token_valido`, `programar_job` (Task 0); `calificaciones` (B1) **si existe** (la función consulta `to_regclass('public.calificaciones')` y la omite si no está, para no depender del orden de merge); `lugares.atributos->>'description'`, `atributos->>'fuente_url'` de curados.
- Produces: Edge Function `clasificar`: valida token; si falta el secreto `ANTHROPIC_API_KEY` responde `{omitido: "sin_clave"}` sin error; toma lugares con comentarios no ocultos nuevos desde `clasificador_estado.ultima_pasada` (modo incremental) o todos los que tienen texto (modo `?completo=1`, nocturno); para curados baja el texto de `fuente_url` (máx. 20 kB, sin HTML); por lugar llama al modelo, reemplaza sus filas por `(clave, fuente)` y actualiza `ultima_pasada`. Jobs: `programar_job('clasificar', '*/15 * * * *', 'clasificar')` y `programar_job('clasificar-completo', '0 4 * * *', 'clasificar?completo=1')`.

- [ ] **Step 1:** Desplegar con `deploy_edge_function` (`verify_jwt: false`); migración con los dos jobs (aplicar).
- [ ] **Step 2:** Verificación real sin clave: invocar → `{omitido: "sin_clave"}`. Dejar anotado en el commit que el equipo debe cargar `ANTHROPIC_API_KEY` en Supabase → Edge Functions → Secrets.
- [ ] **Step 3:** README: sección "Etiquetas (clasificador)" con `etiquetas_de_lugar` y el rótulo obligatorio "según comentarios". Commit.

---

## Integración (la hace la sesión que coordina)

- [ ] Merge de `info-lugares-a`, `-b`, `-c` a `Romain` en ese orden; resolver `README.md` (unir secciones) y `main.py`.
- [ ] Suite completa (`pytest` y `node --test supabase/functions/`) → PASS; `get_advisors` security → sin hallazgos nuevos.
- [ ] Push a `Romain`.
