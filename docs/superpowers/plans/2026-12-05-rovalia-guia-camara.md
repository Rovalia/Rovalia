# Rovalia: guía por cámara. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una página web para el celular, que una persona ciega lleva al pecho con auriculares, que le dice qué tiene delante y la orienta hacia una puerta, escalera, ascensor, banca o salida, sin mapa. Detecta con un notebook y, si este falla, con el propio celular.

**Architecture:**
- **Servidor en el notebook (`vision/`):** FastAPI + Ultralytics YOLOE-26 con vocabulario fijo. Recibe imágenes JPEG por WebSocket y devuelve detecciones normalizadas. Se expone con Cloudflare Tunnel (`wss://`).
- **Página `web/guia.html`:** captura la cámara y decide qué decir y de qué lado suena con funciones puras.
- **Detección intercambiable:** un `DetectorHibrido` usa el remoto y cae al local (onnxruntime-web con el mismo vocabulario exportado a ONNX) si el remoto no responde. Ambos detectores devuelven el mismo tipo `Deteccion`.

**Tech Stack:** Python 3.13, `ultralytics` (YOLO26 / YOLOE-26), FastAPI, uvicorn, Pillow, pytest · TypeScript, Vite, `onnxruntime-web`, Web Speech API, Web Audio, Wake Lock, Vitest + jsdom + axe-core · `cloudflared`.

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-design.md` §13 (y §4 anti-objetivos, §5 accesibilidad de la app, §8 para "pedir ayuda").

## Global Constraints

- **Rovalia describe, nunca ordena:**
  - Ninguna frase usa verbos en imperativo de movimiento ("cruza", "baja", "sube", "camina", "avanza", "gira").
  - Las frases dicen qué hay y dónde: "Ascensor al frente, a unos pasos."
  - Lo verifica un test sobre todas las frases que puede generar `orientacion.ts`.
- **Vocabulario** (inglés para YOLOE → clave en español), en este orden, que es también el orden de índices del modelo ONNX:
  `door→puerta, stairs→escalera, elevator door→ascensor, bench→banca, exit sign→salida, person→persona, bicycle→bicicleta, chair→silla, car→auto, trash can→basurero, pole→poste`.
- **Objetivos** que se pueden elegir: `puerta, escalera, ascensor, banca, salida`. **Obstáculos**: `persona, bicicleta, silla, auto, basurero, poste`. Una `banca` o `escalera` que no es el objetivo también cuenta como obstáculo si está cerca y al frente.
- **Umbrales:**
  - **Confianza:** mínima `0.35`.
  - **Dirección:** según el centro x de la caja: `< 1/3` "a la izquierda", `> 2/3` "a la derecha", el resto "al frente".
  - **Cercanía:** según el **borde inferior** de la caja (`y2`, dónde toca el suelo), no su altura: `> 0.85` "cerca", `0.65–0.85` "a unos pasos", `< 0.65` "lejos"; se calibra en la UDD (spec §13.4, revisión del 2026-12-05). *Los ejemplos de test de la Task 2, más abajo, son de la regla anterior.*
  - **Repeticiones:** la misma frase no se repite antes de `3000 ms`. "No veo el <objetivo>" se dice como máximo cada `5000 ms`.
- **Envío de imágenes:**
  - Remoto: JPEG de 640 px de ancho, calidad 0.7, **una sola imagen en vuelo**.
  - Local: entrada de 320 × 320 px.
- **Cambio a respaldo:**
  - Pasa al detector local cuando el remoto no responde en `1500 ms` o se cierra la conexión, y dice "Modo sin conexión".
  - Vuelve al remoto tras **3** respuestas correctas seguidas de un sondeo cada `2000 ms`, y dice "Conexión recuperada".
- **Privacidad:** el servidor no escribe imágenes a disco ni las registra en logs.
- **Formato de detección (el contrato entre las dos mitades):** `{"clase": str, "conf": float, "caja": [x1, y1, x2, y2]}`, con coordenadas normalizadas a `0..1` respecto de la imagen original.
- La página funciona entera con lector de pantalla: botones con nombre accesible, estado en `aria-live="assertive"`, y nada que dependa solo de ver la pantalla.
- Licencia de Ultralytics: AGPL-3.0 (aceptado para la hackathon; se anota en el README).
- Commits con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **El notebook se apaga o el wifi se corta a mitad de camino:** en ≤ 1,5 s la guía sigue con el detector local y lo dice; no queda en silencio. Test en Task 4.
2. **Respuestas lentas que llegan tarde:** nunca se apilan imágenes, y una respuesta vieja (id anterior) se descarta en vez de describir algo que ya pasó. Test en Task 3.
3. **El objetivo no está a la vista:** dice "No veo el ascensor" cada 5 s, en vez de callar o adivinar con una detección de baja confianza. Test en Task 2.
4. **Muchas cosas a la vez** (un pasillo lleno de gente): no habla sin parar. Se prioriza el obstáculo cerca y al frente, se dice una sola frase y se respeta la regla de los 3 s. Test en Task 2.
5. **Permiso de cámara denegado, sin cámara trasera o sin voz en español:** un mensaje claro en `aria-live`, y si no hay voz en español, se usa la voz que haya. Test en Task 5.

---

## File Structure

```
vision/
  requirements.txt        # ultralytics, fastapi, uvicorn[standard], pillow, numpy, pytest, httpx
  vocabulario.py          # VOCABULARIO (orden fijo), OBJETIVOS, OBSTACULOS
  detector.py             # Detector YOLOE-26 → list[Deteccion]
  servidor.py             # FastAPI: GET /salud, WS /ws
  exportar_onnx.py        # genera web/public/modelos/guia.onnx + clases.json
  tests/
    test_vocabulario.py
    test_servidor.py
