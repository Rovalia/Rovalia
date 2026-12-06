# Guía por cámara: pitido de proximidad y "en el camino" — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la guía pite, cada vez más rápido, mientras haya un obstáculo en el camino, y diga una sola vez "<Clave> en el camino.".

**Architecture:** `orientacion.ts` (función pura) calcula en cada cuadro el `tono` (`{ pan, intervaloMs } | null`) del obstáculo del camino más cercano y decide la frase con la nueva prioridad. `audio.ts` vuelve a tener `crearTono`, ahora con el ritmo separado del sonido: llamarlo en cada cuadro no agrega pitidos. `guia.ts` lo conecta: preparar en "Empezar guía", actualizar en cada cuadro, detener al pausar.

**Tech Stack:** TypeScript, Vite, Vitest (con fake timers), Web Audio.

**Spec:** `docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md` (§2.4 pitido, §2.5 voz del camino, §2.6 prioridad).

---

## Contexto para quien implementa

- Repo: worktree `C:\Dev\Rovalia-guia-camara`, rama `guia-camara`. Los comandos van en Git Bash desde `/c/Dev/Rovalia-guia-camara/web`.
- Código, comentarios, tests y commits **en español**. Los commits terminan con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Producto: "Rovalia describe, nunca ordena". Ninguna frase da órdenes (gira, cruza, avanza…).
- Cajas normalizadas a 0..1: `caja = [x1, y1, x2, y2]`. Alto de la caja = cercanía: > 0,5 "cerca", 0,2–0,5 "a unos pasos", < 0,2 "lejos".
- Tests: `npx vitest run --exclude test/guia/a11y.test.ts`. **`a11y.test.ts` no corre con el Node 22.14 de este notebook** (error de undici al cargar jsdom): no es culpa del cambio. Se revisa con `npx tsc --noEmit -p .` y leyendo el test.
- Línea base (antes de la Task 1): 76 tests pasan y `tsc` no da errores.
- **No hacer push.**

## Archivos

| Archivo | Qué cambia |
|---|---|
| `web/src/guia/tipos.ts` | Tipo `Tono`; `Mensaje` suma `tono` |
| `web/src/guia/audio.ts` | `Sonido`, `sonidoWebAudio`, `crearTono` con ritmo sin reinicios, `ReproductorTono` |
| `web/src/guia/orientacion.ts` | Camino, pitido, "en el camino", nueva prioridad; sale la repetición cada 3 s |
| `web/src/guia/guia.ts` | Conecta el tono |
| `web/test/guia/audio.test.ts`, `orientacion.test.ts`, `a11y.test.ts` | Tests |
| `README.md`, `docs/superpowers/specs/2026-12-05-rovalia-design.md` | Textos |

---

### Task 1: Guardar como punto de partida el trabajo sin commit

En la rama hay cambios sin commit (guía sin objetivo, modo sin conexión, voces instaladas). El usuario decidió partir de ellos.

**Files:** todo lo modificado o nuevo bajo `web/`.

- [ ] **Step 1: Ver que la línea base pasa**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run --exclude test/guia/a11y.test.ts && npx tsc --noEmit -p .`
Expected: `Tests  76 passed`, `tsc` sin salida.

- [ ] **Step 2: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add web/guia.html web/src web/test web/tsconfig.json web/vite.config.ts web/offline
git status --short   # no debe quedar nada sin agregar bajo web/
git commit -m "Guía: describe todo sin elegir objetivo; queda guardada para usarse sin conexión

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `crearTono` con ritmo sin reinicios

El `crearTono` anterior reiniciaba el intervalo y pitaba al tiro cada vez que el intervalo cambiaba. Con un intervalo que cambia en cada cuadro (cada 250 ms) habría pitado siempre a ~4 por segundo. Ahora el ritmo programa el próximo pitido desde el último: `ultimoPulso + intervaloMs`.

**Files:**
- Modify: `web/src/guia/tipos.ts`
- Modify: `web/src/guia/audio.ts`
- Test: `web/test/guia/audio.test.ts`

- [ ] **Step 1: Agregar el tipo `Tono` en `tipos.ts`**, justo antes del comentario de `Mensaje`:

```ts
/** Pitido de proximidad: `pan` de −1 (izquierda) a 1 (derecha); `intervaloMs` entre pitidos, 0 = tono continuo. */
export type Tono = { pan: number; intervaloMs: number };
```

- [ ] **Step 2: Escribir los tests que fallan** en `web/test/guia/audio.test.ts`.

Cambiar la importación y el `afterEach`:

```ts
import { crearTono, crearVoz, elegirVoz, type Sonido } from "../../src/guia/audio";
```

```ts
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
```

Agregar al final:

```ts
function sonidoFalso() {
  return { pulso: vi.fn(), continuo: vi.fn(), silencio: vi.fn(), preparar: vi.fn() } satisfies Sonido;
}

/** Tono con reloj falso: `Date.now()` avanza con `vi.advanceTimersByTime`. */
function tonoFalso() {
  vi.useFakeTimers();
  const s = sonidoFalso();
  return { s, tono: crearTono(s, () => Date.now()) };
}

test("pitido: suena al tiro y luego cada intervalo", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0.2, intervaloMs: 500 });
  expect(s.pulso).toHaveBeenCalledTimes(1);
  expect(s.pulso).toHaveBeenLastCalledWith(0.2);
  vi.advanceTimersByTime(499);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(s.pulso).toHaveBeenCalledTimes(2);
});

test("pitido: actualizarlo en cada cuadro no agrega pitidos; el ritmo lo da el intervalo", () => {
  const { s, tono } = tonoFalso();
  for (let t = 0; t < 2000; t += 250) {
    tono.actualizar({ pan: 0, intervaloMs: 900 });
    vi.advanceTimersByTime(250);
  }
  expect(s.pulso).toHaveBeenCalledTimes(3); // 0, 900 y 1800 ms
});

test("pitido: si se acerca, el próximo pitido se adelanta", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 900 });
  vi.advanceTimersByTime(250);
  tono.actualizar({ pan: 0, intervaloMs: 100 }); // ya pasaron más de 100 ms desde el último
  expect(s.pulso).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(100);
  expect(s.pulso).toHaveBeenCalledTimes(3);
});

