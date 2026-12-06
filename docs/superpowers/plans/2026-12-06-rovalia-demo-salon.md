# Demo del salón Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A standalone page, `salon.html`, that guides a person through the hackathon hall from a fixed start point to several destinations they ask for by voice (two knocks on the back of the phone), tracking them with steps and compass along the route returned by `ruta_recinto`.

**Architecture:** Five small pure modules in `web/src/salon/` (heading math, destination table, step detector, route follower, route request) plus one wiring module (`salon.ts`) and its page. It only *imports* `guia/golpecitos.ts`, `guia/escucha.ts` and `guia/audio.ts`; no existing file changes except one entry in `web/vite.config.ts`. Spec: `docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md`.

**Tech Stack:** TypeScript, Vite (multi-page), Vitest, Web Speech API, DeviceMotion/DeviceOrientation events, Supabase PostgREST RPC (`ruta_recinto`), Cloudflare Pages (preview branch).

**Context for the engineer:**
- Work in the worktree `C:\Dev\Rovalia-guia-trayecto`, branch `demo-salon`. Run every command from `web/` unless stated. Don't push.
- The plane of the hall: `x` goes from the stage to the back wall, `y` goes "down" on the plan; facing the back wall, `+y` is on your right. Headings in the plane are degrees clockwise from "towards the back wall".
- All code in this plan was run once against the live backend (2026-12-06) with simulated sensors; the test numbers come from that run and from the real iPhone recording `web/test/guia/datos/golpes-iphone-20261206.json` (already in the repo: `{tramos: [{id, movimientoLineal: [t, x, y, z][]}]}`, linear acceleration in m/s², `t` in ms; ids `quieto`, `quieto-dobles`, `caminar`, `caminar-dobles`, `caminar-simples`, `otro`).
- Don't modify anything under `web/src/guia/`, `web/src/cerca/` or `supabase/`.

## File structure

