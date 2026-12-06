# Guía por cámara: obstáculos, puerta de vidrio y "pasaste la puerta" — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la guía del celular reconozca la puerta de vidrio y nuevos obstáculos (mesa, mostrador, macetero, columna), diga "Pasaste la puerta." y use solo el modelo del celular.

**Architecture:** El vocabulario de YOLOE pasa a admitir varias clases del modelo con la misma clave en español ("prototipos"), agregadas al final para no mover índices; se regenera el ONNX del celular. La regla de "pasaste la puerta" vive en `orientacion.ts` (funciones puras). El detector remoto queda solo para desarrollo con `?servidor=` en la URL, sin guardarse.

**Tech Stack:** Python 3.10 + Ultralytics (YOLOE-26) + pytest en `vision/`; TypeScript + Vite + Vitest + onnxruntime-web en `web/`.

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-guia-camara-mejoras-design.md`

**Entorno (este notebook):** worktree `C:\Dev\Rovalia-guia-camara`, venv en `vision/.venv` (Python 3.10). Desde Git Bash: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python -m pytest -q` y `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run`.

---

## Archivos

| Archivo | Qué cambia |
|---|---|
| `vision/vocabulario.py` | 6 entradas nuevas al final de `VOCABULARIO`; `OBSTACULOS` suma 4 claves |
| `vision/tests/test_vocabulario.py` | El largo pasa de 11 a 17; las 11 primeras no cambian; toda clave es objetivo u obstáculo |
| `vision/exportar_onnx.py` | `objetivos_disponibles` sin repetidos |
| `web/public/modelos/guia.onnx`, `clases.json` | Regenerados |
| `web/src/guia/tipos.ts` | `OBSTACULOS` suma 4 claves |
| `web/src/guia/orientacion.ts` | Regla "Pasaste la puerta." y su frase en `todasLasFrasesPosibles` |
| `web/test/guia/orientacion.test.ts` | Tests de obstáculos nuevos y del paso por la puerta |
| `web/src/guia/detectorRemoto.ts` | `urlServidor` solo lee `?servidor=` y borra lo guardado |
| `web/test/guia/detectorRemoto.test.ts` | Tests de `urlServidor` reescritos |
| `README.md` | Solo celular; vocabulario nuevo |

---

### Task 1: Vocabulario con prototipos (Python)

**Files:**
- Modify: `vision/vocabulario.py` (lista `VOCABULARIO` y `OBSTACULOS`)
- Test: `vision/tests/test_vocabulario.py`

- [ ] **Step 1: Escribir los tests que fallan**

En `vision/tests/test_vocabulario.py`, reemplazar `test_once_clases` por:

```python
ORIGINALES = [
    "puerta", "escalera", "ascensor", "banca", "salida",
    "persona", "bicicleta", "silla", "auto", "basurero", "poste",
]


def test_las_11_originales_no_cambian_de_lugar():
    # El índice de cada clase es el índice del modelo ONNX: lo nuevo va al final.
    assert CLASES[:11] == ORIGINALES


def test_prototipos_nuevos_al_final():
    assert len(VOCABULARIO) == 17
    assert VOCABULARIO[11:] == [
        ("a photo of a glass door", "puerta"),
        ("a table", "mesa"),
        ("a table covered with a black cloth", "mesa"),
        ("a counter", "mostrador"),
        ("a flower pot", "macetero"),
        ("a pillar", "columna"),
    ]


def test_toda_clave_es_objetivo_u_obstaculo():
    assert set(CLASES) == OBJETIVOS | OBSTACULOS


def test_nombres_en_ingles_sin_repetir():
    from vocabulario import NOMBRES_EN

    assert len(NOMBRES_EN) == len(set(NOMBRES_EN)) == len(CLASES)
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python -m pytest tests/test_vocabulario.py -q`
Expected: FAIL en `test_prototipos_nuevos_al_final` (`len(VOCABULARIO)` es 11). Los otros tres ya pasan con el vocabulario actual; quedan como protección para el Step 3.

- [ ] **Step 3: Implementar**

En `vision/vocabulario.py`, agregar al final de `VOCABULARIO` (después de `("pole", "poste"),`):