web/
  guia.html
  public/modelos/guia.onnx, public/modelos/clases.json
  src/guia/
    tipos.ts              # Deteccion, Detector, Objetivo, Mensaje
    orientacion.ts        # funciones puras: direccion, cercania, decidir
    detectorRemoto.ts     # WebSocket con ids y timeout
    detectorLocal.ts      # onnxruntime-web + parsearSalida (pura)
    hibrido.ts            # DetectorHibrido (cambio a respaldo)
    audio.ts              # voz y tono paneado
    camara.ts             # getUserMedia, captura de cuadros, Wake Lock
    guia.ts               # pantalla y ciclo principal
  test/guia/
    orientacion.test.ts
    detectorRemoto.test.ts
    detectorLocal.test.ts
    hibrido.test.ts
    a11y.test.ts
```

---

### Task 1: Servidor de detección en el notebook

**Files:**
- Create: `vision/requirements.txt`, `vision/vocabulario.py`, `vision/detector.py`, `vision/servidor.py`, `vision/tests/test_vocabulario.py`, `vision/tests/test_servidor.py`

**Interfaces:**
- Produces: `vocabulario.py`:
  - `VOCABULARIO: list[tuple[str, str]]`: pares (inglés, español) en el orden de Global Constraints;
  - `CLASES: list[str]`: solo las claves en español, en ese orden;
  - `OBJETIVOS`, `OBSTACULOS: frozenset[str]`.
- Produces: `class Detector`:
  - `__init__(self, pesos: str = "yoloe-26s-seg.pt", conf: float = 0.35)`: carga YOLOE y fija el vocabulario con los textos en inglés, siguiendo el ejemplo "text prompt" de https://docs.ultralytics.com/models/yoloe/ (en las versiones actuales, `model.set_classes(nombres, model.get_text_pe(nombres))`). Verificar ahí el nombre exacto de los pesos de YOLOE-26 `s`.
  - `detectar(self, imagen: PIL.Image.Image) -> list[dict]`: devuelve detecciones con el formato de Global Constraints, `clase` en español y `conf ≥ 0.35`.
- Produces: `servidor.py` con `crear_app(detector) -> FastAPI`:
  - `GET /salud` → `{"ok": true, "modelo": <pesos>}`.
  - `WS /ws`: cada mensaje binario trae **4 bytes de id (uint32 big-endian) + JPEG**, y se responde con texto JSON `{"id": int, "ms": int, "detecciones": [...]}`.
  - Si un JPEG viene corrupto: `{"id": int, "error": "imagen_invalida"}`, y la conexión sigue abierta.
  - CORS abierto: la página viene de otro origen.
  - El servidor de verdad se levanta con `python -m uvicorn servidor:app --port 8000`, donde `app = crear_app(Detector())`; se crea solo bajo `if __name__` o con una variable de entorno, para que los tests no carguen el modelo.

- [ ] **Step 1:** `cd vision && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt` (`ultralytics` en su última versión: YOLO26 y YOLOE-26 son recientes).
- [ ] **Step 2: Tests que fallan:**
  - `test_vocabulario.py`: `CLASES[:5] == ["puerta","escalera","ascensor","banca","salida"]`; `len(CLASES) == 11`; `OBJETIVOS | OBSTACULOS ⊆ set(CLASES)`; `OBJETIVOS ∩ OBSTACULOS == ∅`.
  - `test_servidor.py`, con un `DetectorFalso` que devuelve una detección fija y `fastapi.testclient.TestClient`:

```python
def test_salud(): assert TestClient(crear_app(DetectorFalso())).get("/salud").json()["ok"] is True