| File | Responsibility |
|---|---|
| `web/src/salon/rumbo.ts` | Angle math: normalize, segment heading, relative direction in words, circular mean, compass reading from an orientation event |
| `web/src/salon/destinos.ts` | Spoken text → `{codigo, nombre}` for `ruta_recinto` (the demo's destination table) |
| `web/src/salon/pasos.ts` | Step detector on the phone's vertical axis, ignoring knocks |
| `web/src/salon/recorrido.ts` | Follows one route: advances per step if the heading matches, says turns, notices, deviations, arrival |
| `web/src/salon/ruta.ts` | `fetch` to `ruta_recinto` and error phrases |
| `web/src/salon/salon.ts` | Wires sensors, listening, voice, route and screen |
| `web/salon.html` | The page: Empezar/Hablar button, big phrase, presenter line |
| `web/vite.config.ts` | One new `input` entry |

---

### Task 1: Heading math (`rumbo.ts`)

**Files:**
- Create: `web/src/salon/rumbo.ts`
- Test: `web/test/salon/rumbo.test.ts`

- [ ] **Step 1: Write the failing test**

`web/test/salon/rumbo.test.ts`:

```ts
import { expect, test } from "vitest";
import { direccion, lecturaBrujula, normalizar, promedioCircular, rumboTramo } from "../../src/salon/rumbo";

test("normalizar lleva a (−180, 180]", () => {
  expect(normalizar(540)).toBe(180);
  expect(normalizar(-180)).toBe(180);
  expect(normalizar(-190)).toBe(170);
  expect(normalizar(30)).toBe(30);
});

test("rumbo de un tramo: hacia el fondo 0°, +y (a la derecha mirando al fondo) 90°", () => {
  expect(rumboTramo({ x: 0, y: 0 }, { x: 5, y: 0 })).toBe(0);
  expect(rumboTramo({ x: 0, y: 0 }, { x: 0, y: 2 })).toBe(90);
  expect(rumboTramo({ x: 0, y: 0 }, { x: 0, y: -2 })).toBe(-90);
  expect(rumboTramo({ x: 5, y: 0 }, { x: 0, y: 0 })).toBe(180);
});

test("dirección relativa en palabras", () => {
  expect(direccion(0)).toBe("al frente");
  expect(direccion(30)).toBe("al frente");
  expect(direccion(31)).toBe("a tu derecha");
  expect(direccion(-90)).toBe("a tu izquierda");
  expect(direccion(151)).toBe("detrás de ti");
  expect(direccion(-180)).toBe("detrás de ti");
  expect(direccion(270)).toBe("a tu izquierda");
});

test("promedio circular: 359° y 1° dan 0°; sin lecturas, null", () => {
  expect(promedioCircular([359, 1])).toBeCloseTo(0);
  expect(promedioCircular([80, 100])).toBeCloseTo(90);
  expect(promedioCircular([])).toBeNull();
});

test("lectura de brújula: iOS (webkitCompassHeading), absoluta (360 − alpha) o nada", () => {
  expect(lecturaBrujula({ webkitCompassHeading: 45, alpha: 10 })).toBe(45);
  expect(lecturaBrujula({ alpha: 90, absolute: true })).toBe(270);
  expect(lecturaBrujula({ alpha: 90, absolute: false })).toBeNull();
  expect(lecturaBrujula({})).toBeNull();
});
```

- [ ] **Step 2: Run it and see it fail**

Run (from `web/`): `npx vitest run test/salon/rumbo.test.ts`
Expected: FAIL, cannot resolve `../../src/salon/rumbo`

- [ ] **Step 3: Implement**

`web/src/salon/rumbo.ts`:

```ts
export type Punto = { x: number; y: number };
export type Lado = "al frente" | "a tu derecha" | "a tu izquierda" | "detrás de ti";

/** Un ángulo en grados, llevado a (−180, 180]. */
export function normalizar(grados: number): number {
  const r = ((((grados + 180) % 360) + 360) % 360) - 180;
  return r === -180 ? 180 : r;
}

/** Rumbo de a → b en el plano: grados en sentido horario desde "hacia el fondo" (+x); +y queda a la derecha. */
export function rumboTramo(a: Punto, b: Punto): number {
  return normalizar((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
}

/** Dónde queda algo que está `relativo` grados a la derecha de hacia donde se mira. */
export function direccion(relativo: number): Lado {
  const a = normalizar(relativo);
  if (Math.abs(a) <= 30) return "al frente";
  if (Math.abs(a) > 150) return "detrás de ti";
  return a > 0 ? "a tu derecha" : "a tu izquierda";
}

/** Promedio de ángulos (359° y 1° promedian 0°, no 180°). null sin lecturas. */
export function promedioCircular(grados: readonly number[]): number | null {
  if (!grados.length) return null;
  let s = 0;
  let c = 0;
  for (const g of grados) {
    s += Math.sin((g * Math.PI) / 180);
    c += Math.cos((g * Math.PI) / 180);
  }
  return normalizar((Math.atan2(s, c) * 180) / Math.PI);
}

/** Rumbo de brújula (grados desde el norte, sentido horario) de un evento de orientación, o null si no trae. */
export function lecturaBrujula(e: { webkitCompassHeading?: number | null; alpha?: number | null; absolute?: boolean }): number | null {
  if (typeof e.webkitCompassHeading === "number" && Number.isFinite(e.webkitCompassHeading)) return e.webkitCompassHeading;
  if (e.absolute && typeof e.alpha === "number") return (360 - e.alpha) % 360;
  return null;
}
```

- [ ] **Step 4: Run it and see it pass**

Run (from `web/`): `npx vitest run test/salon/rumbo.test.ts && npx tsc --noEmit -p .`
Expected: all tests in the file PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web/src/salon/rumbo.ts web/test/salon/rumbo.test.ts
git commit -m "feat(salon): rumbos en el plano del salón"
```

### Task 2: Destination table (`destinos.ts`)

**Files:**
- Create: `web/src/salon/destinos.ts`
- Test: `web/test/salon/destinos.test.ts`

- [ ] **Step 1: Write the failing test**

`web/test/salon/destinos.test.ts`:

```ts
import { expect, test } from "vitest";
import { destinoDe } from "../../src/salon/destinos";

test.each([
  ["Llévame a la zona silenciosa", "A46", "la zona silenciosa"],
  ["la zona silenciosa del escenario", "R13", "la zona silenciosa del escenario"],
  ["a la peluquería", "A13", "la peluquería"],
  ["Llévame al escenario", "R1", "el escenario"],
  ["volver al inicio", "R1", "el escenario"],
  ["puesto A 47", "A47", "el puesto A 47"],
  ["llévame al puesto 12", "A12", "el puesto A 12"],
  ["A47", "A47", "el puesto A 47"],
  ["llévame a a 5", "A5", "el puesto A 5"],
])("%s → %s", (texto, codigo, nombre) => {
  expect(destinoDe(texto)).toEqual({ codigo, nombre });
});

test.each(["a 70", "puesto 0", "llévame a la cafetería", "a las 3", ""])("%s → null", (texto) => {
  expect(destinoDe(texto)).toBeNull();
});
```

- [ ] **Step 2: Run it and see it fail**

Run (from `web/`): `npx vitest run test/salon/destinos.test.ts`
Expected: FAIL, cannot resolve `../../src/salon/destinos`

- [ ] **Step 3: Implement**

`web/src/salon/destinos.ts`:

```ts
// Los lugares del salón que la demo entiende, y el código que `ruta_recinto` recibe para cada uno.
export type Destino = { codigo: string; nombre: string };

const PUESTOS = 63;

/** Minúsculas, sin tildes y con un espacio entre palabras. */
const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

export function destinoDe(texto: string): Destino | null {
  const t = normalizar(texto);
  if (t.includes("silencios") && t.includes("escenario")) return { codigo: "R13", nombre: "la zona silenciosa del escenario" };
  if (t.includes("silencios")) return { codigo: "A46", nombre: "la zona silenciosa" };
  if (t.includes("peluquer")) return { codigo: "A13", nombre: "la peluquería" };
  if (/\b(escenario|inicio|partida)\b/.test(t)) return { codigo: "R1", nombre: "el escenario" };
  const m = /\b(?:puesto ?(?:a ?)?|a ?)(\d{1,2})\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= PUESTOS) return { codigo: `A${n}`, nombre: `el puesto A ${n}` };
  }
  return null;
}
```

- [ ] **Step 4: Run it and see it pass**

Run (from `web/`): `npx vitest run test/salon/destinos.test.ts && npx tsc --noEmit -p .`
Expected: all tests in the file PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web/src/salon/destinos.ts web/test/salon/destinos.test.ts
git commit -m "feat(salon): destinos de la demo"
```

### Task 3: Step detector (`pasos.ts`)

**Files:**
- Create: `web/src/salon/pasos.ts`
- Test: `web/test/salon/pasos.test.ts` (reads the existing recording `web/test/guia/datos/golpes-iphone-20261206.json`)

- [ ] **Step 1: Write the failing test**

