# Rovalia: red de ayuda. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pedidos de ayuda puntual y SOS de crisis con aviso escalonado (contactos de confianza → voluntarios cercanos → "Central municipal (simulada)"), en una app web instalable que funciona con lector de pantalla.

**Architecture:** Toda la lógica vive en Supabase: tablas con RLS, funciones RPC `security definer` que la app llama con `supabase-js` y la sesión del usuario, Realtime para que los avisos lleguen al instante y `pg_cron` para escalar por tiempo. Cada pedido genera una fila en `avisos` por destinatario (contacto o voluntario), con la ubicación exacta o redondeada según quién la recibe; cada teléfono escucha solo sus propios avisos. SOSAFE se simula detrás de una sola función SQL, `aviso_autoridades`, que hoy escribe en `alertas_sosafe_mock`. El front son dos páginas más (`red.html`, `central.html`) en el mismo proyecto de Cloudflare Pages que el mapa.

**Tech Stack:** Supabase (Postgres 17, PostGIS, Auth, Realtime, pg_cron) · TypeScript, Vite, `@supabase/supabase-js` v2, MapLibre GL, Vitest + jsdom + axe-core · Python 3.13 + psycopg 3 + pytest para los tests SQL.

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-design.md` (§1, §2, §3 segunda parte, §4 anti-objetivos, §5, §8, §9). Consume la RPC `safepoint_cercano` de `docs/superpowers/plans/2026-12-05-rovalia-grafo.md` (Task 7).

## Global Constraints

- Supabase project ref: `kfysmokfvcqryupexher`. Migraciones con la herramienta MCP `apply_migration`; tests SQL contra el proyecto remoto dentro de una transacción que se revierte. Migraciones de este plan numeradas `20261205000101…` para no chocar con las del grafo (`…0001`–`…0003`).
- PostGIS y pgRouting están en el esquema `extensions`: **todas** las funciones de este plan llevan `set search_path = public, extensions`.
- **Nunca se envía una alerta real a una central.** La única implementación de `aviso_autoridades` es la simulada; todo lo de la central lleva el rótulo **"SIMULACIÓN"** siempre visible.
- **Ubicación exacta** de la persona: solo sus contactos de confianza, el voluntario que aceptó y la central simulada (cuando hubo escalamiento). Los voluntarios que no aceptaron ven la ubicación redondeada a una grilla de **200 m** (en EPSG:32719).
- Escalamiento (spec §8.2, decidido por el equipo):
  - solo los pedidos de tipo `'crisis'` escalan a la central;
  - escalan de inmediato si `urgente = true` (botón **"Necesito ayuda urgente / estoy en peligro"**);
  - si no, escalan cuando nadie aceptó en `ajustes.segundos_escalamiento`: **180** en producción, **30** en la demo.
  - Las preferencias viajan siempre con el aviso, también a la central.
- Destinatarios:
  - `'crisis'`: contactos de confianza + voluntarios;
  - `'cruce'` y `'acompanamiento'`: solo voluntarios.
  - Voluntario elegible: `'voluntario' = any(roles)`, `voluntario_verificado = true`, ubicación actualizada hace ≤ **120 s** y a ≤ **500 m** del pedido.
- Tipos de pedido: `'cruce' | 'acompanamiento' | 'crisis'`. Estados de `solicitudes`: `'abierta' | 'aceptada' | 'escalada' | 'cerrada'`. Estados de la alerta simulada: `'recibida' → 'en_atencion' → 'cerrada'`.
- Preferencias predefinidas (clave → texto): `no_tocar` → "No me toquen", `hablar_bajo` → "Hablen bajo", `tiempo_responder` → "Necesito tiempo antes de responder", `ofrecer_brazo` → "Soy ciego/a: ofrézcanme el brazo". Más un campo libre `nota` (máx. 200 caracteres).
- La app de la red funciona entera con lector de pantalla:
  - todo control es un `<button>` o `<input>` con nombre accesible;
  - los avisos entrantes se anuncian en una región `aria-live="assertive"`;
  - nada depende solo del color o del mapa.
- La clave `anon` de Supabase es pública y va en el front (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` en `web/.env.local`, que va en `.gitignore`). La `service_role` nunca se usa en este plan.
- Commits con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **SOS apretado dos veces** (nervios, doble toque): no crea un segundo pedido; devuelve el mismo `id` del SOS abierto. Test en Task 2.
2. **Teléfono sin permiso de ubicación**: un SOS igual avisa a los contactos (sin ubicación) y puede escalar; un pedido de cruce sin ubicación se rechaza con `ubicacion_requerida` y la app lo dice. Test en Task 2, mensaje en Task 6.
3. **Voluntario con la app cerrada** (ubicación de hace 10 min): no recibe el aviso; si no queda nadie, el SOS escala por tiempo. Test en Task 2 y Task 3.
4. **Dos voluntarios aceptan casi a la vez**: gana uno; el otro recibe `ya_tomada` y su pantalla lo dice. Test en Task 3.
5. **Alguien acepta (o la persona cancela) justo antes de que corra el job**: el job no escala pedidos aceptados ni cerrados. Test en Task 3.