```python
    # Prototipos nuevos (2026-12-05): van al final para no mover los índices del ONNX.
    # Una clave puede repetirse: el modelo evalúa cada texto por separado y la guía
    # los anuncia con el mismo nombre.
    ("a photo of a glass door", "puerta"),
    ("a table", "mesa"),
    ("a table covered with a black cloth", "mesa"),
    ("a counter", "mostrador"),
    ("a flower pot", "macetero"),
    ("a pillar", "columna"),
```

Y cambiar `OBSTACULOS` por:

```python
OBSTACULOS: frozenset[str] = frozenset(
    {"persona", "bicicleta", "silla", "auto", "basurero", "poste", "mesa", "mostrador", "macetero", "columna"}
)
```

Actualizar el docstring del módulo: reemplazar "Para ajustar el reconocimiento se cambia solo el texto en inglés." por "Para ajustar el reconocimiento se cambia el texto en inglés o se agrega un prototipo al final."

- [ ] **Step 4: Correr todos los tests de vision**

Run: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python -m pytest -q`
Expected: PASS (todos). `test_detector.py` sigue pasando: el umbral de la puerta (0,15) vale para cualquier clase del modelo cuya clave sea `puerta`, porque `Detector.umbral` mira la clave.

- [ ] **Step 5: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add vision/vocabulario.py vision/tests/test_vocabulario.py
git commit -m "Guía: prototipos nuevos (puerta de vidrio, mesa, mostrador, macetero, columna)"
```

---

### Task 2: Exportar el ONNX del celular y medirlo

**Files:**
- Modify: `vision/exportar_onnx.py` (función `exportar_yoloe`)
- Regenera: `web/public/modelos/guia.onnx`, `web/public/modelos/clases.json`

- [ ] **Step 1: Objetivos sin repetidos**

En `vision/exportar_onnx.py`, dentro de `exportar_yoloe`, cambiar:

```python
        "objetivos_disponibles": [c for c in CLASES if c in OBJETIVOS],
```

por:

```python
        # CLASES puede repetir una clave (varios prototipos): sin repetidos y en orden.
        "objetivos_disponibles": list(dict.fromkeys(c for c in CLASES if c in OBJETIVOS)),
```

- [ ] **Step 2: Exportar**

Run: `cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python exportar_onnx.py`
Expected: termina con `Listo: ...guia.onnx y clases.json`, ~11 MB, salida `output0` de forma `[1, 1000, 38]` (o `[1, 300, 38]`; la página recorre todas las filas).

- [ ] **Step 3: Revisar `clases.json`**

Run: `cat /c/Dev/Rovalia-guia-camara/web/public/modelos/clases.json`
Expected: `"clases"` con 17 entradas (las 11 originales y después `puerta, mesa, mesa, mostrador, macetero, columna`) y `"objetivos_disponibles": ["puerta", "escalera", "ascensor", "banca", "salida"]`.

- [ ] **Step 4: Medir el ONNX con las capturas del celular y los cuadros de la puerta**

Crear `C:/Users/OSCARL~1/AppData/Local/Temp/claude/s/769823381225/scratchpad/medir_onnx.py`:

```python
"""Máximo puntaje por clave del ONNX del celular en cada imagen (letterbox 320, como la página)."""
import glob
import json
import sys

import numpy as np
import onnxruntime as ort
from PIL import Image

modelo, clases_json, *carpetas = sys.argv[1:]
clases = json.load(open(clases_json, encoding="utf-8"))["clases"]
s = ort.InferenceSession(modelo, providers=["CPUExecutionProvider"])
for carpeta in carpetas:
    for p in sorted(glob.glob(carpeta)):
        im = Image.open(p).convert("RGB")
        w, h = im.size
        e = min(320 / w, 320 / h)
        nw, nh = round(w * e), round(h * e)
        lienzo = Image.new("RGB", (320, 320), (114, 114, 114))
        lienzo.paste(im.resize((nw, nh)), ((320 - nw) // 2, (320 - nh) // 2))
        x = (np.asarray(lienzo, dtype=np.float32) / 255).transpose(2, 0, 1)[None]
        out = s.run(None, {s.get_inputs()[0].name: x})[0][0]
        mejor = {}
        for fila in out:
            k = clases[int(round(fila[5]))]
            mejor[k] = max(mejor.get(k, 0.0), float(fila[4]))
        top = {k: round(v, 2) for k, v in sorted(mejor.items(), key=lambda kv: -kv[1]) if v >= 0.1}
        print(p.replace("\\", "/").split("/")[-1], top)
```