`web/test/salon/pasos.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { crearDetectorPasos } from "../../src/salon/pasos";

type Muestra = [number, number, number, number];
const grabacion = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../guia/datos/golpes-iphone-20261206.json"), "utf8"),
) as { tramos: { id: string; movimientoLineal: Muestra[] }[] };
const tramo = (id: string) => grabacion.tramos.find((t) => t.id === id)!.movimientoLineal;

function contar(serie: Muestra[]): number {
  const d = crearDetectorPasos();
  return serie.filter(([t, x, y, z]) => d.leer(t, x, y, z)).length;
}

/** 60 lecturas por segundo; el eje y (vertical con el celular parado) oscila al ritmo de los pasos. */
function caminar(hz: number, amplitud: number, ms: number, golpeEn?: number): Muestra[] {
  const serie: Muestra[] = [];
  for (let t = 0; t <= ms; t += 1000 / 60) {
    const golpe = golpeEn !== undefined && t >= golpeEn && t < golpeEn + 17 ? 8 : 0;
    serie.push([t, 0, amplitud * Math.sin((2 * Math.PI * hz * t) / 1000), golpe]);
  }
  return serie;
}

test("grabación real (iPhone al pecho): quieto no da pasos, caminando sí", () => {
  expect(contar(tramo("quieto"))).toBeLessThanOrEqual(2);
  const caminando = contar(tramo("caminar")); // 45 s
  expect(caminando).toBeGreaterThanOrEqual(30);
  expect(caminando).toBeLessThanOrEqual(40);
  expect(contar(tramo("caminar-dobles"))).toBeGreaterThanOrEqual(30); // caminar dando golpecitos sigue contando
});

test("grabación real: los golpecitos dobles estando quieto dan a lo más un paso cada uno", () => {
  expect(contar(tramo("quieto-dobles"))).toBeLessThanOrEqual(12); // 12 golpecitos dobles en 60 s
});

test("un paso por oscilación a 1,8 pasos por segundo; el último aún sin confirmar", () => {
  expect(contar(caminar(1.8, 1, 10_000))).toBe(17); // 18 máximos; el último cae en los últimos 800 ms y no se confirma
});

test("una oscilación débil no son pasos", () => {
  expect(contar(caminar(1.8, 0.2, 10_000))).toBe(0);
});

test("un golpe borra los pasos sin confirmar y no deja contar justo después", () => {
  expect(contar(caminar(1.8, 1, 10_000, 5000))).toBeLessThan(17);
});
```

- [ ] **Step 2: Run it and see it fail**

Run (from `web/`): `npx vitest run test/salon/pasos.test.ts`
Expected: FAIL, cannot resolve `../../src/salon/pasos`

- [ ] **Step 3: Implement**

`web/src/salon/pasos.ts`:

```ts
// Pasos con el celular parado y pegado al pecho: el eje y del celular queda vertical, y cada paso es un máximo de su
// aceleración (sin gravedad). Umbrales con la grabación real (test/guia/datos/golpes-iphone-20261206.json).

/** Un paso es un máximo de la aceleración vertical filtrada sobre esto (m/s²). */
export const PASO_MIN = 0.3;
/** Entre dos pasos, al menos esto. */
export const ENTRE_PASOS_MIN_MS = 350;
/** Corte del filtro paso bajo: deja el ritmo de los pasos (~2 por segundo) y saca vibraciones. */
export const FILTRO_HZ = 3;
/** Un salto de aceleración así entre dos lecturas es un golpe (golpecitos), no un paso... */
export const SALTO_GOLPE = 3;
/** ...y durante esto después de él no se cuentan pasos. */
export const TRAS_GOLPE_MS = 700;
/** Un paso se confirma si en esto no llega un golpe: la mano que va a golpear también mueve el celular. */
export const CONFIRMAR_MS = 800;

export function crearDetectorPasos() {
  let filtrada: number | null = null;
  let anteriorFiltrada = 0;
  let tAnterior = 0;
  let subiendo = false;
  let ultimoPaso = -Infinity;
  let ultimoGolpe = -Infinity;
  let anterior: [number, number, number] | null = null;
  const pendientes: number[] = [];
  return {
    /** Una lectura (ms y m/s², sin gravedad). Devuelve true si cierra un paso. */
    leer(t: number, x: number, y: number, z: number): boolean {
      if (anterior && Math.hypot(x - anterior[0], y - anterior[1], z - anterior[2]) >= SALTO_GOLPE) {
        ultimoGolpe = t;
        pendientes.length = 0; // lo que parecía un paso era la mano acercándose a golpear
      }
      anterior = [x, y, z];
      let confirmado = false;
      if (pendientes.length && t - pendientes[0] >= CONFIRMAR_MS) {
        pendientes.shift();
        confirmado = true;
      }
      if (filtrada === null) {
        filtrada = anteriorFiltrada = y;
        tAnterior = t;
        return false;
      }
      const dt = Math.max(1, t - tAnterior) / 1000;
      tAnterior = t;
      filtrada += (1 - Math.exp(-2 * Math.PI * FILTRO_HZ * dt)) * (y - filtrada);
      if (filtrada > anteriorFiltrada) subiendo = true;
      else if (subiendo && filtrada < anteriorFiltrada) {
        subiendo = false; // el máximo fue la lectura anterior
        if (anteriorFiltrada >= PASO_MIN && t - ultimoPaso >= ENTRE_PASOS_MIN_MS && t - ultimoGolpe > TRAS_GOLPE_MS) {
          ultimoPaso = t;
          pendientes.push(t);
        }
      }
      anteriorFiltrada = filtrada;
      return confirmado;
    },
  };
}
```

- [ ] **Step 4: Run it and see it pass**

Run (from `web/`): `npx vitest run test/salon/pasos.test.ts && npx tsc --noEmit -p .`
Expected: all tests in the file PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web/src/salon/pasos.ts web/test/salon/pasos.test.ts
git commit -m "feat(salon): pasos con el celular al pecho, sin contar los golpecitos"
```

### Task 4: Route follower (`recorrido.ts`)

**Files:**
- Create: `web/src/salon/recorrido.ts`
- Test: `web/test/salon/recorrido.test.ts`

- [ ] **Step 1: Write the failing test**

`web/test/salon/recorrido.test.ts`:

```ts
import { expect, test } from "vitest";
import { crearRecorrido, type RutaSalon } from "../../src/salon/recorrido";

/** ruta_recinto real, R1 → A47, perfil normal (2026-12-06), sin lat/lon ni campos que la demo no usa. */
const R1_A47: RutaSalon = {
  largo_m: 14.7,
  avisos: [{ a_m: 13.2, codigo: "silenciosa-a46", puesto: "A46", mensaje: "Cerca tienes una zona silenciosa si necesitas una pausa." }],
  puntos: [
    { x: 2.2, y: 6.9, baliza: "R1" },
    { x: 2.2, y: 9.0, baliza: null },
    { x: 8.8, y: 9.0, baliza: null },
    { x: 11.8, y: 9.0, baliza: null },
    { x: 14.8, y: 9.0, baliza: "R14" },
  ],
};
const nuevo = (ruta = R1_A47) => crearRecorrido({ ruta, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65 });
const pasos = (r: ReturnType<typeof nuevo>, n: number, rumbo: number | null) => Array.from({ length: n }, () => r.paso(rumbo));