---

## File Structure

```
supabase/
  migrations/
    20261205000101_red_esquema.sql      # tablas, trigger de perfiles, RLS, ajustes
    20261205000102_red_pedidos.sql      # perfil, contactos, ubicación, crear_solicitud
    20261205000103_red_escalamiento.sql # aceptar, cerrar, escalar, aviso_autoridades, cron, realtime, central
  seed_demo.sql                         # roles y contactos de las cuentas de demo
  tests/
    requirements.txt                    # psycopg[binary]>=3.2, pytest, python-dotenv
    conftest.py                         # fixtures db, usuarios, como()
    test_red_esquema.py
    test_red_pedidos.py
    test_red_escalamiento.py
web/
  red.html                              # app persona/voluntario/contacto (PWA)
  central.html                          # Central municipal (simulada)
  public/manifest.webmanifest, public/sw.js, public/icono-192.png, public/icono-512.png
  src/red/
    cliente.ts                          # createClient con VITE_*
    textos.ts                           # preferencias y estados → texto (funciones puras)
    sesion.ts                           # login / registro
    ajustes.ts                          # rol, preferencias, contactos
    persona.ts                          # SOS, urgente, pedir ayuda, estado del pedido
    voluntario.ts                       # disponible, avisos entrantes, aceptar
    central.ts                          # mapa + lista de alertas simuladas
  test/red/
    textos.test.ts
    a11y.test.ts
```

Decisiones de este plan (no están en la spec; revisarlas):
- **Correo + contraseña en vez de enlace por correo.** El correo integrado de Supabase permite muy pocos envíos por hora, y la demo necesita varias cuentas entrando el mismo día. Se desactiva la confirmación de correo.
- **SOSAFE simulado dentro de la base**, no como un endpoint HTTP. El escalamiento por tiempo ocurre en la base (`pg_cron`), así que la pieza intercambiable también vive ahí. Con acceso real, `aviso_autoridades` pasaría a llamar a la API de SOSAFE con `pg_net` y ninguna otra cosa cambia.
- **La central simulada avanza los estados con botones** ("Atender", "Cerrar") que aprieta quien hace de operador en la demo.
- **Los pedidos de cruce y acompañamiento no escalan nunca a la central**: mandar seguridad para cruzar una calle iría contra el anti-objetivo de §4.
- **Los contactos también pueden aceptar un SOS** ("voy en camino"); cuenta como aceptado para el escalamiento.
- Rol `'central'` para la cuenta que mira la pantalla de la central; se marca a mano igual que `voluntario_verificado`.

---

### Task 1: Esquema de la red

**Files:**
- Create: `supabase/migrations/20261205000101_red_esquema.sql`, `supabase/tests/requirements.txt`, `supabase/tests/conftest.py`, `supabase/tests/test_red_esquema.py`

**Interfaces:**
- Produces (todas con RLS activado):
  - `perfiles(user_id uuid pk references auth.users on delete cascade, nombre text not null default '', roles text[] not null default '{persona}', voluntario_verificado bool not null default false, preferencias jsonb not null default '{}')`.
  - Trigger `after insert on auth.users` que crea el perfil, con `nombre = raw_user_meta_data->>'nombre'`.
  - `contactos_confianza(user_id uuid references perfiles, contacto_id uuid references perfiles, primary key (user_id, contacto_id), check (user_id <> contacto_id))`.
  - `ubicaciones_voluntarios(user_id uuid pk references perfiles, geom geometry(Point,4326) not null, actualizada_at timestamptz not null default now())` + GiST.
  - `solicitudes(id bigserial pk, user_id uuid not null references perfiles, tipo text not null check (tipo in ('cruce','acompanamiento','crisis')), urgente bool not null default false, estado text not null default 'abierta' check (estado in ('abierta','aceptada','escalada','cerrada')), geom geometry(Point,4326), preferencias jsonb not null default '{}', aceptada_por uuid references perfiles, creada_at timestamptz not null default now(), escalada_at timestamptz, cerrada_at timestamptz)`.
    - Índice único parcial `(user_id) where tipo = 'crisis' and estado in ('abierta','aceptada','escalada')`: un solo SOS activo por persona.
  - `avisos(id bigserial pk, solicitud_id bigint not null references solicitudes on delete cascade, destinatario_id uuid not null references perfiles, rol text not null check (rol in ('contacto','voluntario')), tipo text not null, urgente bool not null, nombre_persona text not null, geom geometry(Point,4326), distancia_m int, preferencias jsonb not null, estado text not null default 'pendiente' check (estado in ('pendiente','tomada','cerrada')), creada_at timestamptz not null default now(), unique (solicitud_id, destinatario_id))`.
  - `alertas_sosafe_mock(id bigserial pk, solicitud_id bigint not null references solicitudes, payload jsonb not null, estado text not null default 'recibida' check (estado in ('recibida','en_atencion','cerrada')), creada_at timestamptz not null default now(), actualizada_at timestamptz not null default now())`.
  - `ajustes(clave text pk, valor jsonb not null)` con fila inicial `('segundos_escalamiento', '30')`.
