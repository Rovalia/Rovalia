# Guía por cámara: "algo tapa la cámara" — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando algo tapa la cámara (p. ej. una puerta casi cerrada a centímetros), la guía pita continuo, dice una vez "Algo muy cerca al frente." y no dice "Pasaste la puerta.".

**Architecture:** El modelo del celular suma el prototipo "pared" (ensamble "a wall" y "a wooden wall panel"), que es una *superficie*: no se anuncia nunca por sí sola. `orientacion.ts` decide en cada cuadro si "algo tapa la cámara": una pared que cubre ≥ 80 % del ancho y del alto, con confianza ≥ 0,4 y sin otras detecciones salvo la puerta, confirmada en 2 de 3 cuadros.

**Tech Stack:** Python 3.10 (ultralytics YOLOE, onnxruntime, pytest) en `vision/`; TypeScript + Vitest en `web/`.

**Spec:** `docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md` §2.7.

---

## Contexto

- **Repo:** worktree `C:\Dev\Rovalia-guia-camara`, rama `guia-camara`. Usar Git Bash.
- **Python:** `vision/.venv/Scripts/python.exe`, Python 3.10. El lanzador `py` está roto en esta máquina. Tests: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python.exe -m pytest -q`.
- **Web:**
  - Tests: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run --exclude test/guia/a11y.test.ts`. `a11y.test.ts` no corre con el Node 22.14 de este notebook; se verifica con tipos.
  - Tipos: `npx tsc --noEmit -p .`. Línea base: 117 tests.
- **Convenciones:**
  - Código, comentarios, tests y commits en español. Los commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Ninguna frase da órdenes.
  - **No hacer push.**
- **Índices del ONNX:** el modelo del celular asigna **una sola clase por caja**. Las entradas nuevas del vocabulario van **al final**, para no mover los índices.
- **Capturas para medir:**
  - `C:\Users\OSCARL~1\AppData\Local\Temp\claude\s\858906207634\scratchpad\cap_puerta_cerrada.jpg`: la puerta casi cerrada; debe dar "tapa".
  - `C:\Users\OSCARL~1\AppData\Local\Temp\claude\s\769823381225\scratchpad\cuadros_puerta\f001.jpg` … `f039.jpg`: una sala con paredes de madera; no deben dar "tapa".
  - `…\769823381225\scratchpad\cap_mesa.jpg` y `cap_vidrio.jpg`: tampoco deben dar "tapa".
- **Script de referencia:** `…\769823381225\scratchpad\medir_onnx.py` corre el ONNX con el mismo letterbox de la página.

---

### Task 1: Prototipo "pared" en el vocabulario y en el modelo del celular

**Files:** `vision/vocabulario.py`, `vision/tests/test_vocabulario.py`, `web/public/modelos/guia.onnx`, `web/public/modelos/clases.json`, `web/src/guia/tipos.ts`, `web/test/guia/vocabulario.test.ts`.

- [ ] **Step 1: Tests de Python.** En `vision/tests/test_vocabulario.py`:

```python
from vocabulario import CLASES, OBJETIVOS, OBSTACULOS, SUPERFICIES, VOCABULARIO
```

- `test_prototipos_nuevos_al_final`: largo **18** y, al final de la lista esperada, `("a wall", "pared")`.
- `test_toda_clave_es_objetivo_u_obstaculo` pasa a:

```python
def test_toda_clave_es_objetivo_obstaculo_o_superficie():
    assert set(CLASES) == OBJETIVOS | OBSTACULOS | SUPERFICIES
```

- Agregar:

```python
def test_superficies_aparte():
    assert SUPERFICIES == frozenset({"pared"})
    assert not (SUPERFICIES & (OBJETIVOS | OBSTACULOS))


def test_pared_con_ensamble_y_umbral_propio():
    from vocabulario import DESCRIPCIONES, conf_minima

    assert DESCRIPCIONES["a wall"] == ["a wall", "a wooden wall panel"]
    assert conf_minima("pared") == 0.4
```

Run: `.venv/Scripts/python.exe -m pytest -q tests/test_vocabulario.py`. Expected: FAIL.

- [ ] **Step 2: `vision/vocabulario.py`**
  - Agregar al final de `VOCABULARIO`, con un comentario: `("a wall", "pared"),  # superficie: solo para "algo tapa la cámara" (2026-12-06)`.
  - Agregar:

```python
# Superficies: no se anuncian por sí solas; la página las usa para saber si algo tapa la cámara.
SUPERFICIES: frozenset[str] = frozenset({"pared"})
```

  - En `DESCRIPCIONES`: `"a wall": ["a wall", "a wooden wall panel"],`.
  - En `CONF_POR_CLASE`: `{"puerta": 0.15, "pared": 0.4}`, con una línea de comentario sobre por qué 0,4: la puerta pegada da 0,45 y las paredes lejanas, 0,25–0,32.