test("al empezar dice adónde, cuánto y hacia dónde sale el camino respecto de donde mira", () => {
  expect(nuevo().inicio(0)).toBe("Vamos al puesto A 47, a 15 metros. El camino empieza a tu derecha.");
  expect(nuevo().inicio(90)).toBe("Vamos al puesto A 47, a 15 metros. El camino empieza al frente.");
});

test("el giro se dice una vez, 1,5 m antes del cruce", () => {
  const r = nuevo();
  r.inicio(0);
  expect(r.paso(90)).toEqual(["En el cruce, el camino sigue a tu izquierda."]); // el cruce está a 2,1 m
  expect(pasos(r, 3, 90).flat()).toEqual([]);
});

test("caminando en el rumbo de la ruta: aviso a la altura de su puesto y llegada", () => {
  const r = nuevo();
  r.inicio(0);
  pasos(r, 4, 90);
  const dichas: string[] = [];
  let n = 0;
  while (!r.llegado && n++ < 50) dichas.push(...r.paso(0));
  expect(dichas).toEqual([
    "A la altura de A 46: Cerca tienes una zona silenciosa si necesitas una pausa.",
    "Llegaste al puesto A 47.",
  ]);
  expect(r.recorrido).toBeLessThanOrEqual(r.largo);
  expect(r.paso(0)).toEqual([]);
  expect(r.codigoActual()).toBe("A47");
});

test("al llegar dice los avisos que quedaban, antes de la llegada", () => {
  const r = nuevo({ ...R1_A47, avisos: [{ ...R1_A47.avisos[0], a_m: 14.7 }] });
  r.inicio(0);
  pasos(r, 4, 90);
  const dichas = pasos(r, 30, 0).flat();
  expect(dichas.slice(-2)).toEqual([
    "A la altura de A 46: Cerca tienes una zona silenciosa si necesitas una pausa.",
    "Llegaste al puesto A 47.",
  ]);
});

test("si dobla antes de lo estimado (cerca del cruce y en el rumbo del tramo siguiente), pasa el cruce", () => {
  const r = nuevo();
  r.inicio(0);
  r.paso(90); // 0,65 m
  r.paso(0);
  expect(r.recorrido).toBeCloseTo(2.1 + 0.65);
});

test("pasos desviados no avanzan; al cuarto dice hacia dónde sigue el camino", () => {
  const r = nuevo();
  r.inicio(0);
  pasos(r, 4, 90);
  pasos(r, 4, 0);
  const antes = r.recorrido;
  expect(pasos(r, 3, 180).flat()).toEqual([]);
  expect(r.paso(180)).toEqual(["El camino sigue detrás de ti."]);
  expect(r.recorrido).toBe(antes);
  pasos(r, 3, 90);
  expect(r.paso(90)).toEqual(["El camino sigue a tu izquierda."]);
});

test("sin brújula (rumbo null) todo paso avanza", () => {
  const r = nuevo();
  r.inicio(null);
  let n = 0;
  while (!r.llegado) {
    r.paso(null);
    n++;
  }
  expect(n).toBe(22); // 21 pasos de 0,65 m = 13,65 m, a menos de 1 m del final
});

test("desde dónde pedir otra ruta: el origen, la última baliza pasada o el destino", () => {
  const ruta: RutaSalon = {
    largo_m: 6,
    avisos: [],
    puntos: [
      { x: 0, y: 0, baliza: "R1" },
      { x: 3, y: 0, baliza: "R2" },
      { x: 6, y: 0, baliza: null },
    ],
  };
  const r = nuevo(ruta);
  r.inicio(0);
  expect(r.codigoActual()).toBe("R1");
  pasos(r, 5, 0); // 3,25 m
  expect(r.codigoActual()).toBe("R2");
});

test("si ya está en el destino, lo dice", () => {
  const r = crearRecorrido({
    ruta: { largo_m: 0, puntos: [{ x: 2.2, y: 6.9, baliza: "R1" }], avisos: [] },
    origen: "R1",
    destino: "R1",
    nombre: "el escenario",
    largoPaso: 0.65,
  });
  expect(r.inicio(0)).toBe("Ya estás en el escenario.");
  expect(r.llegado).toBe(true);
});
```

- [ ] **Step 2: Run it and see it fail**

Run (from `web/`): `npx vitest run test/salon/recorrido.test.ts`
Expected: FAIL, cannot resolve `../../src/salon/recorrido`

- [ ] **Step 3: Implement**

`web/src/salon/recorrido.ts`:

```ts
import { direccion, normalizar, rumboTramo } from "./rumbo";

export type PuntoRuta = { x: number; y: number; baliza: string | null };
export type AvisoRuta = { codigo: string; puesto: string | null; mensaje: string; a_m: number };
export type RutaSalon = { largo_m: number; puntos: PuntoRuta[]; avisos: AvisoRuta[] };

/** El giro se anuncia a esta distancia del cruce; en ella, caminar ya en el rumbo del tramo siguiente pasa el cruce. */
export const ANTICIPO_GIRO_M = 1.5;
/** Un cambio de rumbo de más de esto entre dos tramos es un giro. */
export const GIRO_MIN = 30;
/** Un paso a más de esto del rumbo del tramo no avanza. */
export const DESVIO_MAX = 60;
/** Tras tantos pasos desviados seguidos se dice hacia dónde sigue el camino. */
export const PASOS_DESVIADOS = 4;
/** A esta distancia del final ya se llegó. */
export const LLEGADA_M = 1;

type Tramo = { desde: number; hasta: number; rumbo: number };