- Políticas (solo `select` para `authenticated`; **ninguna** de `insert/update/delete`: toda escritura pasa por las RPC):
  - `perfiles`: el propio perfil, o el de alguien que me tiene como contacto.
  - `contactos_confianza`: filas donde soy `user_id` o `contacto_id`.
  - `ubicaciones_voluntarios`: solo la propia.
  - `solicitudes`: las mías, las que acepté, y las de quien me tiene como contacto.
  - `avisos`: `destinatario_id = auth.uid()`.
  - `alertas_sosafe_mock`: solo si `'central' = any(roles)` de mi perfil.
  - `ajustes`: sin políticas (solo funciones `security definer`).
- Produces (tests, `conftest.py`):
  - fixture `db`: psycopg a `DATABASE_URL` leída de `etl/.env`, transacción revertida.
  - helper `crear_usuario(db, nombre, roles=('persona',), verificado=False) -> str`: inserta en `auth.users(id, email, raw_user_meta_data)` con un uuid nuevo, actualiza `perfiles` y devuelve el uuid.
  - helper `como(db, uid)`: `set local role authenticated` + `select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true)`.
  - helper `como_admin(db)`: `reset role`.

- [ ] **Step 1:** `supabase/tests/requirements.txt` con `psycopg[binary]>=3.2`, `pytest`, `python-dotenv`. `cd supabase/tests && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt` (`.venv/` ya está en `.gitignore`; si no existe el archivo, crearlo con esa línea).
- [ ] **Step 2: Tests que fallan** — `test_red_esquema.py`:

```python
def test_trigger_crea_perfil(db):
    uid = crear_usuario(db, "Ana")
    assert db.execute("select nombre, roles from perfiles where user_id=%s", (uid,)).fetchone() == ("Ana", ["persona"])

def test_solicitudes_ajenas_invisibles(db):
    ana, beto = crear_usuario(db, "Ana"), crear_usuario(db, "Beto")
    db.execute("insert into solicitudes(user_id,tipo,geom) values (%s,'cruce','SRID=4326;POINT(-70.61 -33.42)')", (ana,))
    como(db, beto)
    assert db.execute("select count(*) from solicitudes").fetchone()[0] == 0

def test_contacto_ve_solicitudes_de_quien_lo_eligio(db): ...   # Ana elige a Beto → Beto ve 1
def test_nadie_escribe_directo(db):
    ana = crear_usuario(db, "Ana"); como(db, ana)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into solicitudes(user_id,tipo) values (%s,'crisis')", (ana,))
def test_alertas_mock_solo_central(db): ...                     # persona ve 0, central ve 1
def test_un_solo_sos_activo(db):                                # segundo insert crisis abierta → UniqueViolation
```

  (`test_nadie_escribe_directo` puede fallar con `InsufficientPrivilege` o con una violación de RLS según los grants; aceptar ambos con `pytest.raises((InsufficientPrivilege, psycopg.errors.Error))` **solo** si el mensaje menciona `row-level security` o `permission denied`.)
- [ ] **Step 3:** `.venv/Scripts/python -m pytest test_red_esquema.py -v` → FAIL.
- [ ] **Step 4:** Escribir la migración y aplicarla (`apply_migration`, nombre `red_esquema`). `revoke insert, update, delete on` las 7 tablas `from anon, authenticated`.
- [ ] **Step 5:** Tests → PASS.
- [ ] **Step 6: Commit** — `git add supabase && git commit -m "feat(red): esquema, RLS y perfiles"`.

### Task 2: Perfil, contactos, ubicación y crear pedido

**Files:**
- Create: `supabase/migrations/20261205000102_red_pedidos.sql`, `supabase/tests/test_red_pedidos.py`