Run:
```bash
S="C:/Users/OSCARL~1/AppData/Local/Temp/claude/s/769823381225/scratchpad"
cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python $S/medir_onnx.py ../web/public/modelos/guia.onnx ../web/public/modelos/clases.json "$S/cap_*.jpg" "$S/solo_puerta/*.jpg"
```
Expected: `cap_vidrio.jpg` con `puerta` ≥ 0,15; `cap_mesa.jpg` con `mesa` ≥ 0,35; en `f035`–`f039` la `puerta` ≥ 0,15 en al menos 3 de 5. Si `cap_vidrio` queda bajo 0,15, anotarlo en el resumen final (no bajar el umbral sin hablarlo).

- [ ] **Step 5: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add vision/exportar_onnx.py web/public/modelos/guia.onnx web/public/modelos/clases.json
git commit -m "Guía: regenerar el modelo del celular con los prototipos nuevos"
```

---

### Task 3: Obstáculos nuevos en la página

**Files:**
- Modify: `web/src/guia/tipos.ts` (constante `OBSTACULOS`)
- Test: `web/test/guia/orientacion.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Agregar al final de `web/test/guia/orientacion.test.ts`:

```ts
test("obstáculos nuevos: mesa, mostrador, macetero y columna cerca al frente", () => {
  for (const clase of ["mesa", "mostrador", "macetero", "columna"]) {
    const m = crearGuia("puerta").decidir([{ clase, conf: 0.8, caja: caja(0.5, 0.7) }], 0);
    expect(m.urgente).toBe(true);
    expect(m.frase).toBe(`${clase[0].toUpperCase()}${clase.slice(1)} al frente, cerca.`);
  }
});
```

- [ ] **Step 2: Correr y ver que falla**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run test/guia/orientacion.test.ts`
Expected: FAIL en "obstáculos nuevos" (`urgente` es `false`).

- [ ] **Step 3: Implementar**

En `web/src/guia/tipos.ts`, reemplazar la línea de `OBSTACULOS` por:

```ts
export const OBSTACULOS: readonly string[] = [
  "persona",
  "bicicleta",
  "silla",
  "auto",
  "basurero",
  "poste",
  "mesa",
  "mostrador",
  "macetero",
  "columna",
];
```

- [ ] **Step 4: Correr los tests de la web**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run`
Expected: PASS (todos, incluido el test de que ninguna frase da órdenes).

- [ ] **Step 5: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add web/src/guia/tipos.ts web/test/guia/orientacion.test.ts
git commit -m "Guía: avisar de mesas, mostradores, maceteros y columnas"
```

---

### Task 4: "Pasaste la puerta."

**Files:**
- Modify: `web/src/guia/orientacion.ts` (`crearGuia` y `todasLasFrasesPosibles`)
- Test: `web/test/guia/orientacion.test.ts`

Regla (spec §3.2): buscando la puerta, si la puerta confirmada estuvo `cerca` y `al frente`, y después no se ve en 4 cuadros seguidos, y el primero de esos cuadros llegó a lo más 2 s después de la última vez cerca y al frente, se dice una vez "Pasaste la puerta.". No es urgente: si el hueco mínimo entre frases (1,5 s) la bloquea, queda pendiente hasta 3 s. Durante 5 s después de decirla no se dice "No veo la puerta.".

- [ ] **Step 1: Escribir los tests que fallan**

Agregar al final de `web/test/guia/orientacion.test.ts`:

```ts
/** Corre la guía cuadro a cuadro (cada 250 ms desde `desde`) y devuelve las frases dichas con su tiempo. */
function correr(g: ReturnType<typeof crearGuia>, cuadros: Deteccion[][], desde = 0) {
  return cuadros
    .map((dets, i) => ({ t: desde + i * 250, frase: g.decidir(dets, desde + i * 250).frase }))
    .filter((x) => x.frase !== null);
}
const puertaCercaFrente: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.7) }];
const nada: Deteccion[] = [];