/** "el escenario" → "al escenario"; "la peluquería" → "a la peluquería". */
export const conA = (nombre: string) => (nombre.startsWith("el ") ? `al ${nombre.slice(3)}` : `a ${nombre}`);

/** "A47" → "A 47": la voz lo lee como letra y número. */
export const paraVoz = (codigo: string) => codigo.replace(/^([A-Z])(\d+)$/, "$1 $2");

export function crearRecorrido(o: { ruta: RutaSalon; origen: string; destino: string; nombre: string; largoPaso: number }) {
  const { ruta, origen, destino, nombre, largoPaso } = o;
  const tramos: Tramo[] = [];
  const codigos: { en: number; codigo: string }[] = [];
  let acum = 0;
  ruta.puntos.forEach((p, i) => {
    if (p.baliza) codigos.push({ en: acum, codigo: p.baliza });
    const q = ruta.puntos[i + 1];
    if (!q) return;
    const largo = Math.hypot(q.x - p.x, q.y - p.y);
    if (largo < 0.01) return;
    tramos.push({ desde: acum, hasta: acum + largo, rumbo: rumboTramo(p, q) });
    acum += largo;
  });
  const largo = acum;
  const giros = tramos.slice(1).flatMap((t, i) => {
    const giro = normalizar(t.rumbo - tramos[i].rumbo);
    return Math.abs(giro) > GIRO_MIN ? [{ en: t.desde, giro, dicho: false }] : [];
  });
  const avisos = [...ruta.avisos].sort((a, b) => a.a_m - b.a_m).map((a) => ({ ...a, dicho: false }));
  let d = 0;
  let desviados = 0;
  let llegado = false;

  const tramoEn = (x: number) => tramos.find((t) => x < t.hasta) ?? tramos[tramos.length - 1];
  const alineado = (t: Tramo, r: number) => Math.abs(normalizar(t.rumbo - r)) <= DESVIO_MAX;

  function frasesHasta(): string[] {
    const frases: string[] = [];
    // Al llegar se dicen también los avisos que quedaban (su a_m puede caer en el último metro).
    const llega = !llegado && d >= largo - LLEGADA_M;
    for (const g of giros)
      if (!g.dicho && d >= g.en - ANTICIPO_GIRO_M) {
        g.dicho = true;
        frases.push(`En el cruce, el camino sigue ${g.giro > 0 ? "a tu derecha" : "a tu izquierda"}.`);
      }
    for (const a of avisos)
      if (!a.dicho && (d >= a.a_m || llega)) {
        a.dicho = true;
        frases.push(a.puesto ? `A la altura de ${paraVoz(a.puesto)}: ${a.mensaje}` : a.mensaje);
      }
    if (llega) {
      llegado = true;
      frases.push(`Llegaste ${conA(nombre)}.`);
    }
    return frases;
  }

  return {
    /** Lo que se dice al recibir la ruta. `rumbo`: hacia dónde mira la persona en el plano (null: hacia el fondo). */
    inicio(rumbo: number | null): string {
      if (!tramos.length || largo <= LLEGADA_M) {
        llegado = true;
        return `Ya estás en ${nombre}.`;
      }
      const lado = direccion(tramos[0].rumbo - (rumbo ?? 0));
      return `Vamos ${conA(nombre)}, a ${Math.round(largo)} metros. El camino empieza ${lado}.`;
    },
    /** Un paso, caminando con `rumbo` en el plano (null: sin brújula, todo paso avanza). Devuelve lo que hay que decir. */
    paso(rumbo: number | null): string[] {
      if (llegado || !tramos.length) return [];
      let t = tramoEn(d);
      if (rumbo !== null && !alineado(t, rumbo)) {
        const siguiente = tramos[tramos.indexOf(t) + 1];
        if (siguiente && d >= t.hasta - ANTICIPO_GIRO_M && alineado(siguiente, rumbo)) {
          d = t.hasta; // dobló un poco antes de lo que se estimaba: ya está en el cruce
          t = siguiente;
        } else {
          desviados += 1;
          if (desviados < PASOS_DESVIADOS) return [];
          desviados = 0;
          return [`El camino sigue ${direccion(t.rumbo - rumbo)}.`];
        }
      }
      desviados = 0;
      d = Math.min(largo, d + largoPaso);
      return frasesHasta();
    },
    get recorrido() {
      return d;
    },
    get largo() {
      return largo;
    },
    get llegado() {
      return llegado;
    },
    /** Desde dónde pedir otra ruta: el destino si se llegó; si no, la última baliza pasada, o el origen. */
    codigoActual(): string {
      if (llegado) return destino;
      return codigos.filter((c) => c.en <= d).at(-1)?.codigo ?? origen;
    },
  };
}
```

- [ ] **Step 4: Run it and see it pass**

Run (from `web/`): `npx vitest run test/salon/recorrido.test.ts && npx tsc --noEmit -p .`
Expected: all tests in the file PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web/src/salon/recorrido.ts web/test/salon/recorrido.test.ts
git commit -m "feat(salon): seguir la ruta del salón con pasos y rumbo"
```

### Task 5: Route request (`ruta.ts`)

**Files:**
- Create: `web/src/salon/ruta.ts`
- Test: `web/test/salon/ruta.test.ts`

- [ ] **Step 1: Write the failing test**

`web/test/salon/ruta.test.ts`:

```ts
import { expect, test, vi } from "vitest";
import { pedirRuta, RECINTO } from "../../src/salon/ruta";

const responde = (cuerpo: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => cuerpo }));

test("pide ruta_recinto con el recinto, origen, destino y perfil, y devuelve la ruta", async () => {
  const ruta = { largo_m: 3, puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 3, y: 0, baliza: null }], avisos: [] };
  const f = responde(ruta);
  expect(await pedirRuta("R1", "A47", "neuro", f)).toEqual({ ruta });
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/rest\/v1\/rpc\/ruta_recinto$/);
  expect(JSON.parse(init.body as string)).toEqual({ recinto: RECINTO, origen: "R1", destino: "A47", perfil: "neuro" });
});

test("errores del backend, HTTP y de red", async () => {
  expect(await pedirRuta("R1", "A47", "normal", responde({ error: "sin_ruta" }))).toEqual({ error: "sin_ruta" });
  expect(await pedirRuta("R1", "Z9", "normal", responde({ error: "punto_desconocido", codigo: "Z9" }))).toEqual({ error: "punto_desconocido" });
  expect(await pedirRuta("R1", "A47", "normal", responde({ error: "recinto_desconocido" }))).toEqual({ error: "otro" });
  expect(await pedirRuta("R1", "A47", "normal", responde({}, false))).toEqual({ error: "otro" });
  const caida = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  expect(await pedirRuta("R1", "A47", "normal", caida)).toEqual({ error: "red" });
});
```