**Interfaces:**
- Consumes: tablas y helpers de Task 1.
- Produces (todas `security definer`, `set search_path = public, extensions` (PostGIS vive en el esquema `extensions`), `grant execute to authenticated`, y usan `auth.uid()`; si es null → `raise exception 'no_autenticado'`):
  - `guardar_perfil(nombre text, roles text[], preferencias jsonb) returns void`.
    - `roles ⊆ {'persona','voluntario'}`: nadie puede darse `'central'` ni `voluntario_verificado`; si no → `raise exception 'rol_invalido'`.
    - `preferencias`: solo las 4 claves booleanas de Global Constraints y `nota` (texto ≤ 200); si no → `raise exception 'preferencias_invalidas'`.
  - `agregar_contacto(email text) returns jsonb`. Busca en `auth.users` y devuelve `{"contacto_id","nombre"}`, o `{"error":"no_encontrado"}`. Agregarse a sí mismo → `{"error":"invalido"}`.
  - `quitar_contacto(contacto_id uuid) returns void`.
  - `actualizar_ubicacion(lat float8, lon float8) returns void`. Upsert en `ubicaciones_voluntarios` con `actualizada_at = now()`; solo si el perfil tiene rol `'voluntario'`; si no → `raise exception 'no_voluntario'`.
  - `dejar_de_estar_disponible() returns void`: borra la fila propia.
  - `crear_solicitud(tipo text, lat float8, lon float8, urgente bool default false) returns jsonb` → `{"id", "avisados": {"contactos": int, "voluntarios": int}}`, con estas reglas:
    - **Tipo:** inválido → `{"error":"tipo_invalido"}`.
    - **Ubicación:** `lat`/`lon` nulos con tipo ≠ `'crisis'` → `{"error":"ubicacion_requerida"}`.
    - **Urgente:** con tipo ≠ `'crisis'` → `{"error":"urgente_solo_crisis"}`.
    - **SOS repetido:** si ya hay un `'crisis'` activo del usuario, devuelve **ese** `id` sin crear nada. Si `urgente` es true y ese SOS no estaba escalado, lo escala (llamando a `escalar`, Task 3).
    - **Qué guarda:** copia `preferencias` del perfil a la solicitud.
    - **Avisos a contactos** (`rol = 'contacto'`, `geom` exacta) solo para `'crisis'`.
    - **Avisos a voluntarios** (`rol = 'voluntario'`, `geom` redondeada) para todos los tipos, si hay ubicación y el voluntario es elegible (Global Constraints), excluyendo a la propia persona y a quien ya recibió aviso como contacto.
    - **Redondeo:** `ST_Transform(ST_SnapToGrid(ST_Transform(geom, 32719), 200), 4326)`.
    - **`distancia_m`:** la distancia real redondeada a 50 m (los voluntarios ven "a unos 300 m", no la cifra exacta).
    - **`nombre_persona`:** solo el primer nombre.
    - **Urgente** (y `'crisis'`): escala de inmediato.

  Como `escalar` es de Task 3, esta migración crea un **stub** `escalar(id bigint, motivo text) returns void` que no hace nada; Task 3 lo reemplaza con `create or replace`.

- [ ] **Step 1: Tests que fallan** — `test_red_pedidos.py`. Fixture `escena(db)`:
  - Ana (persona) con contacto Carla;
  - Vale, voluntaria verificada, a 300 m de `P = (-33.42, -70.61)`, con ubicación de hace 10 s;
  - Viejo, voluntario verificado, a 300 m, con ubicación de hace 10 min (`update ... set actualizada_at = now() - interval '10 minutes'` como admin);
  - Lejos, voluntario verificado, a 900 m;
  - Novato, voluntario **no** verificado, a 100 m.

```python
def test_sos_avisa_contacto_exacto_y_voluntario_aproximado(db, escena):
    como(db, escena.ana); r = rpc(db, "crear_solicitud", "crisis", *P)
    assert r["avisados"] == {"contactos": 1, "voluntarios": 1}
    como(db, escena.carla); (g,) = db.execute("select st_astext(geom) from avisos").fetchone(); assert g == punto_txt(P)
    como(db, escena.vale);  a = db.execute("select geom, distancia_m from avisos").fetchone()
    assert distancia_m(a.geom, P) <= 150 and a.distancia_m % 50 == 0 and punto_txt(P) != st_astext(a.geom)
def test_voluntario_viejo_lejano_o_no_verificado_no_recibe(db, escena): ...   # Viejo, Lejos y Novato ven 0 avisos
def test_cruce_solo_voluntarios(db, escena): ...                                # Carla ve 0, Vale ve 1
def test_sos_doble_devuelve_el_mismo(db, escena):
    como(db, escena.ana); a = rpc(db, "crear_solicitud", "crisis", *P); b = rpc(db, "crear_solicitud", "crisis", *P)
    assert a["id"] == b["id"]
def test_sos_sin_ubicacion_avisa_contactos(db, escena):
    como(db, escena.ana); assert rpc(db, "crear_solicitud", "crisis", None, None)["avisados"] == {"contactos": 1, "voluntarios": 0}
def test_cruce_sin_ubicacion(db, escena):
    como(db, escena.ana); assert rpc(db, "crear_solicitud", "cruce", None, None) == {"error": "ubicacion_requerida"}
def test_preferencias_viajan_con_el_aviso(db, escena): ...                      # Ana guarda no_tocar=true → aviso de Vale lo trae
def test_no_puede_darse_rol_central(db, escena):
    como(db, escena.ana)
    with pytest.raises(psycopg.errors.RaiseException, match="rol_invalido"):
        rpc(db, "guardar_perfil", "Ana", ["persona", "central"], {})
def test_agregar_contacto_por_correo(db, escena): ...                           # correo existente → id; inexistente → no_encontrado
```

  (`rpc`, `punto_txt`, `distancia_m` y `escena` son helpers de `conftest.py`; `rpc(db, fn, *args)` hace `select fn(%s,...)` y devuelve la primera columna.)
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Escribir la migración y aplicarla (`apply_migration`, nombre `red_pedidos`). **Step 4:** Correr → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(red): perfil, contactos, ubicación y crear pedido"`.