def test_ws_devuelve_id_y_detecciones():
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_bytes((7).to_bytes(4, "big") + jpeg_de_prueba())
        r = ws.receive_json()
        assert r["id"] == 7 and r["detecciones"][0]["clase"] == "ascensor"
        assert all(0 <= v <= 1 for v in r["detecciones"][0]["caja"])

def test_jpeg_corrupto_no_corta_la_conexion():
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_bytes((1).to_bytes(4, "big") + b"basura")
        assert ws.receive_json() == {"id": 1, "error": "imagen_invalida"}
        ws.send_bytes((2).to_bytes(4, "big") + jpeg_de_prueba())
        assert ws.receive_json()["id"] == 2

@pytest.mark.modelo   # lento: descarga pesos; se corre con -m modelo
def test_detector_real_ve_una_persona():
    assert any(d["clase"] == "persona" for d in Detector().detectar(Image.open(BUS_JPG)))
```

  `BUS_JPG`: la imagen de ejemplo de Ultralytics (`ultralytics.utils.ASSETS / "bus.jpg"`).
- [ ] **Step 3:** `.venv/Scripts/python -m pytest -v` → FAIL. **Step 4:** Implementar (normalizar las cajas con `result.boxes.xyxyn`). **Step 5:** `pytest -v` y `pytest -m modelo -v` → PASS.
- [ ] **Step 6:** Arrancar el servidor y exponerlo:
  1. `.venv/Scripts/python -m uvicorn servidor:app --port 8000`.
  2. En otra terminal: `cloudflared tunnel --url http://localhost:8000`.
  3. Abrir `https://<algo>.trycloudflare.com/salud` desde el celular. Esperado: `{"ok":true,...}`.
- [ ] **Step 7: Commit** — `git add vision && git commit -m "feat(guia): servidor de detección con YOLOE-26"`.

### Task 2: Qué decir y de qué lado (lógica pura)

**Files:**
- Create: `web/src/guia/tipos.ts`, `web/src/guia/orientacion.ts`, `web/test/guia/orientacion.test.ts`
- Modify: `web/package.json` (si no existe `web/`, hacer primero el Step 1 de la Task 6 del plan MVP)

**Interfaces:**
- Produces: `tipos.ts`:
  - `type Deteccion = { clase: string; conf: number; caja: [number, number, number, number] }`;
  - `type Objetivo = 'puerta'|'escalera'|'ascensor'|'banca'|'salida'`;
  - `interface Detector { detectar(cuadro: Cuadro): Promise<Deteccion[]> }`, con `Cuadro = { jpeg: Blob; imagen: ImageData }`;
  - `type Mensaje = { frase: string | null; tono: { pan: number; intervaloMs: number } | null }`.