- [ ] **Step 2: Run it and see it fail**

Run (from `web/`): `npx vitest run test/salon/ruta.test.ts`
Expected: FAIL, cannot resolve `../../src/salon/ruta`

- [ ] **Step 3: Implement**

`web/src/salon/ruta.ts`:

```ts
// Pide la ruta del salón a `ruta_recinto` (Supabase, PR #14). Misma URL y clave publicable que cerca/backend.ts,
// sin importarlo: la demo no toca la app.
import type { RutaSalon } from "./recorrido";

export const RECINTO = "auditorio-demo";
const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL ?? "https://kfysmokfvcqryupexher.supabase.co";
const CLAVE = import.meta.env.VITE_SUPABASE_KEY ?? "sb_publishable_o6QiWer6IxVhgxqA6NgLEQ_TzC8iZ3E";
/** Sin respuesta en esto, se da por perdida. */
export const ESPERA_MAX_MS = 10_000;

export type ErrorRuta = "sin_ruta" | "punto_desconocido" | "red" | "otro";
export type RespuestaRuta = { ruta: RutaSalon } | { error: ErrorRuta };
type Fetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export const FRASES_ERROR: Record<ErrorRuta, string> = {
  sin_ruta: "No encontré un camino hasta ahí.",
  punto_desconocido: "Ese lugar no está en el plano del salón.",
  red: "No pude pedir la ruta. Intenta de nuevo.",
  otro: "No pude pedir la ruta. Intenta de nuevo.",
};

export async function pedirRuta(origen: string, destino: string, perfil: string, f: Fetch = fetch): Promise<RespuestaRuta> {
  let respuesta: { ok: boolean; json(): Promise<unknown> };
  try {
    respuesta = await f(`${URL_SUPABASE}/rest/v1/rpc/ruta_recinto`, {
      method: "POST",
      headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recinto: RECINTO, origen, destino, perfil }),
      signal: AbortSignal.timeout(ESPERA_MAX_MS),
    });
  } catch {
    return { error: "red" };
  }
  if (!respuesta.ok) return { error: "otro" };
  let cuerpo: { error?: string; puntos?: unknown };
  try {
    cuerpo = (await respuesta.json()) as typeof cuerpo;
  } catch {
    return { error: "otro" };
  }
  if (cuerpo.error === "sin_ruta" || cuerpo.error === "punto_desconocido") return { error: cuerpo.error };
  if (cuerpo.error || !Array.isArray(cuerpo.puntos)) return { error: "otro" };
  return { ruta: cuerpo as RutaSalon };
}
```

- [ ] **Step 4: Run it and see it pass**

Run (from `web/`): `npx vitest run test/salon/ruta.test.ts && npx tsc --noEmit -p .`
Expected: all tests in the file PASS; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web/src/salon/ruta.ts web/test/salon/ruta.test.ts
git commit -m "feat(salon): pedir ruta_recinto"
```

### Task 6: The page (`salon.html`, `salon.ts`, Vite entry)

**Files:**
- Create: `web/salon.html`
- Create: `web/src/salon/salon.ts`
- Modify: `web/vite.config.ts` (the `input` object, after `"captura-golpes"`)

No unit tests for the wiring (spec §8): it is checked in the browser with simulated sensors in Step 5.

- [ ] **Step 1: Add the Vite entry**

In `web/vite.config.ts`, inside `build.rollupOptions.input`, after the `"captura-golpes"` line, add:

```ts
        // Demo del salón de la hackathon (una sola vez): no es parte de la app.
        salon: resolve(import.meta.dirname, "salon.html"),
```

- [ ] **Step 2: Create the page**

`web/salon.html`:

```html
<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#111111" />
    <title>Rovalia: demo del salón</title>
    <style>
      :root {
        color-scheme: dark;
        font-family: system-ui, sans-serif;
        background: #111;
        color: #fff;
      }
      html {
        touch-action: manipulation;
      }
      body {
        margin: 0;
      }
      main {
        max-width: 40rem;
        margin: 0 auto;
        padding: 1rem;
        min-height: 100dvh;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      #boton {
        flex: 1;
        min-height: 40vh;
        font-size: 2.2rem;
        font-weight: 700;
        border: 0;
        border-radius: 1rem;
        background: #ffd400;
        color: #111;
      }
      #frase {
        font-size: 1.6rem;
        line-height: 1.35;
        margin: 0;
      }
      #estado {
        font-size: 0.9rem;
        color: #aaa;
        margin: 0;
      }
    </style>
  </head>
  <body>
    <main>
      <h1 hidden>Demo del salón</h1>
      <button id="boton" type="button">Empezar</button>
      <p id="frase" aria-live="polite"></p>
      <p id="estado"></p>
    </main>
    <script type="module" src="./src/salon/salon.ts"></script>
  </body>