### Task 3: Aceptar, cerrar, escalar y SOSAFE simulado

**Files:**
- Create: `supabase/migrations/20261205000103_red_escalamiento.sql`, `supabase/tests/test_red_escalamiento.py`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `aceptar_solicitud(id bigint) returns jsonb`.
    - Solo puede aceptar quien tiene un aviso de esa solicitud; si no → `{"error":"sin_aviso"}`.
    - Un solo `update ... where estado in ('abierta','escalada') and aceptada_por is null returning ...`. Si no actualiza nada → `{"error":"ya_tomada"}`.
    - Si acepta: `estado = 'aceptada'` (también si estaba `'escalada'`; la alerta simulada sigue su curso), el aviso propio queda `'pendiente'` y los demás avisos pasan a `'tomada'`.
    - Devuelve `{"id","lat","lon","preferencias","nombre_persona"}` con la ubicación **exacta**.
  - `cerrar_solicitud(id bigint) returns void`.
    - Pueden cerrarla la dueña o quien aceptó; cualquier otro → `raise exception 'no_autorizado'`.
    - Pasa la solicitud a `'cerrada'` (con `cerrada_at`) y todos sus avisos a `'cerrada'`.
  - `aviso_autoridades(s solicitudes) returns text` (**la pieza intercambiable**).
    - Inserta en `alertas_sosafe_mock` con `payload = {"tipo","urgente","lat","lon","mensaje","preferencias","creada_at"}` y devuelve `'mock-' || id`.
    - `mensaje`: `"Crisis sensorial: persona neurodivergente necesita apoyo"`, o `"Persona en peligro: pidió ayuda urgente"` si `urgente`.
    - Sin `grant` a `authenticated`: solo la llaman otras funciones.
  - `escalar(id bigint, motivo text) returns void`. Reemplaza el stub. Si la solicitud es `'crisis'` y está `'abierta'` (o `'aceptada'` con motivo `'urgente'`), pone `escalada_at = now()`, `estado = 'escalada'` si no fue aceptada, y llama a `aviso_autoridades` **una sola vez** por solicitud. Sin `grant`.
  - `escalar_vencidas() returns int`. Escala las `'crisis'` en estado `'abierta'` con `creada_at < now() - segundos_escalamiento` y devuelve cuántas.
  - Job `pg_cron`: `select cron.schedule('escalar-sos', '15 seconds', 'select public.escalar_vencidas()')` (`create extension if not exists pg_cron`).
  - `central_avanzar(alerta_id bigint) returns text`. Solo rol `'central'`. Avanza `recibida → en_atencion → cerrada` y devuelve el estado nuevo; avanzar una alerta `'cerrada'` → `raise exception 'ya_cerrada'`.
  - `ajustar_escalamiento(segundos int) returns void`. Solo rol `'central'`; acepta `30` o `180`. Sirve para pasar de modo demo a modo real desde la pantalla de la central.
  - Realtime: `alter publication supabase_realtime add table avisos, solicitudes, alertas_sosafe_mock`.

- [ ] **Step 1: Tests que fallan** — `test_red_escalamiento.py` (usa `escena` de Task 2, más Cen, con rol `central`):

```python
def test_primero_que_acepta_gana(db, escena):
    sid = sos(db, escena.ana); vol2 = otro_voluntario_cerca(db)
    como(db, escena.vale); assert "lat" in rpc(db, "aceptar_solicitud", sid)
    como(db, vol2);        assert rpc(db, "aceptar_solicitud", sid) == {"error": "ya_tomada"}
    assert db.execute("select estado from avisos").fetchone()[0] == "tomada"
def test_sin_aviso_no_acepta(db, escena): ...                     # Lejos → sin_aviso
def test_vencida_escala_una_vez(db, escena):
    sid = sos(db, escena.ana); envejecer(db, sid, segundos=31)
    como_admin(db); assert rpc(db, "escalar_vencidas") == 1 and rpc(db, "escalar_vencidas") == 0
    assert db.execute("select count(*) from alertas_sosafe_mock where solicitud_id=%s", (sid,)).fetchone()[0] == 1
def test_aceptada_o_cerrada_no_escala(db, escena): ...            # una aceptada y una cerrada, ambas envejecidas → 0
def test_cruce_nunca_escala(db, escena): ...                      # cruce envejecido → 0
def test_urgente_escala_al_instante_con_preferencias(db, escena):
    como(db, escena.ana); rpc(db, "crear_solicitud", "crisis", *P, True)
    como(db, escena.cen); p = db.execute("select payload from alertas_sosafe_mock").fetchone()[0]
    assert p["urgente"] is True and p["mensaje"].startswith("Persona en peligro") and "preferencias" in p
def test_sin_nadie_cerca_escala_por_tiempo(db): ...               # persona sin contactos ni voluntarios → avisados 0/0, envejecer → 1 alerta
def test_central_avanza_estados(db, escena): ...                  # recibida → en_atencion → cerrada → ya_cerrada
def test_persona_no_puede_avanzar_central(db, escena): ...        # RaiseException
def test_cron_y_realtime_configurados(db):
    assert db.execute("select count(*) from cron.job where jobname='escalar-sos'").fetchone()[0] == 1
    tablas = {r[0] for r in db.execute("select tablename from pg_publication_tables where pubname='supabase_realtime'")}
    assert {"avisos", "solicitudes", "alertas_sosafe_mock"} <= tablas
```

  (`sos`, `envejecer` (como admin: `update solicitudes set creada_at = now() - make_interval(secs => %s)`), `otro_voluntario_cerca` son helpers.)
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Escribir la migración y aplicarla (`apply_migration`, nombre `red_escalamiento`). **Step 4:** Correr → PASS.
- [ ] **Step 5:** Prueba en vivo del cron, fuera de la transacción, con `execute_sql`:
  1. Crear un SOS de prueba con `creada_at` 40 s atrás.
  2. Esperar 20 s y verificar que aparece en `alertas_sosafe_mock`.
  3. Borrar la solicitud, su alerta y sus avisos.