- Produces: `orientacion.ts`:
  - `direccion(caja): 'a la izquierda'|'al frente'|'a la derecha'`;
  - `cercania(caja): 'cerca'|'a unos pasos'|'lejos'`;
  - `crearGuia(objetivo: Objetivo): { decidir(dets: Deteccion[], ahoraMs: number): Mensaje }`.

  `crearGuia` guarda en su clausura la última frase y cuándo se dijo. Regla de `decidir`:
  1. Descarta las detecciones con `conf < 0.35`.
  2. Si hay un obstáculo `cerca` y `al frente`, la frase es `"<Obstáculo> al frente, cerca."`. Gana sobre el objetivo.
  3. Si no, y el objetivo está a la vista (se toma la detección de mayor `conf`), la frase es `"<Objetivo> <dirección>, <cercanía>."`.
  4. Si no está a la vista y pasaron ≥ 5000 ms desde la última vez que se dijo, la frase es `"No veo <artículo> <objetivo>."`, con el artículo según el objetivo ("el ascensor", "la puerta").
  5. Una frase igual a la anterior dicha hace < 3000 ms se devuelve como `null`.
  6. **Tono:** solo si el objetivo está a la vista. `pan` = `(centro_x − 0.5) * 2`, limitado a `[−1, 1]`. `intervaloMs`: 300 si está cerca, 600 a unos pasos, 1000 lejos.

- [ ] **Step 1: Tests que fallan:**

```ts
const caja = (cx: number, alto: number): Deteccion["caja"] => [cx - 0.05, 0.5 - alto / 2, cx + 0.05, 0.5 + alto / 2];
test("direccion y cercania", () => {
  expect(direccion(caja(0.2, 0.3))).toBe("a la izquierda");
  expect(direccion(caja(0.5, 0.3))).toBe("al frente");
  expect(cercania(caja(0.5, 0.6))).toBe("cerca");
  expect(cercania(caja(0.5, 0.1))).toBe("lejos");
});
test("orienta al objetivo con tono paneado", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: caja(0.8, 0.3) }], 0);
  expect(m.frase).toBe("Ascensor a la derecha, a unos pasos.");
  expect(m.tono!.pan).toBeCloseTo(0.6); expect(m.tono!.intervaloMs).toBe(600);
});
test("obstáculo cerca al frente gana", () => {
  const m = crearGuia("ascensor").decidir([
    { clase: "ascensor", conf: 0.9, caja: caja(0.5, 0.3) },
    { clase: "persona", conf: 0.7, caja: caja(0.5, 0.7) }], 0);
  expect(m.frase).toBe("Persona al frente, cerca.");
});
test("no repite antes de 3 s", () => {
  const g = crearGuia("puerta"); const d = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.3) }];
  expect(g.decidir(d, 0).frase).not.toBeNull();
  expect(g.decidir(d, 2000).frase).toBeNull();
  expect(g.decidir(d, 3100).frase).not.toBeNull();
});
test("objetivo ausente: 'no veo' cada 5 s, sin adivinar con baja confianza", () => {
  const g = crearGuia("ascensor"); const baja = [{ clase: "ascensor", conf: 0.2, caja: caja(0.5, 0.3) }];
  expect(g.decidir(baja, 0).frase).toBe("No veo el ascensor.");
  expect(g.decidir([], 4000).frase).toBeNull();
  expect(g.decidir([], 5100).frase).toBe("No veo el ascensor.");
});
test("nunca da órdenes de movimiento", () => {
  const frases = todasLasFrasesPosibles();   // helper: combina cada clase × dirección × cercanía + "no veo" de cada objetivo
  for (const f of frases) expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue)\b/i);
});
```

- [ ] **Step 2:** `npx vitest run test/guia/orientacion.test.ts` → FAIL. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(guia): lógica de orientación sin órdenes"`.