Run: pytest completo de `vision/`. Expected: PASS, salvo `test_clases_json_de_la_pagina_coincide_con_vocabulario`, que pasa después del Step 3.

- [ ] **Step 3: Exportar el modelo del celular**

Run: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python.exe exportar_onnx.py`.
Expected:
- dice "Listo";
- `web/public/modelos/clases.json` tiene 18 clases, con `"pared"` al final;
- la salida es `[1, 1000, 38]` o similar, y pesa ~11 MB.

Luego el pytest completo de `vision/` debe dar PASS.

- [ ] **Step 4: Medir con el ONNX (puerta de calidad)**

Escribir un script de medición en el scratchpad `C:\Users\OSCARL~1\AppData\Local\Temp\claude\s\858906207634\scratchpad\`, nunca en el repo, partiendo de `medir_onnx.py`. Para cada imagen calcula:
- (a) la mayor confianza de "pared" con caja ≥ 80 % de ancho y alto (coordenadas del letterbox llevadas a la imagen original, como `parsearSalida`);
- (b) si hay otra detección, que no sea pared ni puerta, sobre su umbral (0,35; puerta 0,15);
- (c) **tapa** = (a) ≥ 0,4 y no (b).

Correrlo sobre las capturas de "Contexto".

**Criterio:** `cap_puerta_cerrada.jpg` da tapa, y ninguna de las otras 41 imágenes da tapa. **Si no se cumple, NO seguir:** reportar la tabla (a)/(b) por imagen como DONE_WITH_CONCERNS, para decidir el umbral.

- [ ] **Step 5: La página conoce "pared".**
  - En `web/src/guia/tipos.ts`, después de `OBSTACULOS`:

```ts
/** Superficies: no se anuncian por sí solas; sirven para saber si algo tapa la cámara. */
export const SUPERFICIES: readonly string[] = ["pared"];
```

  - `CONF_POR_CLASE` queda `{ puerta: 0.15, pared: 0.4 }`, con el mismo comentario que en Python.
  - En `web/test/guia/vocabulario.test.ts`, `conocidas` incluye `...SUPERFICIES`, y el título dice "un objetivo, un obstáculo o una superficie".

Run: tests web y `tsc`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add vision/vocabulario.py vision/tests/test_vocabulario.py web/public/modelos web/src/guia/tipos.ts web/test/guia/vocabulario.test.ts
git commit -m "Guía: prototipo 'pared' para saber cuándo algo tapa la cámara

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: "Algo muy cerca al frente.", pitido continuo y sin falso "Pasaste"

**Files:** `web/src/guia/orientacion.ts`, `web/test/guia/orientacion.test.ts`.

**Reglas** (spec §2.7):
- **Función pura exportada:** `tapaLaCamara(dets)`. Las detecciones bajo `confMinima` no cuentan. Hay una de `SUPERFICIES` con ancho ≥ `TAPA_MIN` (0,8) y alto ≥ `TAPA_MIN`, y todas las demás son de `SUPERFICIES` o `"puerta"`.
- **Confirmación:** cuenta si fue verdad en `CONFIRMAR_EN` (2) de los últimos `VENTANA` (3) cuadros. Se guarda una ventana propia `tapas: boolean[]` en `crearGuia`.
- **Las superficies se ignoran en todo lo demás:** se saltan en el armado de `mejores`, así que nunca son claves, ni nuevas, ni del camino.
- **Mientras tapa (confirmado):**
  - `sinCamino = 0` y `tono = { pan: 0, intervaloMs: 0 }`, aunque haya otros obstáculos.
  - Cuando deja de tapar, el tono sigue la regla de siempre: lo manda el camino, o se mantiene 1 cuadro y se apaga al 2.º.
  - `armado = false` y `pasoPendienteDesde = null`: se aplica después del bloque de la puerta.
- **Frase:**
  - `FRASE_TAPA = "Algo muy cerca al frente."`, urgente, con la **máxima prioridad**: antes que "en el camino" urgente. No espera el hueco.
  - Se dice una vez por episodio. Estado: `tapaAnunciada` y `ultimaTapaEn`. En cada cuadro con tapa confirmada, si `ahoraMs - ultimaTapaEn >= OLVIDO_MS`, entonces `tapaAnunciada = false`; luego `ultimaTapaEn = ahoraMs`.
  - Al decirla:
    - `tapaAnunciada = true`;
    - `ultimaFraseEn = ultimaUrgenteEn = ahoraMs`;
    - `altoUltimaUrgente = 1` y `claveUltimaUrgente = ""`, para que ninguna urgente la corte antes del hueco.
- **Frases posibles:** `todasLasFrasesPosibles()` incluye `FRASE_TAPA`.

- [ ] **Step 1: Tests (fallan).** En `orientacion.test.ts`, importar `tapaLaCamara` y agregar:

```ts
const pared = (ancho: number, alto: number, conf = 0.45): Deteccion => ({
  clase: "pared",
  conf,
  caja: [0.5 - ancho / 2, 0.5 - alto / 2, 0.5 + ancho / 2, 0.5 + alto / 2],
});
const tapada = [pared(1, 1)];