- [ ] **Step 6: Commit** — `git commit -m "feat(red): aceptar, escalar y SOSAFE simulado"`.

### Task 4: Base del front de la red (cliente, sesión, ajustes, textos accesibles)

**Files:**
- Create: `web/red.html`, `web/src/red/cliente.ts`, `web/src/red/textos.ts`, `web/src/red/sesion.ts`, `web/src/red/ajustes.ts`, `web/public/manifest.webmanifest`, `web/public/sw.js`, `web/public/icono-192.png`, `web/public/icono-512.png`, `web/test/red/textos.test.ts`, `web/test/red/a11y.test.ts`
- Modify: `web/vite.config.ts` (crearlo si no existe), `web/package.json`, `.gitignore` (`web/.env.local`)

**Interfaces:**
- Consumes: RPC de Tasks 2 y 3.
- Produces:
  - `textos.ts`:
    - `textoPreferencias(p: Preferencias): string[]`, en el orden de Global Constraints, con `nota` al final;
    - `textoEstado(estado: EstadoSolicitud, rol: 'persona'|'voluntario'|'contacto'): string`;
    - `textoAviso(a: Aviso): string`, una frase que lee el lector de pantalla, p. ej. `"SOS de Ana a unos 300 m. No me toquen. Hablen bajo."`;
    - tipos `Preferencias`, `EstadoSolicitud`, `Aviso`, `TipoPedido`.
  - `cliente.ts`: `supabase` (singleton de `createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)`) y `llamar<T>(fn: string, args: object): Promise<T>`, que lanza `Error(mensaje)` si la RPC falla.
  - `sesion.ts`: `pantallaSesion(raiz: HTMLElement): void` (formulario de ingreso y registro con nombre, correo y contraseña; `signUp` con `options.data.nombre`).
  - `ajustes.ts`: `pantallaAjustes(raiz: HTMLElement, perfil: Perfil): void`:
    - casillas de rol (persona / voluntario);
    - las 4 preferencias como `<input type=checkbox>` con `<label>`;
    - `nota`;
    - lista de contactos con "Agregar por correo" y "Quitar".
  - Cada pantalla es una función que pinta en `raiz`, para poder probarla con jsdom sin Supabase real (el cliente se inyecta o se simula con `vi.mock('../../src/red/cliente')`).
- Configuración:
  - `vite.config.ts` con `build.rollupOptions.input` = `red.html` y `central.html`, más `index.html` si existe.
  - `manifest.webmanifest`: `name "Rovalia"`, `start_url "/red.html"`, `display "standalone"`, iconos 192/512.
  - `sw.js`: solo `install`/`fetch` passthrough, lo mínimo para que se pueda instalar.

- [ ] **Step 1:**
  - Si no existe `web/package.json`, hacer el Step 1 de la Task 6 del plan MVP (scaffolding de `web/`).
  - Instalar: `npm i @supabase/supabase-js` y `npm i -D jsdom axe-core`.
  - Crear `web/.env.local` con las dos `VITE_*` (URL y clave anon desde `get_project_url` / `get_publishable_keys` del MCP de Supabase).
  - En el panel de Supabase: Auth → Providers → Email → **desactivar "Confirm email"** (paso manual del usuario; anotarlo en el PR).
- [ ] **Step 2: Tests que fallan** — `textos.test.ts`:

```ts
expect(textoPreferencias({ no_tocar: true, hablar_bajo: true, nota: "Llevo audífonos" }))
  .toEqual(["No me toquen", "Hablen bajo", "Llevo audífonos"]);
expect(textoPreferencias({})).toEqual([]);
expect(textoAviso({ tipo: "crisis", nombre_persona: "Ana", distancia_m: 300, preferencias: { no_tocar: true }, urgente: false } as Aviso))
  .toBe("SOS de Ana a unos 300 m. No me toquen.");
expect(textoAviso({ tipo: "cruce", nombre_persona: "Luis", distancia_m: 150, preferencias: { ofrecer_brazo: true }, urgente: false } as Aviso))
  .toBe("Luis necesita ayuda para cruzar a unos 150 m. Soy ciego/a: ofrézcanme el brazo.");
expect(textoEstado("escalada", "persona")).toBe("Nadie respondió a tiempo: avisamos a la central municipal (simulada).");
```

  `a11y.test.ts`: pinta `pantallaSesion` y `pantallaAjustes` en un `document` de jsdom, corre `axe.run(document.body)` y espera `violations` vacío; además, cada `button` e `input` tiene nombre accesible (`aria-label` o `<label>` asociado).