test("pitido: usa el paneo más reciente", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0.1, intervaloMs: 500 });
  vi.advanceTimersByTime(250);
  tono.actualizar({ pan: -0.4, intervaloMs: 500 });
  vi.advanceTimersByTime(250);
  expect(s.pulso).toHaveBeenLastCalledWith(-0.4);
});

test("pitido: intervalo 0 es un tono continuo; al volver a pitidos se corta", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: -0.3, intervaloMs: 0 });
  expect(s.continuo).toHaveBeenLastCalledWith(-0.3);
  vi.advanceTimersByTime(1000);
  expect(s.pulso).not.toHaveBeenCalled();
  tono.actualizar({ pan: 0, intervaloMs: 300 });
  expect(s.silencio).toHaveBeenCalledTimes(1);
  expect(s.pulso).toHaveBeenCalledTimes(1);
});

test("pitido: null y detener lo callan", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 300 });
  tono.actualizar(null);
  vi.advanceTimersByTime(1000);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  expect(s.silencio).toHaveBeenCalledTimes(1);
  tono.actualizar({ pan: 0, intervaloMs: 0 });
  tono.detener();
  expect(s.silencio).toHaveBeenCalledTimes(2);
});

test("pitido: preparar habilita el audio", () => {
  const { s, tono } = tonoFalso();
  tono.preparar();
  expect(s.preparar).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 3: Correr y ver que fallan**

Run: `npx vitest run test/guia/audio.test.ts`
Expected: FAIL. `crearTono` no existe: `audio.ts` no lo exporta.

- [ ] **Step 4: Implementar en `audio.ts`**

Cambiar la primera línea y agregar la importación:

```ts
// Voz (síntesis del navegador) y pitido de proximidad (Web Audio).
import type { Tono } from "./tipos";
```

Agregar al final del archivo:

```ts
/** Reproduce el pitido de proximidad. */
export type ReproductorTono = {
  /** El tono de este cuadro; null lo calla. Llamarlo en cada cuadro no agrega pitidos: el ritmo lo da `intervaloMs`. */
  actualizar(t: Tono | null): void;
  detener(): void;
  /** Llamar dentro de un gesto del usuario: algunos navegadores solo permiten audio desde ahí. */
  preparar(): void;
};

/** Lo que suena, aparte del ritmo (así el ritmo se prueba sin Web Audio). */
export type Sonido = {
  pulso(pan: number): void;
  /** Tono continuo; si ya suena, solo cambia el paneo. */
  continuo(pan: number): void;
  /** Corta el tono continuo. */
  silencio(): void;
  preparar(): void;
};

const FRECUENCIA = 880;
const PULSO_MS = 80;
const VOLUMEN = 0.3;
const VOLUMEN_CONTINUO = 0.2;

export function sonidoWebAudio(): Sonido {
  let ctx: AudioContext | null = null;
  let continuo: { osc: OscillatorNode; paneo: StereoPannerNode } | null = null;

  const contexto = () => {
    if (!ctx && typeof AudioContext !== "undefined") ctx = new AudioContext();
    return ctx;
  };

  return {
    preparar() {
      void contexto()?.resume();
    },
    pulso(pan) {
      const c = contexto();
      if (!c) return;
      const osc = c.createOscillator();
      const gan = c.createGain();
      const paneo = c.createStereoPanner();
      osc.frequency.value = FRECUENCIA;
      paneo.pan.value = pan;
      const t = c.currentTime;
      gan.gain.setValueAtTime(0, t);
      gan.gain.linearRampToValueAtTime(VOLUMEN, t + 0.005);
      gan.gain.setValueAtTime(VOLUMEN, t + PULSO_MS / 1000 - 0.01);
      gan.gain.linearRampToValueAtTime(0, t + PULSO_MS / 1000);
      osc.connect(gan).connect(paneo).connect(c.destination);
      osc.start(t);
      osc.stop(t + PULSO_MS / 1000);
    },
    continuo(pan) {
      const c = contexto();
      if (!c) return;
      if (continuo) {
        continuo.paneo.pan.value = pan;
        return;
      }
      const osc = c.createOscillator();
      const gan = c.createGain();
      const paneo = c.createStereoPanner();
      osc.frequency.value = FRECUENCIA;
      gan.gain.value = VOLUMEN_CONTINUO;
      paneo.pan.value = pan;
      osc.connect(gan).connect(paneo).connect(c.destination);
      osc.start();
      continuo = { osc, paneo };
    },
    silencio() {
      continuo?.osc.stop();
      continuo = null;
    },
  };
}

/**
 * Pitido de proximidad. El próximo pitido se programa desde el último (`ultimoPulso + intervaloMs`):
 * si el objeto se acerca, se adelanta; si el tono se actualiza en cada cuadro, no se agregan pitidos.
 */
export function crearTono(
  sonido: Sonido = sonidoWebAudio(),
  ahora: () => number = () => performance.now(),
): ReproductorTono {
  let actual: Tono | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ultimoPulso = -Infinity;

  const cancelar = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const programar = () => {
    cancelar();
    if (!actual || actual.intervaloMs === 0) return;
    const espera = ultimoPulso + actual.intervaloMs - ahora();
    if (espera <= 0) pulsar();
    else timer = setTimeout(pulsar, espera);
  };

  function pulsar() {
    timer = null;
    if (!actual || actual.intervaloMs === 0) return;
    sonido.pulso(actual.pan);
    ultimoPulso = ahora();
    programar();
  }

  const detener = () => {
    cancelar();
    actual = null;
    sonido.silencio();
  };

  return {
    preparar: () => sonido.preparar(),
    actualizar(t) {
      if (!t) return detener();
      const eraContinuo = actual?.intervaloMs === 0;
      actual = t;
      if (t.intervaloMs === 0) {
        cancelar();
        sonido.continuo(t.pan);
        return;
      }
      if (eraContinuo) sonido.silencio();
      programar();
    },
    detener,
  };
}
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run test/guia/audio.test.ts && npx tsc --noEmit -p .`
Expected: todos los tests de `audio.test.ts` pasan y `tsc` no da errores.

- [ ] **Step 6: Commit**

```bash
git add web/src/guia/tipos.ts web/src/guia/audio.ts web/test/guia/audio.test.ts
git commit -m "Audio: pitido de proximidad con ritmo que no se reinicia en cada cuadro

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Camino y tono como funciones puras

**Files:**
- Modify: `web/src/guia/orientacion.ts`
- Test: `web/test/guia/orientacion.test.ts`

- [ ] **Step 1: Escribir los tests que fallan.** En `orientacion.test.ts`, la importación queda:

```ts
import {
  cercania,
  crearGuia,
  direccion,
  enCamino,
  fraseCamino,
  todasLasFrasesPosibles,
  tonoPara,
} from "../../src/guia/orientacion";
```

Y después del test `"direccion y cercania"`:

```ts
test("en el camino: la caja toca la franja central 0,35–0,65", () => {
  expect(enCamino([0.27, 0, 0.37, 0.3])).toBe(true); // a la izquierda, pero su borde entra al centro
  expect(enCamino([0.6, 0, 0.9, 0.3])).toBe(true);
  expect(enCamino([0.1, 0, 0.35, 0.3])).toBe(false);
  expect(enCamino([0.65, 0, 0.9, 0.3])).toBe(false);
});

test("tono: el intervalo baja de 900 a 100 ms con el alto de la caja; sobre 0,75 es continuo", () => {
  expect(tonoPara([0.45, 0, 0.55, 0.2]).intervaloMs).toBe(900);
  expect(tonoPara([0.45, 0, 0.55, 0.475]).intervaloMs).toBe(500);
  expect(tonoPara([0.45, 0, 0.55, 0.75]).intervaloMs).toBe(100);
  expect(tonoPara([0.45, 0, 0.55, 0.76]).intervaloMs).toBe(0);
});

test("tono: paneo suave hacia el lado del objeto", () => {
  expect(tonoPara([0.45, 0, 0.55, 0.3]).pan).toBeCloseTo(0);
  expect(tonoPara([0.55, 0, 0.65, 0.3]).pan).toBeCloseTo(0.12);
  expect(tonoPara([0.3, 0, 0.4, 0.3]).pan).toBeCloseTo(-0.18);
  expect(tonoPara([0.9, 0, 1, 0.3]).pan).toBeCloseTo(0.54);
});

test("frase del camino", () => {
  expect(fraseCamino("silla")).toBe("Silla en el camino.");
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run test/guia/orientacion.test.ts`
Expected: FAIL. `enCamino`, `tonoPara` y `fraseCamino` no existen.

- [ ] **Step 3: Implementar en `orientacion.ts`**

En la importación de `./tipos`, agregar `type Tono`:

```ts
import { CONF_MINIMA, OBJETIVOS, OBSTACULOS, confMinima, type Deteccion, type Mensaje, type Tono } from "./tipos";
```

Después de `export const URGENTES …`, agregar:

```ts
/** Franja central de la imagen (x) que cuenta como camino: basta que la caja la toque. */
export const CAMINO_X: readonly [number, number] = [0.35, 0.65];
/** Alto mínimo de la caja ("a unos pasos") para que un obstáculo del camino pite y se diga. */
export const ALTO_CAMINO = 0.2;
/** Sobre este alto el pitido es continuo. */
export const ALTO_CONTINUO = 0.75;
/** Intervalo entre pitidos con alto `ALTO_CAMINO` y con alto `ALTO_CONTINUO`; entre medio, lineal. */
export const INTERVALO_LEJOS_MS = 900;
export const INTERVALO_CERCA_MS = 100;
/** Paneo: del centro x de la caja, de −0,6 (borde izquierdo) a 0,6 (borde derecho). */
const PANEO = 1.2;
```

Después de `export const fraseObjeto …`, agregar:

```ts
export const fraseCamino = (clase: string) => `${mayuscula(clase)} en el camino.`;

/** La caja toca la franja central (`CAMINO_X`). */
export function enCamino(caja: Deteccion["caja"]): boolean {
  return caja[2] > CAMINO_X[0] && caja[0] < CAMINO_X[1];
}

/** Pitido para un obstáculo del camino: más rápido cuanto más alta la caja; continuo sobre `ALTO_CONTINUO`. */
export function tonoPara(caja: Deteccion["caja"]): Tono {
  const h = alto(caja);
  const pan = (centroX(caja) - 0.5) * PANEO;
  if (h > ALTO_CONTINUO) return { pan, intervaloMs: 0 };
  const t = Math.max(0, (h - ALTO_CAMINO) / (ALTO_CONTINUO - ALTO_CAMINO));
  return { pan, intervaloMs: Math.round(INTERVALO_LEJOS_MS - t * (INTERVALO_LEJOS_MS - INTERVALO_CERCA_MS)) };
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run test/guia/orientacion.test.ts && npx tsc --noEmit -p .`
Expected: PASS. `tsc` no da errores.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/orientacion.ts web/test/guia/orientacion.test.ts
git commit -m "Orientación: franja del camino y tono según el alto de la caja

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Pitido en cada cuadro, "en el camino" y nueva prioridad

Reglas (spec §2.4–2.6):
- **Obstáculos del camino:** `OBSTACULOS` + escalera + banca, confirmados, con la caja tocando la franja central y alto ≥ 0,2.
- **Tono:** el del más cercano. Un cuadro sin ninguno mantiene el último; 2 seguidos lo apagan.
- **"<Clave> en el camino.":**
  - Se dice al entrar, una vez. Es urgente si está cerca (alto > 0,5).
  - No pasa por la cola de lo nuevo y no se repite mientras siga en el camino.
  - Se repite solo si estuvo ≥ 2 s fuera del camino.
- **Prioridad:** "en el camino" urgente > "Pasaste la puerta." > "en el camino" > cola.
- Sale la repetición cada 3 s (`NO_REPETIR_MS`, `urgenteEn`).

**Files:**
- Modify: `web/src/guia/tipos.ts`
- Replace: `web/src/guia/orientacion.ts`
- Modify: `web/test/guia/orientacion.test.ts`

- [ ] **Step 1: Escribir los tests.** En `orientacion.test.ts`:

1. Agregar después de la función `correr`:

```ts
/** Corre la guía cuadro a cuadro y devuelve el tono de cada cuadro. */
const tonos = (g: ReturnType<typeof crearGuia>, cuadros: Deteccion[][]) =>
  cuadros.map((dets, i) => g.decidir(dets, i * 250).tono);
```

2. **Borrar** estos cinco tests: `"obstáculo cerca y al frente: urgente, no espera el hueco y se repite cada 3 s"`, `"varios urgentes: el más cercano"`, `"mientras hay un urgente no se dice nada más"`, `"escalera, banca y obstáculos cerca al frente son urgentes; puerta, ascensor y salida no"` y `"un obstáculo al costado se dice como cualquier cosa nueva, sin urgencia"`. Ponerles en su lugar:

```ts
test("pita solo por obstáculos del camino desde 'a unos pasos'; no a los lados, ni lejos, ni por puertas", () => {
  const tono = (d: Deteccion) => crearGuia().decidir([d], 0).tono;
  expect(tono(det("silla", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("escalera", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("banca", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("silla", 0.15, 0.6))).toBeNull(); // a un lado
  expect(tono(det("silla", 0.5, 0.1))).toBeNull(); // lejos
  for (const clase of ["puerta", "ascensor", "salida"]) expect(tono(det(clase, 0.5, 0.6))).toBeNull();
});

test("el pitido se acelera al acercarse y sobre 0,75 es continuo", () => {
  const g = crearGuia();
  const intervalos = [0.25, 0.35, 0.5, 0.65, 0.8].map((h, i) => g.decidir([det("silla", 0.5, h)], i * 250).tono?.intervaloMs);
  for (let i = 1; i < 4; i++) expect(intervalos[i]!).toBeLessThan(intervalos[i - 1]!);
  expect(intervalos[4]).toBe(0);
});

test("con varios en el camino, el pitido sigue al más cercano y suena hacia su lado", () => {
  const t = crearGuia().decidir([det("silla", 0.45, 0.3), det("persona", 0.6, 0.6)], 0).tono;
  expect(t?.intervaloMs).toBe(tonoPara(caja(0.6, 0.6)).intervaloMs);
  expect(t?.pan).toBeGreaterThan(0);
});

test("una silla a la izquierda cuyo borde entra al centro está en el camino", () => {
  const m = crearGuia().decidir([det("silla", 0.32, 0.3)], 0);
  expect(m.frase).toBe("Silla en el camino.");
  expect(m.tono?.pan).toBeLessThan(0);
});

test("un cuadro sin el obstáculo no apaga el pitido; dos sí", () => {
  const t = tonos(crearGuia(), [[det("silla", 0.5, 0.4)], nada, nada]);
  expect(t[0]).not.toBeNull();
  expect(t[1]).toEqual(t[0]);
  expect(t[2]).toBeNull();
});

test("'en el camino' se dice una vez y no se repite mientras sigue en el camino", () => {
  const dichas = correr(crearGuia(), veces(20, [det("silla", 0.5, 0.3)]));
  expect(dichas).toEqual([{ t: 0, frase: "Silla en el camino.", urgente: false }]);
});

test("al acercarse por el camino no se anuncia de nuevo: el pitido lleva la distancia", () => {
  const dichas = correr(crearGuia(), [
    ...veces(8, [det("silla", 0.5, 0.1)]),
    ...veces(8, [det("silla", 0.5, 0.3)]),
    ...veces(8, [det("silla", 0.5, 0.6)]),
  ]);
  expect(dichas).toEqual([
    { t: 0, frase: "Silla al frente, lejos.", urgente: false },
    { t: 2000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("cerca, 'en el camino' es urgente: corta la voz y no espera el hueco", () => {
  const g = crearGuia();
  expect(g.decidir([det("puerta", 0.8, 0.3)], 0).frase).toBe("Puerta a la derecha, a unos pasos.");
  expect(g.decidir([det("persona", 0.5, 0.8)], 250)).toMatchObject({ frase: "Persona en el camino.", urgente: true });
});

test("un parpadeo no lo repite; tras 2 s sin verlo se dice otra vez", () => {
  const silla = [det("silla", 0.5, 0.3)];
  expect(frases(correr(crearGuia(), [silla, nada, ...veces(6, silla)]))).toEqual(["Silla en el camino."]);
  expect(correr(crearGuia(), [silla, ...veces(8, nada), silla]).map((x) => x.t)).toEqual([0, 2250]);
});

test("si sale del camino hacia un lado se describe como lo nuevo, y al volver tras 2 s se dice otra vez", () => {
  const centro = [det("silla", 0.5, 0.3)];
  const izquierda = [det("silla", 0.15, 0.3)];
  const dichas = correr(crearGuia(), [centro, ...veces(9, izquierda), ...veces(4, centro)]);
  expect(dichas).toEqual([
    { t: 0, frase: "Silla en el camino.", urgente: false },
    { t: 1500, frase: "Silla a la izquierda, a unos pasos.", urgente: false },
    { t: 3000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("dos obstáculos entran al camino a la vez: primero el más cercano", () => {
  const dichas = correr(crearGuia(), veces(8, [det("silla", 0.45, 0.3), det("mesa", 0.55, 0.4)]));
  expect(dichas.map((x) => [x.t, x.frase])).toEqual([
    [0, "Mesa en el camino."],
    [1500, "Silla en el camino."],
  ]);
});

test("'en el camino' va antes que la cola de lo nuevo", () => {
  const dichas = correr(crearGuia(), veces(8, [det("ascensor", 0.85, 0.3), det("silla", 0.5, 0.3)]));
  expect(frases(dichas)).toEqual(["Silla en el camino.", "Ascensor a la derecha, a unos pasos."]);
});

test("tras decir el obstáculo del camino, sigue lo nuevo", () => {
  const dichas = correr(crearGuia(), veces(10, [det("persona", 0.5, 0.8), det("ascensor", 0.8, 0.3)]));
  expect(dichas).toEqual([
    { t: 0, frase: "Persona en el camino.", urgente: true },
    { t: 1500, frase: "Ascensor a la derecha, a unos pasos.", urgente: false },
  ]);
});

test("escalera, banca y obstáculos cerca en el camino son urgentes; puerta, ascensor y salida no", () => {
  for (const clase of ["escalera", "banca", "mesa", "mostrador", "macetero", "columna"]) {
    expect(crearGuia().decidir([det(clase, 0.5, 0.7)], 0)).toMatchObject({ frase: fraseCamino(clase), urgente: true });
  }
  for (const clase of ["puerta", "ascensor", "salida"]) {
    const m = crearGuia().decidir([det(clase, 0.5, 0.7)], 0);
    expect(m.urgente).toBe(false);
    expect(m.frase).not.toBeNull();
  }
});

test("varios cerca en el camino: primero el más cercano", () => {
  const m = crearGuia().decidir([det("persona", 0.45, 0.6), det("bicicleta", 0.55, 0.9)], 0);
  expect(m).toMatchObject({ frase: "Bicicleta en el camino.", urgente: true });
  expect(m.tono?.intervaloMs).toBe(0);
});

test("un obstáculo al costado se dice como cualquier cosa nueva, sin urgencia ni pitido", () => {
  const m = crearGuia().decidir([det("persona", 0.1, 0.8)], 0);
  expect(m).toEqual({ frase: "Persona a la izquierda, cerca.", urgente: false, tono: null });
});

test("un obstáculo lejos al frente se describe como lo nuevo y no pita", () => {
  const m = crearGuia().decidir([det("silla", 0.5, 0.1)], 0);
  expect(m).toEqual({ frase: "Silla al frente, lejos.", urgente: false, tono: null });
});
```

3. En el test `"nunca da órdenes ni dice 'No veo'"`, agregar después de `expect(todas).toContain("Pasaste la puerta.");`:

```ts
  expect(todas).toContain("Silla en el camino.");
```

4. **Reemplazar** los tests `"un obstáculo urgente no pierde el 'Pasaste' pendiente: se dice después, dentro de 3 s"` y `"'Pasaste' pendiente vence a los 3 s si no se pudo decir"` por:

```ts
test("'en el camino' urgente va antes que 'Pasaste', que se dice después dentro de 3 s", () => {
  const silla = [det("silla", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, silla, silla, ...veces(8, nada)]);
  expect(dichas).toContainEqual({ t: 1000, frase: "Silla en el camino.", urgente: true });
  expect(dichas).toContainEqual({ t: 2500, frase: "Pasaste la puerta.", urgente: false });
});

test("'Pasaste' va antes que un 'en el camino' que no es urgente", () => {
  const silla = [det("silla", 0.5, 0.3)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, ...veces(10, silla)]);
  expect(dichas).toEqual([
    { t: 0, frase: "Puerta al frente, cerca.", urgente: false },
    { t: 1500, frase: "Pasaste la puerta.", urgente: false },
    { t: 3000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("'Pasaste' pendiente vence a los 3 s si no se pudo decir", () => {
  const silla = det("silla", 0.5, 0.7);
  const persona = det("persona", 0.45, 0.8);
  const mesa = det("mesa", 0.55, 0.9);
  const dichas = correr(crearGuia(), [
    puertaCercaFrente,
    nada,
    nada,
    nada, // t = 1000: "Pasaste" queda pendiente
    ...veces(5, [silla]), // t 1000–2000: "Silla en el camino." (urgente)
    ...veces(5, [silla, persona]), // t 2250–3250: "Persona en el camino." (urgente)
    ...veces(6, [silla, persona, mesa]), // t 3500–4750: "Mesa en el camino." (urgente); a los 4250 vence
    ...veces(8, nada),
  ]);
  expect(frases(dichas)).toEqual([
    "Puerta al frente, cerca.",
    "Silla en el camino.",
    "Persona en el camino.",
    "Mesa en el camino.",
  ]);
});
```

Los demás tests quedan como están.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run test/guia/orientacion.test.ts`
Expected: FAIL. `tono` es `undefined` y las frases "en el camino" no existen todavía.

- [ ] **Step 3: `Mensaje` con tono en `tipos.ts`.** Reemplazar el comentario y la línea de `Mensaje` por:

```ts
/**
 * `urgente`: la frase es de un obstáculo cerca en el camino y corta la que se esté diciendo.
 * `tono`: el pitido de proximidad de este cuadro (null: silencio).
 */
export type Mensaje = { frase: string | null; urgente: boolean; tono: Tono | null };
```

- [ ] **Step 4: Reemplazar `web/src/guia/orientacion.ts` completo por:**

```ts
// Qué decir y cuándo, y el pitido de proximidad. Funciones puras: Rovalia describe, nunca ordena.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md
import { CONF_MINIMA, OBJETIVOS, OBSTACULOS, confMinima, type Deteccion, type Mensaje, type Tono } from "./tipos";

export { CONF_MINIMA };
/** Una clave con confianza bajo `CONF_MINIMA` cuenta como vista si aparece en `CONFIRMAR_EN` de los últimos `VENTANA` cuadros. */
export const VENTANA = 3;
export const CONFIRMAR_EN = 2;
/**
 * Una clave que no se veía hace al menos esto vuelve a ser "nueva"; un obstáculo que estuvo
 * fuera del camino al menos esto se vuelve a decir "en el camino".
 */
export const OLVIDO_MS = 2000;
/** Hueco mínimo entre dos frases que no son urgentes. */
export const HUECO_MINIMO_MS = 1500;
/** Frase al cruzar una puerta. */
export const FRASE_PASASTE = "Pasaste la puerta.";
/** Cuadros seguidos sin ver la puerta para considerar que se dejó de verla. */
export const CUADROS_SIN_PUERTA = 4;
/** Máximo entre la última vez cerca y al frente y el primer cuadro sin verla. */
export const PASO_PLAZO_MS = 2000;
/** Cuánto puede quedar pendiente la frase si el hueco mínimo u otra frase la bloquea. */
export const PASO_PENDIENTE_MS = 3000;

/** Claves con las que se puede chocar: pitan y se dicen "en el camino". La puerta, el ascensor y la salida no. */
export const OBSTACULOS_DEL_CAMINO: readonly string[] = [...OBSTACULOS, "escalera", "banca"];
/** Franja central de la imagen (x) que cuenta como camino: basta que la caja la toque. */
export const CAMINO_X: readonly [number, number] = [0.35, 0.65];
/** Alto mínimo de la caja ("a unos pasos") para que un obstáculo del camino pite y se diga. */
export const ALTO_CAMINO = 0.2;
/** Sobre este alto el pitido es continuo. */
export const ALTO_CONTINUO = 0.75;
/** Intervalo entre pitidos con alto `ALTO_CAMINO` y con alto `ALTO_CONTINUO`; entre medio, lineal. */
export const INTERVALO_LEJOS_MS = 900;
export const INTERVALO_CERCA_MS = 100;
/** Paneo: del centro x de la caja, de −0,6 (borde izquierdo) a 0,6 (borde derecho). */
const PANEO = 1.2;
/** Cuadros seguidos sin obstáculo en el camino para apagar el pitido (uno solo es un parpadeo). */
export const CUADROS_SIN_CAMINO = 2;

export type Direccion = "a la izquierda" | "al frente" | "a la derecha";
export type Cercania = "cerca" | "a unos pasos" | "lejos";

const DIRECCIONES: Direccion[] = ["a la izquierda", "al frente", "a la derecha"];
const CERCANIAS: Cercania[] = ["cerca", "a unos pasos", "lejos"];
/** Menor es más cerca. */
const RANGO: Record<Cercania, number> = { cerca: 0, "a unos pasos": 1, lejos: 2 };

const centroX = (caja: Deteccion["caja"]) => (caja[0] + caja[2]) / 2;
const alto = (caja: Deteccion["caja"]) => caja[3] - caja[1];

export function direccion(caja: Deteccion["caja"]): Direccion {
  const cx = centroX(caja);
  if (cx < 1 / 3) return "a la izquierda";
  if (cx > 2 / 3) return "a la derecha";
  return "al frente";
}

export function cercania(caja: Deteccion["caja"]): Cercania {
  const h = alto(caja);
  if (h > 0.5) return "cerca";
  if (h >= 0.2) return "a unos pasos";
  return "lejos";
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fraseObjeto = (clase: string, d: Direccion, c: Cercania) => `${mayuscula(clase)} ${d}, ${c}.`;

export const fraseCamino = (clase: string) => `${mayuscula(clase)} en el camino.`;

/** La caja toca la franja central (`CAMINO_X`). */
export function enCamino(caja: Deteccion["caja"]): boolean {
  return caja[2] > CAMINO_X[0] && caja[0] < CAMINO_X[1];
}

/** Pitido para un obstáculo del camino: más rápido cuanto más alta la caja; continuo sobre `ALTO_CONTINUO`. */
export function tonoPara(caja: Deteccion["caja"]): Tono {
  const h = alto(caja);
  const pan = (centroX(caja) - 0.5) * PANEO;
  if (h > ALTO_CONTINUO) return { pan, intervaloMs: 0 };
  const t = Math.max(0, (h - ALTO_CAMINO) / (ALTO_CONTINUO - ALTO_CAMINO));
  return { pan, intervaloMs: Math.round(INTERVALO_LEJOS_MS - t * (INTERVALO_LEJOS_MS - INTERVALO_CERCA_MS)) };
}

/** La detección más cercana (caja más alta); si empatan, la de mayor confianza. */
const masCercana = (a: Deteccion, b: Deteccion) =>
  alto(b.caja) > alto(a.caja) || (alto(b.caja) === alto(a.caja) && b.conf > a.conf) ? b : a;

type Posicion = { dir: Direccion; cerc: Cercania };

type EstadoClave = {
  /** Si se vio (con el umbral de su clave) en cada uno de los últimos cuadros. */
  vistos: boolean[];
  ultimaVista: number;
  dir: Histeresis<Direccion>;
  cerc: Histeresis<Cercania>;
  /** Lo último que se dijo de esta clave; null = nunca, o se olvidó al reaparecer. */
  dicho: Posicion | null;
  /** Última vez que estuvo en el camino (solo obstáculos). */
  ultimoEnCamino: number;
};

export function crearGuia(): { decidir(dets: Deteccion[], ahoraMs: number): Mensaje } {
  const claves = new Map<string, EstadoClave>();
  /** Clave → momento en que entró a la cola de lo nuevo (a lo más una entrada por clave). */
  const cola = new Map<string, number>();
  /** Obstáculos que entraron al camino y falta decir "en el camino". */
  const caminoPendiente = new Set<string>();
  let ultimaFraseEn = -Infinity;
  // Pitido.
  let tono: Tono | null = null;
  let sinCamino = 0; // cuadros seguidos sin obstáculo en el camino
  // Paso por cualquier puerta.
  let puertaCercaEn = -Infinity; // última vez confirmada cerca y al frente
  let armado = false; // estuvo cerca y al frente y todavía no se dijo "Pasaste"
  let sinPuerta = 0; // cuadros seguidos sin verla
  let desaparecioEn = -Infinity; // primer cuadro de la racha sin verla
  let pasoPendienteDesde: number | null = null;

  const estado = (clave: string): EstadoClave => {
    let e = claves.get(clave);
    if (!e) {
      e = {
        vistos: [],
        ultimaVista: -Infinity,
        dir: conHisteresis(),
        cerc: conHisteresis(),
        dicho: null,
        ultimoEnCamino: -Infinity,
      };
      claves.set(clave, e);
    }
    return e;
  };

  return {
    decidir(dets, ahoraMs) {
      // Por clave, la detección más cercana sobre el umbral de su clave.
      const mejores = new Map<string, Deteccion>();
      for (const d of dets) {
        if (d.conf < confMinima(d.clase)) continue;
        const otra = mejores.get(d.clase);
        mejores.set(d.clase, otra ? masCercana(otra, d) : d);
      }
      for (const clave of mejores.keys()) estado(clave);

      // Confirmación, posición estable, camino y qué es nuevo.
      const vistas = new Map<string, { det: Deteccion; pos: Posicion }>();
      /** Obstáculos en el camino en este cuadro. */
      const enElCamino = new Map<string, Deteccion>();
      for (const [clave, e] of claves) {
        const det = mejores.get(clave) ?? null;
        e.vistos.push(det !== null);
        if (e.vistos.length > VENTANA) e.vistos.shift();
        const confirmada =
          det !== null && (det.conf >= CONF_MINIMA || e.vistos.filter(Boolean).length >= CONFIRMAR_EN);
        if (!det || !confirmada) continue;

        if (ahoraMs - e.ultimaVista >= OLVIDO_MS) {
          // Aparece (o reaparece tras un rato): se olvida lo dicho y la posición anterior.
          e.dicho = null;
          e.dir.olvidar();
          e.cerc.olvidar();
        }
        e.ultimaVista = ahoraMs;
        const pos: Posicion = { dir: e.dir.ver(direccion(det.caja)), cerc: e.cerc.ver(cercania(det.caja)) };
        vistas.set(clave, { det, pos });

        if (OBSTACULOS_DEL_CAMINO.includes(clave) && enCamino(det.caja) && alto(det.caja) >= ALTO_CAMINO) {
          // En el camino: "<Clave> en el camino." se dice una vez al entrar; no pasa por la cola de lo nuevo.
          if (ahoraMs - e.ultimoEnCamino >= OLVIDO_MS) caminoPendiente.add(clave);
          e.ultimoEnCamino = ahoraMs;
          enElCamino.set(clave, det);
          cola.delete(clave);
          // Ya dicho: lo dicho sigue su posición, para que al salir del camino no parezca que "se acercó".
          if (!caminoPendiente.has(clave)) e.dicho = pos;
          continue;
        }

        const nuevo = e.dicho === null || pos.dir !== e.dicho.dir || RANGO[pos.cerc] < RANGO[e.dicho.cerc];
        if (nuevo) cola.set(clave, ahoraMs); // reemplaza la entrada anterior de la clave
      }

      // Pitido: el obstáculo del camino más cercano. Un cuadro sin ninguno mantiene el último tono.
      let cercano: Deteccion | null = null;
      for (const d of enElCamino.values()) cercano = cercano ? masCercana(cercano, d) : d;
      if (cercano) {
        sinCamino = 0;
        tono = tonoPara(cercano.caja);
      } else if (++sinCamino >= CUADROS_SIN_CAMINO) {
        tono = null;
      }

      // Paso por la puerta.
      const puerta = vistas.get("puerta");
      if (puerta) {
        sinPuerta = 0;
        pasoPendienteDesde = null; // la volvió a ver: no la pasó
        if (cercania(puerta.det.caja) === "cerca" && direccion(puerta.det.caja) === "al frente") {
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

      const responder = (frase: string | null, urgente = false): Mensaje => ({ frase, urgente, tono });
      /** Dice algo de una clave a la vista: pasa a ser lo último dicho de ella. */
      const decir = (clave: string, frase: string, urgente: boolean): Mensaje => {
        estado(clave).dicho = vistas.get(clave)!.pos;
        cola.delete(clave);
        caminoPendiente.delete(clave);
        ultimaFraseEn = ahoraMs;
        return responder(frase, urgente);
      };

      // "En el camino" pendiente: el más cercano que siga en el camino (si salió antes de decirlo, se descarta).
      let camino: { clave: string; det: Deteccion } | null = null;
      for (const clave of [...caminoPendiente]) {
        const det = enElCamino.get(clave);
        if (!det) {
          caminoPendiente.delete(clave);
          continue;
        }
        if (!camino || masCercana(camino.det, det) === det) camino = { clave, det };
      }

      // Prioridad: "en el camino" urgente (cerca) > "Pasaste la puerta." > "en el camino" > cola.
      if (camino && cercania(camino.det.caja) === "cerca") return decir(camino.clave, fraseCamino(camino.clave), true);

      if (ahoraMs - ultimaFraseEn < HUECO_MINIMO_MS) return responder(null);

      if (pasoPendienteDesde !== null) {
        pasoPendienteDesde = null;
        ultimaFraseEn = ahoraMs;
        return responder(FRASE_PASASTE);
      }

      if (camino) return decir(camino.clave, fraseCamino(camino.clave), false);

      // Cola: la entrada más cercana según lo que se ve ahora; si empatan, la más antigua.
      let elegida: { clave: string; pos: Posicion; desde: number } | null = null;
      for (const [clave, desde] of [...cola]) {
        const vista = vistas.get(clave);
        if (!vista) {
          cola.delete(clave); // ya no se ve: se descarta
          continue;
        }
        const { pos } = vista;
        if (
          !elegida ||
          RANGO[pos.cerc] < RANGO[elegida.pos.cerc] ||
          (RANGO[pos.cerc] === RANGO[elegida.pos.cerc] && desde < elegida.desde)
        ) {
          elegida = { clave, pos, desde };
        }
      }
      if (elegida) return decir(elegida.clave, fraseObjeto(elegida.clave, elegida.pos.dir, elegida.pos.cerc), false);
      return responder(null);
    },
  };
}

type Histeresis<T> = { ver(valor: T): T; olvidar(): void };

/**
 * Categoría estable: la primera vez se acepta tal cual; después solo cambia
 * cuando 2 cuadros seguidos coinciden en la nueva categoría.
 */
function conHisteresis<T>(): Histeresis<T> {
  let estable: T | null = null;
  let candidata: T | null = null;
  return {
    ver(valor) {
      if (estable === null || valor === estable) {
        estable = valor;
        candidata = null;
      } else if (candidata === valor) {
        estable = valor;
        candidata = null;
      } else {
        candidata = valor;
      }
      return estable;
    },
    olvidar() {
      estable = null;
      candidata = null;
    },
  };
}

/** Todas las frases que la guía puede decir (para verificar que ninguna da órdenes). */
export function todasLasFrasesPosibles(): string[] {
  const clases = [...OBJETIVOS, ...OBSTACULOS];
  const frases: string[] = [];
  for (const c of clases) for (const d of DIRECCIONES) for (const k of CERCANIAS) frases.push(fraseObjeto(c, d, k));
  for (const c of OBSTACULOS_DEL_CAMINO) frases.push(fraseCamino(c));
  frases.push(FRASE_PASASTE);
  return frases;
}
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run --exclude test/guia/a11y.test.ts && npx tsc --noEmit -p .`
Expected: todo pasa y `tsc` no da errores. `guia.ts` todavía no usa `m.tono`, pero compila.

- [ ] **Step 6: Commit**

```bash
git add web/src/guia/tipos.ts web/src/guia/orientacion.ts web/test/guia/orientacion.test.ts
git commit -m "Orientación: pitido por el obstáculo del camino y 'en el camino' una sola vez

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Conectar el pitido en la pantalla

**Files:**
- Modify: `web/src/guia/guia.ts`
- Modify: `web/test/guia/a11y.test.ts`

- [ ] **Step 1: Tests en `a11y.test.ts`**

En `depsFalsas`, agregar después de `voz`:

```ts
    tono: { actualizar: vi.fn(), detener: vi.fn(), preparar: vi.fn() },
```

Después de `const ascensorDerecha …`, agregar:

```ts
const sillaEnElCamino: Deteccion = { clase: "silla", conf: 0.8, caja: [0.45, 0.35, 0.55, 0.65] };
```

En el test `"un ciclo: el ascensor a la derecha se dice y se muestra"`, después de `expect(boton("Pausar guía")).toBeTruthy();`, agregar:

```ts
  expect(deps.tono.actualizar).toHaveBeenCalledWith(null); // el ascensor no pita
```

Agregar al final:

```ts
test("empezar prepara el tono dentro del gesto del usuario", () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  expect(deps.tono.preparar).toHaveBeenCalledTimes(1);
});

test("una silla en el camino: lo dice una vez y el pitido suena", async () => {
  const deps = depsFalsas({ detector: { detectar: vi.fn(async () => [sillaEnElCamino]) } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("Silla en el camino.", false));
  expect(deps.tono.actualizar).toHaveBeenCalledWith({ pan: expect.any(Number), intervaloMs: expect.any(Number) });
});

test("pausar detiene el tono", async () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(boton("Pausar guía")).toBeTruthy());
  boton("Pausar guía").click();
  expect(deps.tono.detener).toHaveBeenCalled();
});
```

- [ ] **Step 2: Ver que no compila**

Run: `npx tsc --noEmit -p .`
Expected: error. `tono` no existe en `DepsGuia`.

- [ ] **Step 3: Implementar en `guia.ts`**

- Primera línea: `// Pantalla de la guía por cámara y ciclo principal: capturar → detectar → decidir → voz y pitido.`
- Importación: `import { crearTono, crearVoz, type ReproductorTono, type Voz } from "./audio";`
- `export type DepsGuia = { detector: Detector; voz: Voz; tono: ReproductorTono; camara: Camara };`
- En `pantallaGuia`: `const { detector, voz, tono, camara } = deps;`
- En `ciclo`, justo después de `const m = guia.decidir(dets, performance.now());`:

```ts
        tono.actualizar(m.tono);
```

- En el `catch` de `ciclo`, después de `if (!activo || turno !== miTurno) break;`:

```ts
        tono.actualizar(null); // sin detección no se sabe qué hay en el camino
```

- Primera línea de `empezar()` (antes de cualquier `await`, para que siga dentro del clic):

```ts
    tono.preparar(); // dentro del gesto del usuario: algunos navegadores solo dejan sonar desde ahí
```

- En `pausar()`, después de `voz.callar();`:

```ts
    tono.detener();
```

- En `iniciar`, en el objeto de `pantallaGuia`, después de `voz: crearVoz(),`:

```ts
    tono: crearTono(),
```

- Comentario de `iniciar`: cambiar "voz y cámara" por "voz, pitido y cámara".

- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit -p . && npx vitest run --exclude test/guia/a11y.test.ts`
Expected: sin errores y todo pasa.

Run: `npx vitest run test/guia/a11y.test.ts`
Expected en este notebook: el error de undici con Node 22.14, igual que antes del cambio. Anotarlo en el reporte. Si en tu máquina corre, todo debe pasar.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/guia.ts web/test/guia/a11y.test.ts
git commit -m "Guía: el pitido de proximidad suena en la pantalla y se detiene al pausar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Textos y build

**Files:**
- Modify: `README.md` (línea 7)
- Modify: `docs/superpowers/specs/2026-12-05-rovalia-design.md` (nota de §13.4, línea ~321)

- [ ] **Step 1: README.** Reemplazar el párrafo que empieza con "Una página para el celular (`web/guia.html`)" por:

```markdown
Una página para el celular (`web/guia.html`) que una persona ciega lleva al pecho, con la cámara hacia adelante y auriculares. Le dice lo nuevo que aparece delante (puertas, escaleras, ascensores, obstáculos…) y, con un pitido que se acelera al acercarse, le avisa de lo que tiene en el camino. No necesita mapa. Spec: `docs/superpowers/specs/2026-12-05-rovalia-design.md` §13 y `docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md`.
```

- [ ] **Step 2: Spec principal §13.4.** Reemplazar la nota "**Actualizado 2026-12-06:**" de §13.4 (la segunda de las dos, la que está bajo "### 13.4 Cómo guía") por:

```markdown
> **Actualizado 2026-12-06:** ya no se elige objetivo; la guía describe todo lo que reconoce y avisa solo de lo nuevo. El tono ya no suena del lado del objetivo: es un pitido de proximidad para el obstáculo del camino, que se acelera al acercarse, y el obstáculo se dice una vez ("Silla en el camino."), sin repetir cada 3 s. Ver `2026-12-06-rovalia-guia-camara-describe-todo-design.md`.
```

- [ ] **Step 3: Tests y build completos**

Run: `cd /c/Dev/Rovalia-guia-camara/web && npx vitest run --exclude test/guia/a11y.test.ts && npm run build`
Expected: todo pasa y el build termina sin errores. Debe existir `dist/sw.js`.

- [ ] **Step 4: Commit**

```bash
cd /c/Dev/Rovalia-guia-camara
git add README.md docs/superpowers/specs/2026-12-05-rovalia-design.md
git commit -m "Docs: el pitido de proximidad en el README y el spec principal

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Prueba en el celular (después del plan, con el usuario)

Acercarse a una silla y a la mesa con paño:
- el pitido debe acelerarse y quedar continuo muy cerca;
- no debe pitar con cosas a los lados ni con puertas;
- "en el camino" se dice una vez.

Límite conocido: la distancia sale del tamaño de la caja, así que un objeto grande y lejano pita antes que uno chico y cercano.