test("dice 'Pasaste la puerta.' una vez tras tenerla cerca al frente y dejar de verla", () => {
  const g = crearGuia("puerta");
  const dichas = correr(g, [puertaCercaFrente, ...Array(12).fill(nada)]);
  expect(dichas[0]).toEqual({ t: 0, frase: "Puerta al frente, cerca." });
  const pasos = dichas.filter((x) => x.frase === "Pasaste la puerta.");
  expect(pasos).toHaveLength(1);
  // 4 cuadros sin puerta (hasta t=1000) y el hueco de 1,5 s desde la última frase: se dice a los 1500 ms.
  expect(pasos[0].t).toBe(1500);
});

test("después de 'Pasaste la puerta.' no dice 'No veo la puerta.' por 5 s", () => {
  const g = crearGuia("puerta");
  const dichas = correr(g, [puertaCercaFrente, ...Array(30).fill(nada)]);
  const noVeo = dichas.filter((x) => x.frase === "No veo la puerta.");
  expect(noVeo.length).toBeGreaterThan(0);
  expect(noVeo[0].t).toBeGreaterThanOrEqual(1500 + 5000);
});

test("no dice 'Pasaste' si la puerta nunca estuvo cerca al frente", () => {
  const g = crearGuia("puerta");
  const aUnosPasos: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.3) }];
  const dichas = correr(g, [aUnosPasos, aUnosPasos, ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("no dice 'Pasaste' si deja de verla más de 2 s después de tenerla cerca", () => {
  const g = crearGuia("puerta");
  const lejos: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.1) }];
  // cerca al frente en t=0; después se ve lejos 2,25 s (9 cuadros); recién ahí desaparece.
  const dichas = correr(g, [puertaCercaFrente, ...Array(9).fill(lejos), ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("solo buscando la puerta", () => {
  const g = crearGuia("ascensor");
  const dichas = correr(g, [puertaCercaFrente, ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("'Pasaste la puerta.' está entre las frases posibles", () => {
  expect(todasLasFrasesPosibles()).toContain("Pasaste la puerta.");
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run test/guia/orientacion.test.ts`
Expected: FAIL en "dice 'Pasaste la puerta.'…", "después de 'Pasaste'…" y "está entre las frases posibles"; los otros tres pasan ya (todavía no existe la frase).

- [ ] **Step 3: Implementar**

En `web/src/guia/orientacion.ts`:

a) Después de `export const HUECO_MINIMO_MS = 1500;` agregar:

```ts
/** "Pasaste la puerta.": cuadros seguidos sin verla, plazo desde la última vez cerca y al frente, etc. */
export const FRASE_PASASTE = "Pasaste la puerta.";
export const CUADROS_SIN_PUERTA = 4;
export const PASO_PLAZO_MS = 2000;
export const PASO_PENDIENTE_MS = 3000;
export const SILENCIO_NO_VEO_TRAS_PASO_MS = 5000;
```

b) En `crearGuia`, después de `const vistos: boolean[] = [];` agregar el estado:

```ts
  // Paso por la puerta (solo cuando el objetivo es "puerta").
  let puertaCercaEn = -Infinity; // última vez confirmada cerca y al frente
  let armado = false; // estuvo cerca y al frente y todavía no se dijo "Pasaste"
  let sinPuerta = 0; // cuadros seguidos sin verla
  let desaparecioEn = -Infinity; // primer cuadro de la racha sin verla
  let pasoPendienteDesde: number | null = null;
  let pasoDichoEn = -Infinity;
```

c) En `decidir`, justo después del bloque `if (objetivoVisto) { … } else { dir.olvidar(); cerc.olvidar(); }`, agregar:

```ts
      if (objetivo === "puerta") {
        if (objetivoVisto) {
          sinPuerta = 0;
          if (cercania(objetivoVisto.caja) === "cerca" && direccion(objetivoVisto.caja) === "al frente") {
            puertaCercaEn = ahoraMs;
            armado = true;
          }
        } else {
          if (sinPuerta === 0) desaparecioEn = ahoraMs;
          sinPuerta++;
          if (armado && sinPuerta >= CUADROS_SIN_PUERTA && desaparecioEn - puertaCercaEn <= PASO_PLAZO_MS) {
            armado = false;
            pasoPendienteDesde = ahoraMs;
          }
        }
        if (pasoPendienteDesde !== null && ahoraMs - pasoPendienteDesde > PASO_PENDIENTE_MS) {
          pasoPendienteDesde = null;
        }
      }
```

d) Reemplazar la elección de la frase:

```ts
      } else if (!objetivoVisto && ahoraMs - ultimoNoVeo >= NO_VEO_CADA_MS) {
        frase = fraseNoVeo(objetivo);
        esNoVeo = true;
      }
```

por:

```ts
      } else if (pasoPendienteDesde !== null) {
        frase = FRASE_PASASTE;
      } else if (
        !objetivoVisto &&
        ahoraMs - ultimoNoVeo >= NO_VEO_CADA_MS &&
        ahoraMs - pasoDichoEn >= SILENCIO_NO_VEO_TRAS_PASO_MS
      ) {
        frase = fraseNoVeo(objetivo);
        esNoVeo = true;
      }
```

e) En el bloque final que registra la frase dicha:

```ts
      if (frase !== null) {
        ultimaFrase = frase;
        ultimaVez = ahoraMs;
        if (esNoVeo) ultimoNoVeo = ahoraMs;
      }
```

agregar dentro del `if`:

```ts
        if (frase === FRASE_PASASTE) {
          pasoPendienteDesde = null;
          pasoDichoEn = ahoraMs;
        }
```

f) En `todasLasFrasesPosibles`, antes de `return frases;`, agregar:

```ts
  frases.push(FRASE_PASASTE);
```

- [ ] **Step 4: Correr los tests de la web y tsc**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run && npx tsc --noEmit && echo TSC-OK`
Expected: PASS (todos) y `TSC-OK`.

- [ ] **Step 5: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add web/src/guia/orientacion.ts web/test/guia/orientacion.test.ts
git commit -m "Guía: decir 'Pasaste la puerta.' al cruzarla"
```

---

### Task 5: El celular como único detector

**Files:**
- Modify: `web/src/guia/detectorRemoto.ts` (función `urlServidor`, líneas ~150–167)
- Test: `web/test/guia/detectorRemoto.test.ts` (tests de `urlServidor`, líneas ~167–221)

`iniciar` en `guia.ts` no cambia: con `urlServidor(...) === null`, `DetectorHibrido` empieza en local y no dice "Modo sin conexión".

- [ ] **Step 1: Reescribir los tests de `urlServidor`**

En `web/test/guia/detectorRemoto.test.ts`, borrar los tests "urlServidor lee ?servidor=, lo guarda y luego usa el guardado", "urlServidor con una mala en la URL usa la guardada (buena)" e "urlServidor ignora un valor guardado que no es de confianza", y agregar:

```ts
test("urlServidor usa ?servidor= solo en esa visita y no lo guarda", () => {
  const almacen = almacenFalso();
  const conParam = { search: "?servidor=wss://x.trycloudflare.com/ws" } as Location;
  expect(urlServidor(conParam, almacen)).toBe("wss://x.trycloudflare.com/ws");
  expect(almacen.getItem("rovalia.servidor")).toBeNull();
  expect(urlServidor({ search: "" } as Location, almacen)).toBeNull();
});

test("urlServidor ignora y borra un servidor guardado por versiones anteriores", () => {
  const almacen = almacenFalso();
  almacen.setItem("rovalia.servidor", "wss://viejo.trycloudflare.com/ws");
  expect(urlServidor({ search: "" } as Location, almacen)).toBeNull();
  expect(almacen.getItem("rovalia.servidor")).toBeNull();
});
```

Mantener sin cambios "urlServidor rechaza servidores que no son de confianza y no los guarda", "urlServidor acepta localhost (desarrollo)", "servidorPermitido" y "urlServidor sin parámetro ni guardado devuelve null".

- [ ] **Step 2: Correr y ver que fallan**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run test/guia/detectorRemoto.test.ts`
Expected: FAIL en los dos tests nuevos (hoy se guarda y se reutiliza).

- [ ] **Step 3: Implementar**

En `web/src/guia/detectorRemoto.ts`, reemplazar la función `urlServidor` completa (con su comentario) por:

```ts
/**
 * URL del servidor de desarrollo: `?servidor=wss://...` si es de confianza, solo en esta visita.
 * La guía corre en el celular; el servidor del notebook es solo para probar. No se guarda, y se borra
 * lo que hayan guardado versiones anteriores, para que el celular no siga buscando un túnel viejo.
 */
export function urlServidor(location: Pick<Location, "search">, storage: Storage): string | null {
  try {
    storage.removeItem(CLAVE);
  } catch {
    /* almacenamiento no disponible */
  }
  const desdeUrl = new URLSearchParams(location.search).get("servidor");
  return desdeUrl && servidorPermitido(desdeUrl) ? desdeUrl : null;
}
```

- [ ] **Step 4: Correr los tests de la web y tsc**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run && npx tsc --noEmit && echo TSC-OK`
Expected: PASS (todos) y `TSC-OK`.

- [ ] **Step 5: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add web/src/guia/detectorRemoto.ts web/test/guia/detectorRemoto.test.ts
git commit -m "Guía: el celular es el detector; el servidor solo con ?servidor= y sin guardarlo"
```

---

### Task 6: README

**Files:**
- Modify: `README.md` (sección "Guía por cámara")

- [ ] **Step 1: Actualizar el texto**

En `README.md`:

a) Reemplazar el párrafo bajo "### Respaldo en el celular" (desde "Si el notebook no responde…" hasta "…mientras hay red.") por:

```markdown
La guía corre **en el celular**: el modelo (`web/public/modelos/guia.onnx`, YOLOE-26n, 11 MB, con onnxruntime-web) se descarga al abrir la página. El servidor del notebook (pasos 1 y 2) es solo para desarrollo: se usa si la URL trae `?servidor=` en esa visita, y no se guarda en el celular.
```

y cambiar el título "### Respaldo en el celular" por "### Modelo del celular".

b) En "### 3. La página", reemplazar la frase "La dirección del servidor queda guardada en el celular; las siguientes veces basta con `guia.html`." por "Sin `?servidor=`, la página usa solo el modelo del celular.".

c) En "### Vocabulario", reemplazar la lista de la primera línea por:

```markdown
`vision/vocabulario.py`: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole` y, al final, prototipos extra que la guía anuncia con una clave ya usada o nueva: puerta de vidrio (`puerta`), mesa (dos textos), mostrador, macetero y columna. Una clave puede tener varios textos: el modelo evalúa cada uno por separado. Lo nuevo se agrega siempre al final, para no mover los índices del ONNX.
```

d) En "### Vocabulario", después del párrafo que explica `DESCRIPCIONES` y `CONF_POR_CLASE`, agregar:

```markdown
Buscando la puerta, cuando se cruza (estuvo cerca y al frente y deja de verse), la guía dice "Pasaste la puerta.".
```

- [ ] **Step 2: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add README.md
git commit -m "README: guía solo en el celular, prototipos nuevos y paso por la puerta"
```

---

### Task 7: Verificación final

- [ ] **Step 1: Todos los tests**

Run:
```bash
cd /c/Dev/Rovalia-guia-camara/vision && .venv/Scripts/python -m pytest -q
cd /c/Dev/Rovalia-guia-camara/web && npx vitest run && npx tsc --noEmit && echo TSC-OK
```
Expected: todo PASS y `TSC-OK`.

- [ ] **Step 2: Prueba en el celular (con el usuario)**

Solo hace falta la página (ya no el servidor):
```bash
cd /c/Dev/Rovalia-guia-camara/web && __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.trycloudflare.com npx vite --host --port 5173 --strictPort
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5173
```
Abrir en el celular `https://<túnel>/guia.html` (sin `?servidor=`). Probar: puerta de madera, puerta de vidrio, la mesa con paño negro al frente, y cruzar una puerta buscando "Puerta" (debe decir "Pasaste la puerta."). Cerrar Vite y el túnel al terminar.

- [ ] **Step 3: Push solo si el usuario lo pide**

```bash
cd /c/Dev/Rovalia-guia-camara && git push origin guia-camara
```