- [ ] **Step 3:** `npx vitest run test/red` → FAIL. **Step 4:** Implementar. **Step 5:** `npx vitest run test/red` → PASS.
- [ ] **Step 6:** `npx vite` y comprobar a mano en `http://localhost:5173/red.html`:
  1. Registrar una cuenta de prueba.
  2. Guardar preferencias.
  3. Agregar un contacto por correo.
  4. Volver a cargar la página: las preferencias siguen ahí.
- [ ] **Step 7: Commit** — `git commit -m "feat(red): front base con sesión, ajustes y textos accesibles"`.

### Task 5: Pantallas de persona y voluntario (incluye contacto)

**Files:**
- Create: `web/src/red/persona.ts`, `web/src/red/voluntario.ts`
- Modify: `web/red.html`, `web/test/red/a11y.test.ts`, `web/test/red/textos.test.ts`

**Interfaces:**
- Consumes:
  - RPC de Tasks 2 y 3;
  - `safepoint_cercano(lat, lon)` del plan del grafo, que devuelve `{"safepoint", "ruta"}` o `{"error"}`;
  - `textos.ts`.
- Produces: `pantallaPersona(raiz, perfil)` y `pantallaVoluntario(raiz, perfil)`. `red.html` muestra la de persona, la de voluntario o ambas en pestañas, según `roles`. Los avisos de contacto aparecen en la de persona, en la sección "Personas que confían en ti".

Comportamiento:
- **Persona:**
  - **Botones:**
    - botón **SOS** grande (al menos 30 % de la altura de la pantalla) y siempre visible;
    - debajo, otro más chico: **"Necesito ayuda urgente / estoy en peligro"**;
    - "Pedir ayuda para cruzar" y "Pedir que me acompañen un tramo".
  - **Al apretar SOS:**
    - pide la ubicación (`navigator.geolocation.getCurrentPosition`, 10 s de timeout); si se deniega o falla, manda el SOS sin ubicación y lo dice: "Avisamos a tus contactos sin tu ubicación";
    - llama a `crear_solicitud('crisis', ...)` y anuncia por `aria-live` cuántas personas fueron avisadas;
    - si hay ubicación, pide `safepoint_cercano` y muestra la ruta en un mapa MapLibre chico, más el texto "Lugar tranquilo más cercano: <nombre>, a <largo_m> m".
    - Si `safepoint_cercano` falla o no existe todavía, muestra "No encontramos un lugar tranquilo cerca" y el resto sigue funcionando.
  - **Estado del pedido:** se escucha por Realtime (`postgres_changes` sobre `solicitudes`, filtro `id=eq.<id>`) y se muestra con `textoEstado`, que incluye "X va en camino" cuando alguien acepta.
  - Botón "Ya estoy bien" → `cerrar_solicitud`.
  - Cruce sin ubicación: muestra el mensaje de `ubicacion_requerida`: "Necesitamos tu ubicación para encontrar a alguien cerca. Activa la ubicación e inténtalo de nuevo."
- **Voluntario:**
  - **Disponibilidad:**
    - interruptor "Estoy disponible para ayudar" (`<button aria-pressed>`);
    - encendido: `watchPosition`, y `actualizar_ubicacion` como máximo cada 30 s;
    - apagado o al cerrar la pestaña (`pagehide`): `dejar_de_estar_disponible`.
  - **Avisos entrantes:** se escuchan por Realtime (`avisos`, filtro `destinatario_id=eq.<uid>`). Cada aviso:
    - aparece arriba con `textoAviso` en una región `aria-live="assertive"`;
    - hace vibrar el teléfono (`navigator.vibrate([200,100,200])` si existe);
    - trae botones "Aceptar" y "No puedo".
  - **Al aceptar:**
    - `aceptar_solicitud`, y se muestra el mapa con la ubicación exacta, las preferencias como lista y "Terminé" (`cerrar_solicitud`);
    - si la respuesta es `ya_tomada`: "Otra persona ya tomó este pedido. Gracias."
  - Cuando un aviso pasa a `'tomada'` o `'cerrada'`, se marca así y desaparece el botón "Aceptar".
- **Contacto:** sus avisos de SOS aparecen con la ubicación exacta en el mapa, las preferencias y el botón "Voy en camino" (`aceptar_solicitud`).