test("tapa la cámara: una pared que cubre casi toda la imagen, sin otras cosas salvo la puerta", () => {
  expect(tapaLaCamara(tapada)).toBe(true);
  expect(tapaLaCamara([pared(1, 1), det("puerta", 0.2, 1, 0.2)])).toBe(true);
  expect(tapaLaCamara([pared(0.7, 1)])).toBe(false); // no cubre el 80 % del ancho
  expect(tapaLaCamara([pared(1, 1, 0.3)])).toBe(false); // bajo su umbral (0,4)
  expect(tapaLaCamara([pared(1, 1), det("persona", 0.8, 0.5)])).toBe(false); // se ven otras cosas: pared lejana
  expect(tapaLaCamara([pared(1, 1), det("persona", 0.8, 0.5, 0.2)])).toBe(true); // una persona bajo su umbral no cuenta
});

test("una pared nunca se anuncia por sí sola", () => {
  const dichas = correr(crearGuia(), veces(10, [pared(1, 0.6)]));
  expect(dichas).toEqual([]);
});

test("algo tapa la cámara: tras 2 cuadros dice una vez 'Algo muy cerca al frente.' y pita continuo", () => {
  const g = crearGuia();
  const m0 = g.decidir(tapada, 0);
  expect(m0.frase).toBeNull();
  const m1 = g.decidir(tapada, 250);
  expect(m1).toEqual({ frase: "Algo muy cerca al frente.", urgente: true, tono: { pan: 0, intervaloMs: 0 } });
  const resto = correr(g, veces(10, tapada), 500);
  expect(resto).toEqual([]);
});

test("un solo cuadro tapado no cuenta", () => {
  const t = tonos(crearGuia(), [tapada, nada, nada]);
  expect(t).toEqual([null, null, null]);
});

test("se vuelve a decir solo tras 2 s sin tapar", () => {
  const dichas = correr(crearGuia(), [tapada, tapada, ...veces(9, nada), tapada, tapada]);
  expect(dichas.map((x) => [x.t, x.frase])).toEqual([
    [250, "Algo muy cerca al frente."],
    [3000, "Algo muy cerca al frente."],
  ]);
});

test("puerta casi cerrada: al acercarse la tapa y no dice 'Pasaste la puerta.'", () => {
  const puerta = [det("puerta", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puerta, puerta, ...veces(12, tapada), ...veces(12, nada)]);
  expect(frases(dichas)).toEqual(["Puerta al frente, cerca.", "Algo muy cerca al frente."]);
});

test("cruzar una puerta abierta sigue diciendo 'Pasaste la puerta.'", () => {
  const puerta = [det("puerta", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puerta, puerta, ...veces(12, nada)]);
  expect(frases(dichas)).toContain("Pasaste la puerta.");
});
```

En "nunca da órdenes", agregar `expect(todas).toContain("Algo muy cerca al frente.");`.

**Los tiempos de los tests se calculan a mano.** Antes de cambiarlos, rastrear cuadro por cuadro. Si una regla de arriba los contradice, reportarlo; no aflojar el test por cuenta propia.

Run: `npx vitest run test/guia/orientacion.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implementar en `orientacion.ts`** según las reglas. Importar `SUPERFICIES` desde `./tipos`. Constantes exportadas, con comentario:
  - `TAPA_MIN = 0.8`;
  - `FRASE_TAPA = "Algo muy cerca al frente."`.

Agregar `ancho(caja)` junto a `alto`.

- [ ] **Step 3:** Tests web completos y `tsc`. Expected: PASS. Los 117 anteriores siguen pasando.

- [ ] **Step 4: Commit**

```bash
git add web/src/guia/orientacion.ts web/test/guia/orientacion.test.ts
git commit -m "Orientación: si algo tapa la cámara, pitido continuo y 'Algo muy cerca al frente.'; sin falso 'Pasaste'

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Build y publicación (la hace el controlador)

- `npm run build`. Ningún archivo de `dist/` puede pasar de 24 MB.
- `npx wrangler@4 pages deploy dist --project-name rovalia-guia --branch main --commit-dirty=true`.
- Comprobar que `https://rovalia-guia.pages.dev/modelos/clases.json` tiene 18 clases.