</html>
```

- [ ] **Step 3: Create the wiring**

`web/src/salon/salon.ts`:

```ts
// Demo del salón (una sola vez, en la hackathon): de un punto fijo a varios destinos, con pasos y brújula sobre la ruta.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md. No toca la guía: solo importa sus módulos.
// Parámetros: ?desde=R1 (o un puesto) · ?perfil=normal|neuro|silla|mayor|ciego · ?paso=0.65 (m) · ?brujula=no
import { elegirVoz } from "../guia/audio";
import { crearEscucha, fraseDeErrorEscucha } from "../guia/escucha";
import { crearRelojLecturas, intervaloMs, sensorGolpes } from "../guia/golpecitos";
import { destinoDe, type Destino } from "./destinos";
import { crearDetectorPasos } from "./pasos";
import { crearRecorrido, paraVoz } from "./recorrido";
import { lecturaBrujula, normalizar, promedioCircular } from "./rumbo";
import { FRASES_ERROR, pedirRuta } from "./ruta";

const parametros = new URLSearchParams(location.search);
const PERFIL = parametros.get("perfil") ?? "normal";
const LARGO_PASO = Number(parametros.get("paso")) || 0.65;
const CON_BRUJULA = parametros.get("brujula") !== "no";
const DESDE = (parametros.get("desde") ?? "R1").toUpperCase();
/** La brújula promedia las lecturas de este último lapso. */
const VENTANA_BRUJULA_MS = 500;

const NO_CONOZCO =
  "No conozco ese lugar del salón. Puedes pedir la zona silenciosa, la peluquería, el escenario o un puesto, como el A 47.";
const SIN_SENSOR = "Sin permiso para el sensor de movimiento no puedo contar tus pasos ni oír los golpecitos.";
const bienvenida = () =>
  `${DESDE === "R1" ? "Estás junto al escenario" : `Estás en ${paraVoz(DESDE)}`}, mirando hacia el fondo del salón. ` +
  "Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir.";

const boton = document.querySelector<HTMLButtonElement>("#boton")!;
const frase = document.querySelector<HTMLElement>("#frase")!;
const estado = document.querySelector<HTMLElement>("#estado")!;

// Voz: las frases se encolan (en la demo cada una importa); `cortar` vacía la cola primero.
let voz: SpeechSynthesisVoice | null = null;
const elegir = () => (voz = elegirVoz(speechSynthesis.getVoices()));
elegir();
speechSynthesis.addEventListener("voiceschanged", elegir);
function decir(texto: string, cortar = false) {
  frase.textContent = texto;
  if (cortar) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  if (voz) u.voice = voz;
  u.lang = voz?.lang ?? "es-CL";
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

let audio: AudioContext | null = null;
function pitido() {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = 880;
  g.gain.value = 0.2;
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.15);
}

// Brújula: rumbo de la persona en el plano, 0 = hacia el fondo (la lectura al empezar).
const lecturas: { t: number; g: number }[] = [];
let referencia: number | null = null;
function alOrientar(e: Event) {
  const g = lecturaBrujula(e as unknown as Parameters<typeof lecturaBrujula>[0]);
  if (g === null) return;
  const t = performance.now();
  lecturas.push({ t, g });
  while (t - lecturas[0].t > VENTANA_BRUJULA_MS) lecturas.shift();
}
const brujula = () => promedioCircular(lecturas.map((l) => l.g));
function rumboActual(): number | null {
  if (!CON_BRUJULA || referencia === null) return null;
  const b = brujula();
  return b === null ? null : normalizar(b - referencia);
}

// Pasos y recorrido.
let recorrido: ReturnType<typeof crearRecorrido> | null = null;
let escuchando = false;
let nPasos = 0;
const detector = crearDetectorPasos();
const reloj = crearRelojLecturas();
function alMover(e: Event) {
  const m = e as DeviceMotionEvent;
  const a = m.acceleration;
  if (!a || a.x == null || a.y == null || a.z == null) return;
  if (!detector.leer(reloj(m.timeStamp, intervaloMs(m.interval)), a.x, a.y, a.z) || escuchando) return;
  nPasos += 1;
  for (const f of recorrido?.paso(rumboActual()) ?? []) decir(f);
  mostrarEstado();
}

function mostrarEstado() {
  const r = rumboActual();
  const avance = recorrido ? `${recorrido.recorrido.toFixed(1)} / ${recorrido.largo.toFixed(1)} m` : "sin ruta";
  const rumbo = r === null ? "sin brújula" : `rumbo ${Math.round(r)}°`;
  estado.textContent = `${nPasos} pasos · ${avance} · ${rumbo} · paso ${LARGO_PASO} m · perfil ${PERFIL}`;
}

// Pedidos.
const escucha = crearEscucha();
async function hablar() {
  if (escuchando) return escucha.cancelar();
  escuchando = true;
  speechSynthesis.cancel();
  pitido();
  frase.textContent = "Te escucho…";
  const r = await escucha.escuchar();
  escuchando = false;
  if ("error" in r) {
    const f = fraseDeErrorEscucha(r.error);
    if (f) decir(f);
    return;
  }
  await pedir(r.textos);
}

async function pedir(textos: string[]) {
  const destino = textos.map(destinoDe).find((d): d is Destino => d !== null);
  if (!destino) return decir(NO_CONOZCO);
  const origen = recorrido?.codigoActual() ?? DESDE;
  const r = await pedirRuta(origen, destino.codigo, PERFIL);
  if ("error" in r) return decir(FRASES_ERROR[r.error]);
  recorrido = crearRecorrido({ ruta: r.ruta, origen, destino: destino.codigo, nombre: destino.nombre, largoPaso: LARGO_PASO });
  decir(recorrido.inicio(rumboActual()), true);
  mostrarEstado();
}

// Empezar: el único toque obligatorio. iOS pide los permisos y habilita voz y audio dentro de un toque.
const golpes = sensorGolpes();
let empezado = false;
function empezar() {
  empezado = true;
  const movimiento = golpes.pedirPermiso();
  const DO = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  const orientacion = DO?.requestPermission ? DO.requestPermission().catch(() => "denied") : Promise.resolve("granted");
  audio = new AudioContext();
  void audio.resume();
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  golpes.vigilar(() => void hablar());
  void Promise.all([movimiento, orientacion]).then(([conMovimiento, conOrientacion]) => {
    addEventListener("devicemotion", alMover);
    if (conOrientacion === "granted") {
      addEventListener("deviceorientation", alOrientar);
      addEventListener("deviceorientationabsolute", alOrientar);
    }
    boton.textContent = "Hablar";
    decir(conMovimiento ? bienvenida() : SIN_SENSOR, true);
    // "Mirando al fondo" = la brújula cuando ya llegaron lecturas.
    setTimeout(() => {
      referencia = brujula();
      mostrarEstado();
    }, 700);
  });
}