- [ ] **Step 1: Tests que fallan:**
  - `a11y.test.ts`:
    - pintar `pantallaPersona` y `pantallaVoluntario` (cliente simulado) → sin violaciones de axe;
    - el botón SOS tiene nombre accesible `"SOS: pedir ayuda ahora"`;
    - existe una región `[aria-live=assertive]`;
    - al simular un aviso entrante (llamando al callback de Realtime simulado), el texto de esa región es el de `textoAviso`.
  - `textos.test.ts`:
    - `textoEstado("aceptada","persona", "Vale")` → `"Vale va en camino."`; a `textoEstado` se le agrega un parámetro opcional `quien?: string`;
    - `textoEstado("cerrada","voluntario")` → `"Pedido terminado. Gracias por ayudar."`.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** Correr → PASS.
- [ ] **Step 5:** Prueba con dos pestañas (`npx vite`):
  - **Preparación:** cuenta A (persona) con contacto B; cuenta C voluntaria, verificada a mano con `update perfiles set voluntario_verificado = true` por `execute_sql`.
  - **Flujo:** A aprieta SOS → B y C reciben el aviso en < 2 s → C acepta → A ve "C va en camino" → B ve el aviso como tomado.
  - **Con lector de pantalla:** repetir el aviso entrante con el Narrador de Windows (o NVDA) encendido y verificar que lo lee.
- [ ] **Step 6: Commit** — `git commit -m "feat(red): pantallas de persona, voluntario y contacto"`.

### Task 6: Central municipal (simulada) y ensayo de la demo

**Files:**
- Create: `web/central.html`, `web/src/red/central.ts`, `supabase/seed_demo.sql`
- Modify: `web/test/red/a11y.test.ts`, `README.md` (sección "Red de ayuda: demo")

**Interfaces:**
- Consumes: `alertas_sosafe_mock`, `central_avanzar`, `ajustar_escalamiento`.
- Produces: `pantallaCentral(raiz, perfil)`. Si el perfil no tiene rol `'central'`, muestra "Esta pantalla es solo para la central (simulada)" y nada más.
- Produces: `seed_demo.sql`, que recibe los correos de las cuentas de demo como variables y deja: Ana (`persona`) con contacto Carla; Vale (`voluntario`, verificada); Luis (`persona`, preferencia `ofrecer_brazo`); Cen (`central`). Las cuentas se registran antes desde la app; el script solo asigna roles y contactos. `segundos_escalamiento = 30`.

Comportamiento de la central:
- **Encabezado fijo** con "SIMULACIÓN — Central municipal (simulada). Ninguna alerta llega a una central real." en fondo de alto contraste.
- **Pantalla:** mapa (MapLibre, centro `[-70.59, -33.42]`, zoom 13) y lista de alertas ordenadas por hora.
  - **Cada alerta muestra:** mensaje, hora, preferencias (`textoPreferencias`), estado y botón "Atender" o "Cerrar" según el estado.
  - **Sin ubicación:** la alerta aparece en la lista con "Sin ubicación" y no en el mapa.
- **Llegada de alertas:** por Realtime (`alertas_sosafe_mock`, insert y update); una nueva se resalta por 5 s y se anuncia en `aria-live="assertive"`.
- **Modo:** selector "Modo demo (30 s) / Modo real (3 min)" → `ajustar_escalamiento`.

- [ ] **Step 1: Test que falla** — en `a11y.test.ts`:
  - `pantallaCentral` con perfil `central` → sin violaciones de axe, el texto `"SIMULACIÓN"` visible y una alerta simulada en la lista con su botón "Atender";
  - con perfil `persona` → solo el mensaje de acceso.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** Correr → PASS.
- [ ] **Step 5: Ensayo completo de la demo** (spec §3, segunda parte), con el sitio desplegado (Task 8 del plan MVP) o con `npx vite --host` en la red local. Tres pantallas: celular de Ana, celular de Vale y computador con la central.
  1. Ana aprieta SOS. Carla y Vale reciben el aviso con "No me toquen, hablen bajo", y Ana ve la ruta al safepoint.
  2. Nadie acepta: en ~30–45 s (30 s más hasta 15 s del cron) la alerta aparece en la central y Ana ve el estado "escalada". La operadora aprieta "Atender" y luego "Cerrar".
  3. Luis pide ayuda para cruzar, Vale acepta y ve "Soy ciego/a: ofrézcanme el brazo".

  Anotar los tiempos en el PR. Si el paso 2 tarda más de 60 s, revisar `cron.job_run_details`.
- [ ] **Step 6:** Escribir la sección del README: cómo crear las cuentas de demo, correr `seed_demo.sql` y pasar a modo real. Incluir el aviso de que SOSAFE está simulado.
- [ ] **Step 7: Commit** — `git commit -m "feat(red): central municipal simulada y guion de demo"` y push.

## Si falta tiempo

Orden: Tasks 1, 2, 3 (la lógica completa queda probada en la base), después 5 sin el mapa del safepoint, después 6 con la central como lista sin mapa, y al final 4 (ajustes: las preferencias y los contactos se pueden cargar con `seed_demo.sql`). La PWA instalable (manifest y `sw.js`) es lo primero que se puede sacar: en la demo basta con abrir la página en el navegador del celular.