### Task 3: Detector remoto

**Files:**
- Create: `web/src/guia/detectorRemoto.ts`, `web/test/guia/detectorRemoto.test.ts`

**Interfaces:**
- Consumes: protocolo de Task 1, `Detector` de Task 2.
- Produces: `class DetectorRemoto implements Detector`:
  - `constructor(url: string, opciones?: { timeoutMs?: number /* 1500 */, crearSocket?: (url: string) => WebSocket })`;
  - `detectar(cuadro)`: envía `id + jpeg` y resuelve con las detecciones de la respuesta que trae **ese** id.
    - Rechaza con `Error("timeout")` a los 1500 ms y con `Error("desconectado")` si el socket se cierra o no está abierto.
    - Ignora una respuesta con un id viejo.
    - Si llega `"error": "imagen_invalida"`, resuelve `[]`.
  - `cerrar(): void`.
- Produces: `urlServidor(location: Location, storage: Storage): string | null`. Lee `?servidor=wss://...`, lo guarda en `localStorage` y, si no viene en la URL, usa el guardado.

- [ ] **Step 1: Tests que fallan** (con un `WebSocket` falso inyectado por `crearSocket`):
  - responde con el id correcto → resuelve sus detecciones;
  - llega primero una respuesta con un id anterior y luego la buena → resuelve la buena;
  - no responde → rechaza `timeout` a los 1500 ms (usar `vi.useFakeTimers()`);
  - el socket se cierra con una petición pendiente → rechaza `desconectado`;
  - `urlServidor` con `?servidor=wss://x.trycloudflare.com/ws` lo devuelve y lo guarda; sin parámetro, devuelve el guardado.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(guia): detector remoto por WebSocket"`.

### Task 4: Detector local (ONNX) y cambio a respaldo

**Files:**
- Create: `vision/exportar_onnx.py`, `web/public/modelos/guia.onnx`, `web/public/modelos/clases.json`, `web/src/guia/detectorLocal.ts`, `web/src/guia/hibrido.ts`, `web/test/guia/detectorLocal.test.ts`, `web/test/guia/hibrido.test.ts`

**Interfaces:**
- Produces: `exportar_onnx.py`:
  - Toma YOLOE-26 **n**, fija el vocabulario (mismo código que `Detector`) y exporta con `export(format="onnx", imgsz=320)`, usando la salida de extremo a extremo (sin NMS) de forma `(1, 300, 6)`: `x1, y1, x2, y2` en píxeles de la entrada, `score`, `clase`.
  - Copia el archivo a `web/public/modelos/guia.onnx` y escribe `clases.json`: `{"modelo": "yoloe-26n", "clases": CLASES, "objetivos_disponibles": [...]}`.
  - **Si la exportación de YOLOE falla:** exporta `yolo26n.pt` (COCO) y escribe en `clases.json` el mapeo de índices COCO a las claves presentes (`person→persona, bicycle→bicicleta, car→auto, chair→silla, bench→banca`), con `"objetivos_disponibles": ["banca"]`. La página avisa entonces "En modo sin conexión solo reconozco bancas y obstáculos".
  - Verificar que el `.onnx` pese < 25 MB antes de versionarlo.
- Produces: `parsearSalida(datos: Float32Array, letterbox: { escala: number; padX: number; padY: number; ancho: number; alto: number }, clases: string[], conf = 0.35): Deteccion[]`, función pura que deshace el letterbox y normaliza a `0..1` respecto de la imagen original.
- Produces: `class DetectorLocal implements Detector`:
  - `static async crear(urlModelo = "/modelos/guia.onnx"): Promise<DetectorLocal>`;
  - usa `onnxruntime-web` con `executionProviders: ["webgpu", "wasm"]`;
  - letterbox a 320 con relleno gris 114, entrada RGB/255 en formato NCHW.