boton.addEventListener("click", () => (empezado ? void hablar() : empezar()));
setInterval(mostrarEstado, 500);
mostrarEstado();
```

Notes on choices that look odd:
- The voice is the browser's speech synthesis directly, with `elegirVoz` from the guide, not `crearVoz`: `crearVoz` drops a phrase when another is playing, and in the demo every phrase (turn, notice, arrival) must be heard, so they queue.
- Steps are ignored while listening, so the person can stop and ask without moving along the route.
- `referencia` (the compass reading meaning "facing the back wall") is taken 700 ms after permissions, once readings have arrived. Without readings `rumboActual()` is null and every step advances (same as `?brujula=no`).

- [ ] **Step 4: Type-check and build**

Run: `npx tsc --noEmit -p . && npm run build`
Expected: no tsc output; the build lists `dist/salon.html` and a `dist/assets/salon-*.js` of about 7 kB.

- [ ] **Step 5: Check it in the browser with simulated sensors**

Start the dev server (`npm run dev -- --port 5199`, or the `rovalia-guia-trayecto` entry of `C:\Dev\hackinfra\.claude\launch.json` in the built-in browser) and open `http://localhost:5199/salon.html`. **Wait for the page to load fully** (the button must read "Empezar"), then run in the page:

```js
window.__dicho = [];
speechSynthesis.speak = (u) => { if (u.text) window.__dicho.push(u.text); };
if (window.DeviceMotionEvent) DeviceMotionEvent.requestPermission = async () => "granted";
if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = async () => "granted";
window.__texto = "llévame a la zona silenciosa";
const P = (window.SpeechRecognition || window.webkitSpeechRecognition).prototype;
P.start = function () { setTimeout(() => { this.onaudiostart?.(); this.onresult?.({ results: [[{ transcript: window.__texto }]] }); this.onend?.(); }, 50); };
P.abort = function () {}; P.stop = function () {};
window.__rumbo = 200; // brújula: 200° = mirando al fondo
setInterval(() => { const e = new Event("deviceorientation"); e.webkitCompassHeading = window.__rumbo; dispatchEvent(e); }, 50);
const caminar = (ms) => new Promise((ok) => { const t0 = performance.now(); const id = setInterval(() => { const t = performance.now() - t0; const e = new Event("devicemotion"); e.acceleration = { x: 0, y: Math.sin(2 * Math.PI * 1.8 * t / 1000), z: 0 }; e.interval = 16; dispatchEvent(e); if (t > ms) { clearInterval(id); ok(); } }, 16); });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const boton = document.querySelector("#boton");
boton.click(); await esperar(1200);          // Empezar
boton.click(); await esperar(2500);          // Hablar: "llévame a la zona silenciosa"
window.__rumbo = 290; await caminar(2500);   // gira a la derecha y camina
window.__rumbo = 200; await caminar(12000); await esperar(1000); // hacia el fondo
window.__texto = "llévame al escenario";
boton.click(); await esperar(2500);
window.__dicho;
```

Expected (`__dicho`, the backend is live):
1. "Estás junto al escenario, mirando hacia el fondo del salón. Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir."
2. "Vamos a la zona silenciosa, a 12 metros. El camino empieza a tu derecha."
3. "En el cruce, el camino sigue a tu izquierda."
4. "Llegaste a la zona silenciosa."
5. "Vamos al escenario, a 12 metros. El camino empieza …" (the second route starts from A46: chaining works)

The presenter line shows steps, `d / largo`, heading and parameters.

- [ ] **Step 6: Commit**

```bash
git add web/salon.html web/src/salon/salon.ts web/vite.config.ts
git commit -m "feat(salon): página de la demo del salón"
```

### Task 7: Publish the preview

**Files:** none.

- [ ] **Step 1: Run every test, type-check and build**

Run: `npx vitest run --exclude test/guia/a11y.test.ts --exclude test/cerca/a11y.test.ts && npx tsc --noEmit -p . && npm run build`
Expected: all test files pass (the existing ones plus the five in `test/salon/`); no file in `dist/` exceeds 24 MB (the largest is the ort wasm, ~14.8 MB).

- [ ] **Step 2: Deploy to the `salon` preview branch (never `main`)**

Run: `npx wrangler@4 pages deploy dist --project-name rovalia-guia --branch salon --commit-dirty=true`
Expected: "Deployment alias URL: https://salon.rovalia-guia.pages.dev". Open `https://salon.rovalia-guia.pages.dev/salon` and check that the "Empezar" button shows.

### Task 8: Rehearsal in the hall (the person running the demo, with the iPhone)

**Files:** none (only URL parameters change).

- [ ] **Step 1: Compass.** Open `https://salon.rovalia-guia.pages.dev/salon` at R1, phone upright against the chest, camera forward, facing the back wall. Tap Empezar and allow "Movimiento y orientación". Turn 90° right: the presenter line must show about `rumbo 90°`; facing the stage, about `180°`. If the heading does not follow the camera, use `?brujula=no` (every step advances, no deviation warnings).
- [ ] **Step 2: Step length.** Walk the aisle from R1 to R2 (6.6 m on the plan) and read the step count `n` on the presenter line. Set `?paso=` to `6.6 / n` rounded to two decimals (it absorbs both the real step length and any steps the detector misses).
- [ ] **Step 3: Knocks.** Two knocks on the back must beep and open listening; say "llévame a la zona silenciosa".
- [ ] **Step 4: Scenarios.** With the final `?paso=` run: R1 → zona silenciosa → peluquería → escenario; then `?perfil=neuro` R1 → A47; then switch the accident on or off from the panel and ask again: the new route must differ.