- Produces: `class DetectorHibrido implements Detector`:
  - `constructor(remoto: Detector | null, local: () => Promise<Detector>, avisar: (frase: string) => void, opciones?: { sondeoMs?: 2000; exitosParaVolver?: 3 })`;
  - propiedad `modo: 'remoto'|'local'`.
  - **Remoto falla:** si el remoto rechaza, pasa a local, avisa "Modo sin conexión" y responde ese mismo cuadro con el local.
  - **Volver al remoto:** en modo local, cada 2000 ms prueba el remoto con el cuadro actual; tras 3 éxitos seguidos vuelve y avisa "Conexión recuperada".
  - **Sin servidor configurado** (`remoto = null`): empieza en local sin avisar nada.

- [ ] **Step 1:** Correr `vision/.venv/Scripts/python exportar_onnx.py` y anotar en el commit si quedó YOLOE o el respaldo COCO.
- [ ] **Step 2: Tests que fallan:**
  - `detectorLocal.test.ts` (sin cargar el modelo):
    - una salida sintética con una caja `[80,120,240,200]`, score 0.9, clase 2, sobre una imagen original de 640×480 (`escala 0.5`, `padX 0`, `padY 40`) → `{clase:"ascensor", caja:[0.25, 0.333, 0.75, 0.833]}` (±0.01);
    - score 0.2 → se descarta.
  - `hibrido.test.ts` (detectores falsos, `vi.useFakeTimers()`):
    - el remoto responde → `modo === 'remoto'`;
    - el remoto rechaza → el mismo `detectar` devuelve el resultado del local, `modo === 'local'`, y se avisó "Modo sin conexión" una sola vez;
    - con el remoto sano otra vez, tras 3 sondeos exitosos (6 s) → `modo === 'remoto'` y se avisó "Conexión recuperada";
    - 2 éxitos y 1 fallo → sigue en local;
    - `remoto = null` → local sin aviso.
- [ ] **Step 3:** Correr → FAIL. **Step 4:** Implementar. **Step 5:** → PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat(guia): detector local ONNX y respaldo automático"`.

### Task 5: Pantalla de la guía (cámara, voz y tono)

**Files:**
- Create: `web/guia.html`, `web/src/guia/audio.ts`, `web/src/guia/camara.ts`, `web/src/guia/guia.ts`, `web/test/guia/a11y.test.ts`
- Modify: `web/vite.config.ts` (agregar `guia.html` a `build.rollupOptions.input`; crearlo si no existe)

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `audio.ts`:
  - `crearVoz(): { decir(frase: string): void; voz: string }`.
    - Elige la primera voz de `speechSynthesis.getVoices()` con `lang` que empiece con `es-CL`, si no con `es`, y si no, la primera disponible; `voz` queda con su nombre.
    - `decir` cancela la frase en curso si la nueva es de un obstáculo; si no, la encola.
  - `crearTono(): { actualizar(t: Mensaje["tono"]): void; detener(): void }`: oscilador de 880 Hz, pulsos de 80 ms, `StereoPannerNode`; con `null` deja de sonar.
- Produces: `camara.ts`:
  - `abrirCamara(video: HTMLVideoElement): Promise<void>` con `facingMode: "environment"`;
  - `capturar(video): Promise<Cuadro>` (JPEG de 640 px de ancho y `ImageData` de 320 px);
  - `mantenerPantalla(): Promise<() => void>` (Wake Lock; si no existe la API, no hace nada).
- Produces: `pantallaGuia(raiz: HTMLElement, deps: { detector: Detector; voz; tono; camara })`. Recibe las dependencias para poder probarla con falsos.
  - **Controles:**
    - 5 botones de objetivo (`aria-pressed`);
    - un botón grande "Empezar guía" / "Pausar guía";
    - una región `aria-live="assertive"` que repite cada frase dicha;
    - un enlace "Pedir ayuda a un voluntario" a `red.html` (§8).
  - **Ciclo principal:** capturar → `detector.detectar` → `guia.decidir` → voz y tono. Hay una sola captura en vuelo; la siguiente empieza al terminar la anterior.
  - **Texto de inicio, que se lee al empezar:** "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. Lleva el celular al pecho con la cámara hacia adelante."
  - **Errores, que van a la región `aria-live`:**
    - permiso de cámara denegado → "Necesito permiso para usar la cámara. Actívalo en el navegador y vuelve a intentar.";
    - sin cámara → "Este dispositivo no tiene cámara disponible.";
    - si la voz elegida no es en español → "No encontré una voz en español; usaré <voz>."

- [ ] **Step 1: Tests que fallan** — `a11y.test.ts` (jsdom, dependencias falsas):
  - la pantalla sin violaciones de axe;
  - el botón grande tiene nombre `"Empezar guía"`;
  - al apretar "Ascensor" queda `aria-pressed="true"` y los demás `"false"`;
  - `abrirCamara` falso que rechaza con `NotAllowedError` → la región `aria-live` contiene "Necesito permiso para usar la cámara";
  - detector falso que devuelve un ascensor a la derecha → tras un ciclo, `voz.decir` fue llamada con `"Ascensor a la derecha, a unos pasos."` y la región `aria-live` muestra lo mismo;
  - voz falsa con `voz = "Samantha"` (inglés) → aviso de voz no española.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5: Prueba en el celular:**
  1. `npx vite --host` y el túnel de Task 1 abiertos; en el celular, abrir `https://<túnel-o-pages>/guia.html?servidor=wss://<túnel>/ws`. La cámara exige HTTPS: si el notebook sirve la página por la red local, usar también `cloudflared` para el puerto de Vite, o el despliegue de Pages.
  2. Elegir "Puerta", apuntar a una puerta: se oye la frase y el tono del lado correcto.
  3. Apagar el servidor: en ≤ 2 s se dice "Modo sin conexión" y la guía sigue.
  4. Prender el servidor: "Conexión recuperada".
  5. Repetir con TalkBack o VoiceOver encendido.
- [ ] **Step 6: Commit** — `git commit -m "feat(guia): pantalla con cámara, voz y tono"`.

### Task 6: Prueba en la UDD y guion de la demo

**Files:**
- Modify: `vision/vocabulario.py` (solo los textos en inglés, si hace falta), `README.md` (sección "Guía por cámara")

- [ ] **Step 1: Prueba de reconocimiento en el lugar.** Con la guía corriendo contra el notebook, caminar la ruta de la demo (de la entrada al ascensor) y anotar en una tabla del PR: objetivo, si lo reconoce (sí/a veces/no), distancia a la que aparece, falsos positivos. Repetir en modo local.
- [ ] **Step 2: Ajustar el vocabulario** si "elevator door" o "stairs" no funcionan. Probar con el detector real (`pytest -m modelo` más fotos tomadas en la UDD; **no se versionan**) variantes como "elevator", "metal sliding door", "staircase". Cambiar solo el texto en inglés, nunca la clave en español ni el orden. Volver a exportar el ONNX (Task 4, Step 1).
- [ ] **Step 3: Ensayo de la demo** (spec §3, tercera parte):
  1. Una persona con los ojos vendados, el celular al pecho y auriculares, elige "Ascensor" y llega.
  2. A mitad de camino se apaga el servidor: sigue en modo sin conexión.

  Anotar en el PR el tiempo total, la latencia media (`ms` de las respuestas) y las imágenes por segundo en cada modo.
- [ ] **Step 4:** Escribir la sección del README:
  - cómo levantar el servidor y el túnel;
  - la URL con `?servidor=`;
  - el aviso de que Rovalia describe y no ordena;
  - la licencia AGPL-3.0 de Ultralytics.
- [ ] **Step 5: Commit** — `git commit -m "docs(guia): prueba en la UDD y guion de demo"` y push.

## Si falta tiempo

Orden: Tasks 1, 2, 3 y 5 con el detector remoto solo (la guía con el notebook es núcleo); después Task 6 Steps 1 a 3; después Task 4 (respaldo local). Si no se alcanza Task 4, la demo omite apagar el notebook.
