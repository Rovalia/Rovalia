# Guía por voz (parte 3) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la persona guiada pide cosas hablando ("llévame al punto de silencio más cercano", "cuánto falta", "repite", "pausa", "sigue") con un toque doble en la pantalla, y la guía responde o arma un trayecto nuevo hasta el lugar pedido.

**Architecture:** módulos puros y probados por separado (`pedidos`, `dobleToque`, `atender`, `escucha`, `destinos`), cambios chicos en los módulos que ya existen (`navegacion`, `reparto`, `audio`, `almacen`) y una sola integración en `guia.ts`. La pantalla de la guía pasa a ser un botón grande "Hablar con la guía".

**Tech Stack:** TypeScript, Vite 8, Vitest 5, Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), Supabase RPC (`ruta`, `safepoint_cercano`, `capas`).

**Spec:** `docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md`.

---

## Cómo trabajar

- Worktree `C:\Dev\Rovalia-guia-trayecto`, rama `guia-trayecto`. Todos los comandos se corren desde `web/`.
- Pruebas: `npx vitest run --exclude test/guia/a11y.test.ts --exclude test/cerca/a11y.test.ts`. Antes de empezar: 215 pasan, en 17 archivos.
- Los tests de jsdom (`a11y.test.ts`) no corren con el Node 22.14 de este notebook (undici). Igual tienen que compilar: `npx tsc --noEmit -p .`.
- Build: `npm run build`. Ningún archivo de `dist` puede pasar de 24 MB.
- **No hacer push.** Commits en español, con el estilo "Guía: …".
- Rovalia describe, nunca ordena. Ninguna frase dice "cruza", "baja", "sube", "camina", "avanza", "gira", "dobla", "sigue", "vuelve" ni "regresa".

## Archivos

| Archivo | Qué hace |
|---|---|
| `web/src/guia/pedidos.ts` (nuevo) | Texto reconocido → `Pedido`. Puro. |
| `web/src/guia/dobleToque.ts` (nuevo) | Toques → "escuchar sí/no". Puro. |
| `web/src/guia/atender.ts` (nuevo) | `Pedido` + estado de la guía → frase y acción. Puro. |
| `web/src/guia/escucha.ts` (nuevo) | Envuelve el reconocedor del navegador: 6 s, errores → frases. |
| `web/src/guia/destinos.ts` (nuevo) | Busca el lugar pedido, pide la ruta y arma el trayecto. |
| `web/src/guia/navegacion.ts` | `restanteM()` y la opción `sinInicio`. |
| `web/src/guia/reparto.ts` | `escuchando(si)`. |
| `web/src/guia/audio.ts` | `vozConMemoria()` y el tono "escuchando". |
| `web/src/trayecto/almacen.ts` | `guardarUltimoPerfil` / `leerUltimoPerfil`. |
| `web/src/cerca/cerca.js` | "Guiarme" guarda el último perfil. |
| `web/src/guia/guia.ts` | La pantalla nueva, el toque doble, escuchar, atender, buscar y `ponerTrayecto`. |
| `web/guia.html` | Estilos del botón grande. |
| `web/test/guia/sinOrdenes.ts` (nuevo) | Ayuda de prueba: ninguna frase da órdenes. |

Dos cambios respecto del spec, ya anotados en él:
- "Repite" no vive en el reparto (el reparto solo existe con trayecto). La voz de la guía la recuerda: `vozConMemoria()` en `audio.ts`.
- La navegación de un trayecto pedido por voz se crea con `{ sinInicio: true }`: `{ nueva: true }` igual diría "Ruta nueva de 350 metros." justo después de "Te llevo a …, a 350 metros.".

---

### Task 1: `pedidos.ts`: qué entiende

**Files:**
- Create: `web/src/guia/pedidos.ts`
- Test: `web/test/guia/pedidos.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// web/test/guia/pedidos.test.ts
import { expect, test } from "vitest";
import { entenderPedido, normalizar, type LugarPedido, type Pedido } from "../../src/guia/pedidos";

const ir = (lugar: LugarPedido): Pedido => ({ tipo: "ir", lugar });
const cuanto: Pedido = { tipo: "cuanto_falta" };
const repite: Pedido = { tipo: "repite" };
const pausa: Pedido = { tipo: "pausa" };
const sigue: Pedido = { tipo: "sigue" };
const nada: Pedido = { tipo: "no_entendi" };

test("normalizar: minúsculas, sin tildes, sin signos ni 'por favor'", () => {
  expect(normalizar("¿Dónde hay un BAÑO, por favor?")).toBe("donde hay un bano");
  expect(normalizar("  Llévame   al punto de silencio. ")).toBe("llevame al punto de silencio");
});

test.each<[string, Pedido]>([
  ["Llévame al punto de silencio más cercano", ir("pausa")],
  ["llevame al punto de silencio mas cercano", ir("pausa")],
  ["Quiero ir a un lugar de pausa, por favor", ir("pausa")],
  ["lugar de pausa", ir("pausa")],
  ["necesito un lugar tranquilo", ir("pausa")],
  ["¿Dónde hay una sala de calma?", ir("pausa")],
  ["silencio", ir("pausa")],
  ["llévame a un safepoint", ir("pausa")],
  ["¿Dónde hay un baño?", ir("bano")],
  ["BAÑO", ir("bano")],
  ["necesito ir al bano", ir("bano")],
  ["llévame al ascensor del metro", ir("ascensor")],
  ["un elevador", ir("ascensor")],
  ["quiero sentarme", ir("banca")],
  ["¿hay una banca cerca?", ir("banca")],
  ["busco un asiento", ir("banca")],
  ["llévame a la parada", ir("parada")],
  ["¿Dónde está el paradero?", ir("parada")],
  ["para la micro", ir("parada")],
  ["¿Cuánto falta?", cuanto],
  ["cuanto queda", cuanto],
  ["¿cuántos metros faltan?", cuanto],
  ["¿falta mucho?", cuanto],
  ["Repite", repite],
  ["¿qué dijiste?", repite],
  ["otra vez por favor", repite],
  ["Pausa", pausa],
  ["pausa la guía", pausa],
  ["detente", pausa],
  ["para", pausa],
  ["alto", pausa],
  ["sigue", sigue],
  ["continúa la guía", sigue],
  ["reanuda", sigue],
  ["hola cómo estás", nada],
  ["", nada],
])("%s", (texto, esperado) => {
  expect(entenderPedido([texto])).toEqual(esperado);
});

test("con alternativas, gana la primera que se entiende", () => {
  expect(entenderPedido(["pausa la gula", "pausa la guía"])).toEqual(pausa);
  expect(entenderPedido(["hola", "dónde hay un baño", "repite"])).toEqual(ir("bano"));
  expect(entenderPedido([])).toEqual(nada);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/guia/pedidos.test.ts`
Expected: FAIL, no se encuentra `../../src/guia/pedidos`.

- [ ] **Step 3: Write minimal implementation**

```ts
// web/src/guia/pedidos.ts
// Lo que la persona pide hablando, como lista cerrada. Puro: el texto ya viene del reconocedor.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §3
export type LugarPedido = "pausa" | "bano" | "ascensor" | "banca" | "parada";
export type Pedido =
  | { tipo: "ir"; lugar: LugarPedido }
  | { tipo: "cuanto_falta" | "repite" | "pausa" | "sigue" }
  | { tipo: "no_entendi" };

/** Minúsculas, sin tildes (la ñ queda "n"), sin signos ni "por favor", con un espacio entre palabras. */
export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\bpor favor\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Los lugares van antes que "pausa": "lugar de pausa" es un lugar, no la pausa de la guía. */
const LUGARES: [LugarPedido, string[]][] = [
  ["pausa", ["punto de silencio", "lugar de pausa", "lugar tranquilo", "lugar de calma", "sala de calma", "silencio", "safepoint", "safe point"]],
  ["bano", ["bano", "banos"]],
  ["ascensor", ["ascensor", "ascensores", "elevador", "elevadores"]],
  ["banca", ["banca", "bancas", "asiento", "asientos", "sentarme"]],
  ["parada", ["parada", "paradas", "paradero", "paraderos", "micro", "micros", "bus", "buses"]],
];
const CUANTO = ["cuanto falta", "cuanto me falta", "cuanto queda", "cuanto me queda", "cuantos metros", "falta mucho"];
const REPITE = ["repite", "repitelo", "repetir", "que dijiste", "otra vez"];
const PAUSA = ["pausa", "pausar", "detente", "para", "alto"];
const SIGUE = ["sigue", "seguir", "continua", "continuar", "reanuda"];

/** La frase aparece con palabras enteras. */
const tiene = (texto: string, frase: string) => ` ${texto} `.includes(` ${frase} `);

function entenderUno(texto: string): Pedido {
  const t = normalizar(texto);
  if (!t) return { tipo: "no_entendi" };
  for (const [lugar, frases] of LUGARES) {
    if (frases.some((f) => tiene(t, f))) return { tipo: "ir", lugar };
  }
  if (CUANTO.some((f) => tiene(t, f))) return { tipo: "cuanto_falta" };
  if (REPITE.some((f) => tiene(t, f))) return { tipo: "repite" };
  // "Pausa" y "sigue" solo si es todo lo que se dijo, con o sin "la guía".
  const solo = t.replace(/\b(la )?guia\b/g, " ").replace(/\s+/g, " ").trim();
  if (PAUSA.includes(solo)) return { tipo: "pausa" };
  if (SIGUE.includes(solo)) return { tipo: "sigue" };
  return { tipo: "no_entendi" };
}

/** Prueba las alternativas del reconocedor en orden y se queda con la primera que entiende. */
export function entenderPedido(textos: readonly string[]): Pedido {
  for (const texto of textos) {
    const p = entenderUno(texto);
    if (p.tipo !== "no_entendi") return p;
  }
  return { tipo: "no_entendi" };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/guia/pedidos.test.ts`
Expected: PASS (todas).

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/pedidos.ts web/test/guia/pedidos.test.ts
git commit -m "Guía: entender pedidos hablados (lista cerrada)"
```

---

### Task 2: `dobleToque.ts`: cuándo escuchar

**Files:**
- Create: `web/src/guia/dobleToque.ts`
- Test: `web/test/guia/dobleToque.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// web/test/guia/dobleToque.test.ts
import { expect, test } from "vitest";
import { crearDobleToque, DOBLE_TOQUE_MS, DOBLE_TOQUE_PX, SIN_DEDO_MS } from "../../src/guia/dobleToque";

/** Un toque con el dedo: pointerdown y pointerup en el mismo lugar. Devuelve si fue toque doble. */
function toque(d: ReturnType<typeof crearDobleToque>, t: number, x = 100, y = 100) {
  d.abajo(t);
  return d.arriba(t + 50, x, y);
}

test("dos toques rápidos y cercanos son un toque doble; uno solo no", () => {
  const d = crearDobleToque();
  expect(toque(d, 0)).toBe(false);
  expect(toque(d, 250, 110, 105)).toBe(true);
});

test("lentos o lejos no cuentan", () => {
  const lento = crearDobleToque();
  toque(lento, 0);
  expect(toque(lento, DOBLE_TOQUE_MS + 50)).toBe(false);
  const lejos = crearDobleToque();
  toque(lejos, 0, 100, 100);
  expect(toque(lejos, 200, 100 + DOBLE_TOQUE_PX + 1, 100)).toBe(false);
});

test("el segundo toque de un par lento o lejano puede empezar otro par", () => {
  const d = crearDobleToque();
  toque(d, 0);
  expect(toque(d, 1000)).toBe(false);
  expect(toque(d, 1200)).toBe(true);
});

test("un tercer toque no arma otro toque doble con el segundo", () => {
  const d = crearDobleToque();
  toque(d, 0);
  expect(toque(d, 200)).toBe(true);
  expect(toque(d, 400)).toBe(false);
  expect(toque(d, 600)).toBe(true);
});

test("un click sin pointerdown reciente (lector de pantalla o teclado) cuenta al tiro", () => {
  const d = crearDobleToque();
  expect(d.click(1000)).toBe(true);
  d.abajo(5000);
  expect(d.click(5000 + SIN_DEDO_MS + 1)).toBe(true);
});

test("el click que sigue a un toque con el dedo no cuenta", () => {
  const d = crearDobleToque();
  d.abajo(0);
  d.arriba(50, 100, 100);
  expect(d.click(60)).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/guia/dobleToque.test.ts`
Expected: FAIL, no se encuentra el módulo.

- [ ] **Step 3: Write minimal implementation**

```ts
// web/src/guia/dobleToque.ts
// Cuándo empezar a escuchar: un toque doble con el dedo, o el click que manda el lector de pantalla o el teclado.
// Un toque simple no hace nada: un roce contra la ropa no lo activa. Spec: …-guia-voz-design.md §2.2
export const DOBLE_TOQUE_MS = 350;
export const DOBLE_TOQUE_PX = 40;
/** Un click sin `pointerdown` en este tiempo no vino de un dedo: lo mandó TalkBack, VoiceOver o el teclado. */
export const SIN_DEDO_MS = 500;

export function crearDobleToque() {
  let ultimoAbajo = -Infinity;
  let previo: { t: number; x: number; y: number } | null = null;
  return {
    abajo(t: number): void {
      ultimoAbajo = t;
    },
    /** Devuelve true si este toque cierra un toque doble. Después de uno, se empieza de cero. */
    arriba(t: number, x: number, y: number): boolean {
      if (previo && t - previo.t < DOBLE_TOQUE_MS && Math.hypot(x - previo.x, y - previo.y) < DOBLE_TOQUE_PX) {
        previo = null;
        return true;
      }
      previo = { t, x, y };
      return false;
    },
    /** Devuelve true si el click no vino de un dedo (y por eso cuenta solo). */
    click(t: number): boolean {
      return t - ultimoAbajo > SIN_DEDO_MS;
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/guia/dobleToque.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/dobleToque.ts web/test/guia/dobleToque.test.ts
git commit -m "Guía: toque doble para hablar con la guía"
```

---

### Task 3: `atender.ts`: qué hace con cada pedido

**Files:**
- Create: `web/src/guia/atender.ts`
- Create: `web/test/guia/sinOrdenes.ts`
- Test: `web/test/guia/atender.test.ts`

Depende de la Task 1 (tipos de `pedidos.ts`).

- [ ] **Step 1: Write the test helper and the failing test**

```ts
// web/test/guia/sinOrdenes.ts
// Rovalia describe, nunca ordena: ninguna frase manda a moverse.
import { expect } from "vitest";

export const ORDENES = /\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue|vuelve|regresa)\b/i;

export function esperarSinOrdenes(frases: readonly string[]): void {
  expect(frases.length).toBeGreaterThan(0);
  for (const f of frases) expect(f).not.toMatch(ORDENES);
}
```

```ts
// web/test/guia/atender.test.ts
import { expect, test } from "vitest";
import { atenderPedido, FRASE_NO_ENTENDI, todasLasFrasesAtender, type EstadoPedido } from "../../src/guia/atender";
import { esperarSinOrdenes } from "./sinOrdenes";

const estado = (cambios: Partial<EstadoPedido> = {}): EstadoPedido => ({
  activo: true, restanteM: 318, destino: "Biblioteca", ultimaFrase: "Silla en el camino.", enLinea: true, ...cambios,
});

test("cuánto falta: con trayecto, la distancia redondeada como en la navegación", () => {
  expect(atenderPedido({ tipo: "cuanto_falta" }, estado())).toEqual({ decir: "Faltan 320 metros hasta Biblioteca.", accion: null });
});

test("cuánto falta: sin trayecto", () => {
  expect(atenderPedido({ tipo: "cuanto_falta" }, estado({ restanteM: null, destino: null }))).toEqual({
    decir: "No hay un trayecto en curso.", accion: null,
  });
});

test("repite: la última frase, o que todavía no dijo nada", () => {
  expect(atenderPedido({ tipo: "repite" }, estado())).toEqual({ decir: "Silla en el camino.", accion: null });
  expect(atenderPedido({ tipo: "repite" }, estado({ ultimaFrase: null }))).toEqual({ decir: "Todavía no dije nada.", accion: null });
});

test("pausa: activa se pausa; en pausa lo dice", () => {
  expect(atenderPedido({ tipo: "pausa" }, estado())).toEqual({ decir: "Guía en pausa.", accion: "pausar" });
  expect(atenderPedido({ tipo: "pausa" }, estado({ activo: false }))).toEqual({ decir: "La guía ya está en pausa.", accion: null });
});

test("sigue: en pausa empieza (sin frase: empezar dice su inicio); activa lo dice", () => {
  expect(atenderPedido({ tipo: "sigue" }, estado({ activo: false }))).toEqual({ decir: null, accion: "seguir" });
  expect(atenderPedido({ tipo: "sigue" }, estado())).toEqual({ decir: "La guía ya está funcionando.", accion: null });
});

test("ir: sin conexión no busca; con conexión dice qué busca y busca", () => {
  expect(atenderPedido({ tipo: "ir", lugar: "bano" }, estado({ enLinea: false }))).toEqual({
    decir: "Sin conexión no puedo buscar lugares todavía.", accion: null,
  });
  expect(atenderPedido({ tipo: "ir", lugar: "pausa" }, estado())).toEqual({ decir: "Buscando un lugar de pausa.", accion: { buscar: "pausa" } });
  expect(atenderPedido({ tipo: "ir", lugar: "bano" }, estado())).toEqual({ decir: "Buscando un baño.", accion: { buscar: "bano" } });
  expect(atenderPedido({ tipo: "ir", lugar: "ascensor" }, estado()).decir).toBe("Buscando un ascensor.");
  expect(atenderPedido({ tipo: "ir", lugar: "banca" }, estado()).decir).toBe("Buscando una banca.");
  expect(atenderPedido({ tipo: "ir", lugar: "parada" }, estado()).decir).toBe("Buscando una parada.");
});

test("no entendí: dice lo que se puede pedir", () => {
  expect(atenderPedido({ tipo: "no_entendi" }, estado())).toEqual({ decir: FRASE_NO_ENTENDI, accion: null });
  expect(FRASE_NO_ENTENDI).toBe("No entendí. Puedes pedir un lugar de pausa, un baño, cuánto falta, repetir, pausa o seguir.");
});

test("ninguna frase de los pedidos da órdenes", () => {
  esperarSinOrdenes(todasLasFrasesAtender());
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/guia/atender.test.ts`
Expected: FAIL, no se encuentra el módulo.

- [ ] **Step 3: Write minimal implementation**

```ts
// web/src/guia/atender.ts
// Qué hace la guía con cada pedido hablado. Puro: la pantalla le pasa el estado y ejecuta la acción.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §4
import { redondearMetros } from "./navegacion";
import type { LugarPedido, Pedido } from "./pedidos";

export type Accion = "pausar" | "seguir" | { buscar: LugarPedido } | null;
export type EstadoPedido = {
  activo: boolean;
  /** Metros que faltan del trayecto; null sin trayecto en curso. */
  restanteM: number | null;
  destino: string | null;
  ultimaFrase: string | null;
  enLinea: boolean;
};
export type Respuesta = { decir: string | null; accion: Accion };

export const LUGAR_CON_ARTICULO: Record<LugarPedido, string> = {
  pausa: "un lugar de pausa",
  bano: "un baño",
  ascensor: "un ascensor",
  banca: "una banca",
  parada: "una parada",
};
export const FRASE_SIN_TRAYECTO = "No hay un trayecto en curso.";
export const FRASE_NADA_DICHO = "Todavía no dije nada.";
export const FRASE_EN_PAUSA = "Guía en pausa.";
export const FRASE_YA_EN_PAUSA = "La guía ya está en pausa.";
export const FRASE_YA_FUNCIONANDO = "La guía ya está funcionando.";
export const FRASE_SIN_RED_LUGARES = "Sin conexión no puedo buscar lugares todavía.";
/** Describe lo que se puede pedir; no es una orden. */
export const FRASE_NO_ENTENDI = "No entendí. Puedes pedir un lugar de pausa, un baño, cuánto falta, repetir, pausa o seguir.";
export const fraseFalta = (m: number, destino: string) => `Faltan ${redondearMetros(m)} metros hasta ${destino}.`;
export const fraseBuscando = (lugar: LugarPedido) => `Buscando ${LUGAR_CON_ARTICULO[lugar]}.`;

export function atenderPedido(pedido: Pedido, e: EstadoPedido): Respuesta {
  const solo = (decir: string): Respuesta => ({ decir, accion: null });
  switch (pedido.tipo) {
    case "cuanto_falta":
      return solo(e.restanteM === null || e.destino === null ? FRASE_SIN_TRAYECTO : fraseFalta(e.restanteM, e.destino));
    case "repite":
      return solo(e.ultimaFrase ?? FRASE_NADA_DICHO);
    case "pausa":
      return e.activo ? { decir: FRASE_EN_PAUSA, accion: "pausar" } : solo(FRASE_YA_EN_PAUSA);
    case "sigue":
      return e.activo ? solo(FRASE_YA_FUNCIONANDO) : { decir: null, accion: "seguir" };
    case "ir":
      return e.enLinea ? { decir: fraseBuscando(pedido.lugar), accion: { buscar: pedido.lugar } } : solo(FRASE_SIN_RED_LUGARES);
    case "no_entendi":
      return solo(FRASE_NO_ENTENDI);
  }
}

/** Todas las frases de este módulo, para la prueba de que ninguna da órdenes. */
export function todasLasFrasesAtender(): string[] {
  const lugares = Object.keys(LUGAR_CON_ARTICULO) as LugarPedido[];
  return [
    FRASE_SIN_TRAYECTO, FRASE_NADA_DICHO, FRASE_EN_PAUSA, FRASE_YA_EN_PAUSA, FRASE_YA_FUNCIONANDO,
    FRASE_SIN_RED_LUGARES, FRASE_NO_ENTENDI, fraseFalta(320, "Biblioteca"), ...lugares.map(fraseBuscando),
  ];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/guia/atender.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/atender.ts web/test/guia/atender.test.ts web/test/guia/sinOrdenes.ts
git commit -m "Guía: atender los pedidos hablados"
```

---

### Task 4: `escucha.ts`: el reconocedor del navegador

**Files:**
- Create: `web/src/guia/escucha.ts`
- Test: `web/test/guia/escucha.test.ts`

Depende de la Task 3 (`sinOrdenes.ts`).

- [ ] **Step 1: Write the failing test**

```ts
// web/test/guia/escucha.test.ts
import { expect, test } from "vitest";
import {
  crearEscucha, ESCUCHA_MAX_MS, fraseDeErrorEscucha, todasLasFrasesEscucha,
  type ClaseReconocedor, type EventoResultado, type Reconocedor,
} from "../../src/guia/escucha";
import { esperarSinOrdenes } from "./sinOrdenes";

/** Deja correr las promesas pendientes (el reconocedor se crea después de un await). */
const tic = () => new Promise((r) => setTimeout(r, 0));

function claseFalsa(disponible?: string) {
  const creados: RecFalso[] = [];
  class RecFalso implements Reconocedor {
    lang = "";
    interimResults = true;
    maxAlternatives = 1;
    continuous = true;
    processLocally?: boolean;
    onresult: ((e: EventoResultado) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    empezado = false;
    detenido = false;
    abortado = false;
    constructor() {
      creados.push(this);
    }
    start() {
      this.empezado = true;
    }
    stop() {
      this.detenido = true;
    }
    abort() {
      this.abortado = true;
    }
  }
  const C = RecFalso as unknown as ClaseReconocedor;
  if (disponible) C.available = async () => disponible;
  return { C, creados };
}

function relojFalso() {
  const tareas: { fn: () => void; ms: number; viva: boolean }[] = [];
  return {
    tareas,
    programar(fn: () => void, ms: number) {
      const t = { fn, ms, viva: true };
      tareas.push(t);
      return () => {
        t.viva = false;
      };
    },
    correr(ms: number) {
      for (const t of tareas.filter((x) => x.viva && x.ms === ms)) {
        t.viva = false;
        t.fn();
      }
    },
  };
}

const alternativas = (...textos: string[]): EventoResultado => ({ results: [textos.map((transcript) => ({ transcript }))] });

test("sin la API del navegador: no soportado", async () => {
  const e = crearEscucha({ Reconocedor: null, enLinea: () => true });
  expect(await e.escuchar()).toEqual({ error: "no_soportado" });
});

test("configura es-CL, un resultado final y 3 alternativas; devuelve los textos", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  const rec = creados[0];
  expect([rec.lang, rec.interimResults, rec.maxAlternatives, rec.continuous, rec.empezado]).toEqual(["es-CL", false, 3, false, true]);
  expect(rec.processLocally).toBeUndefined();
  rec.onresult?.(alternativas(" llévame a un baño ", "llévame a un paño"));
  expect(await r).toEqual({ textos: ["llévame a un baño", "llévame a un paño"] });
});

test("sin conexión y sin reconocimiento local: no empieza", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => false });
  expect(await e.escuchar()).toEqual({ error: "sin_red" });
  expect(creados).toHaveLength(0);
});

test("con reconocimiento local disponible lo pide, y funciona sin conexión", async () => {
  const { C, creados } = claseFalsa("available");
  const e = crearEscucha({ Reconocedor: C, enLinea: () => false, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  expect(creados[0].processLocally).toBe(true);
  creados[0].onresult?.(alternativas("cuánto falta"));
  expect(await r).toEqual({ textos: ["cuánto falta"] });
});

test.each([
  ["no-speech", "nada"],
  ["not-allowed", "permiso"],
  ["service-not-allowed", "permiso"],
  ["network", "sin_red"],
  ["aborted", "cancelada"],
  ["audio-capture", "otro"],
])("el error %s se traduce a %s", async (codigo, error) => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  creados[0].onerror?.({ error: codigo });
  creados[0].onend?.();
  expect(await r).toEqual({ error });
});

test("termina sin resultado: no escuchó nada", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  creados[0].onend?.();
  expect(await r).toEqual({ error: "nada" });
});

test("a los 6 s se detiene; si el final no llega, se da por terminado", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  const r = e.escuchar();
  await tic();
  reloj.correr(ESCUCHA_MAX_MS);
  expect(creados[0].detenido).toBe(true);
  const gracia = reloj.tareas.find((t) => t.viva)!;
  gracia.fn();
  expect(creados[0].abortado).toBe(true);
  expect(await r).toEqual({ error: "nada" });
});

test("a los 6 s, lo que alcanzó a oír igual llega", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  const r = e.escuchar();
  await tic();
  reloj.correr(ESCUCHA_MAX_MS);
  creados[0].onresult?.(alternativas("repite"));
  expect(await r).toEqual({ textos: ["repite"] });
  expect(reloj.tareas.every((t) => !t.viva)).toBe(true);
});

test("cancelar aborta y termina sin frase", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  e.cancelar();
  expect(creados[0].abortado).toBe(true);
  expect(await r).toEqual({ error: "cancelada" });
  expect(fraseDeErrorEscucha("cancelada")).toBeNull();
});

test("cancelar mientras pregunta por el reconocimiento local: no llega a empezar", async () => {
  const { C, creados } = claseFalsa("available");
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  e.cancelar();
  expect(await r).toEqual({ error: "cancelada" });
  await tic();
  expect(creados).toHaveLength(0);
});

test("frases de los errores", () => {
  expect(fraseDeErrorEscucha("nada")).toBe("No escuché nada.");
  expect(fraseDeErrorEscucha("permiso")).toBe("Necesito permiso para usar el micrófono.");
  expect(fraseDeErrorEscucha("sin_red")).toBe("Sin conexión no puedo entender pedidos por voz.");
  expect(fraseDeErrorEscucha("no_soportado")).toBe("Este navegador no entiende pedidos por voz.");
  expect(fraseDeErrorEscucha("otro")).toBe("No pude escucharte. Puedes intentar de nuevo.");
  esperarSinOrdenes(todasLasFrasesEscucha());
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/guia/escucha.test.ts`
Expected: FAIL, no se encuentra el módulo.

- [ ] **Step 3: Write minimal implementation**

```ts
// web/src/guia/escucha.ts
// Escucha un pedido con el reconocedor del navegador (Web Speech API): un solo resultado, hasta 6 s, en es-CL.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §2.4
export const ESCUCHA_MAX_MS = 6000;
/** Tras pedirle que se detenga, cuánto se espera su final antes de darlo por terminado. */
export const GRACIA_MS = 1500;

export type ErrorEscucha = "nada" | "permiso" | "sin_red" | "no_soportado" | "cancelada" | "otro";
export type ResultadoEscucha = { textos: string[] } | { error: ErrorEscucha };

const FRASES: Record<Exclude<ErrorEscucha, "cancelada">, string> = {
  nada: "No escuché nada.",
  permiso: "Necesito permiso para usar el micrófono.",
  sin_red: "Sin conexión no puedo entender pedidos por voz.",
  no_soportado: "Este navegador no entiende pedidos por voz.",
  otro: "No pude escucharte. Puedes intentar de nuevo.",
};
/** La frase de un error; null si la persona canceló (no se dice nada). */
export const fraseDeErrorEscucha = (e: ErrorEscucha): string | null => (e === "cancelada" ? null : FRASES[e]);
export const todasLasFrasesEscucha = (): string[] => Object.values(FRASES);

export function errorDeReconocedor(codigo: string): ErrorEscucha {
  switch (codigo) {
    case "no-speech":
      return "nada";
    case "not-allowed":
    case "service-not-allowed":
      return "permiso";
    case "network":
      return "sin_red";
    case "aborted":
      return "cancelada";
    default:
      return "otro";
  }
}

/** Lo que se usa del `SpeechRecognition` del navegador (TypeScript no lo trae en lib.dom). */
export type EventoResultado = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
export type Reconocedor = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  /** Chrome: reconocer en el dispositivo, sin red. */
  processLocally?: boolean;
  onresult: ((e: EventoResultado) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
export type ClaseReconocedor = (new () => Reconocedor) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
};
export type EntornoEscucha = {
  Reconocedor: ClaseReconocedor | null;
  enLinea: () => boolean;
  /** Programa `fn` en `ms`; devuelve cómo cancelarlo. */
  programar?: (fn: () => void, ms: number) => () => void;
};
export type Escucha = {
  escuchar(): Promise<ResultadoEscucha>;
  /** Corta la escucha en curso: termina con "cancelada", sin frase. */
  cancelar(): void;
};

export function entornoNavegador(): EntornoEscucha {
  const w = globalThis as unknown as { SpeechRecognition?: ClaseReconocedor; webkitSpeechRecognition?: ClaseReconocedor };
  return { Reconocedor: w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null, enLinea: () => navigator.onLine };
}

/** El navegador puede reconocer es-CL en el dispositivo, sin red. */
async function puedeLocal(R: ClaseReconocedor): Promise<boolean> {
  if (!R.available) return false;
  try {
    return (await R.available({ langs: ["es-CL"], processLocally: true })) === "available";
  } catch {
    return false;
  }
}

export function crearEscucha(entorno: EntornoEscucha = entornoNavegador()): Escucha {
  const programar =
    entorno.programar ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  let cancelarActual: (() => void) | null = null;

  return {
    escuchar() {
      return new Promise<ResultadoEscucha>((ok) => {
        const relojes: (() => void)[] = [];
        let rec: Reconocedor | null = null;
        let listo = false;
        const terminar = (r: ResultadoEscucha) => {
          if (listo) return;
          listo = true;
          relojes.forEach((c) => c());
          cancelarActual = null;
          ok(r);
        };
        cancelarActual = () => {
          rec?.abort();
          terminar({ error: "cancelada" });
        };

        void (async () => {
          const R = entorno.Reconocedor;
          if (!R) return terminar({ error: "no_soportado" });
          const local = await puedeLocal(R);
          if (listo) return; // se canceló mientras preguntaba
          if (!local && !entorno.enLinea()) return terminar({ error: "sin_red" });
          rec = new R();
          rec.lang = "es-CL";
          rec.interimResults = false;
          rec.maxAlternatives = 3;
          rec.continuous = false;
          if (local) rec.processLocally = true;
          rec.onresult = (e) => {
            const textos = Array.from(e.results[0] ?? [], (a) => a.transcript.trim()).filter(Boolean);
            terminar(textos.length ? { textos } : { error: "nada" });
          };
          rec.onerror = (e) => terminar({ error: errorDeReconocedor(e.error) });
          rec.onend = () => terminar({ error: "nada" });
          const r = rec;
          relojes.push(
            programar(() => {
              r.stop(); // lo que alcanzó a oír llega como resultado
              relojes.push(
                programar(() => {
                  if (listo) return;
                  r.abort();
                  terminar({ error: "nada" });
                }, GRACIA_MS),
              );
            }, ESCUCHA_MAX_MS),
          );
          try {
            r.start();
          } catch {
            terminar({ error: "otro" });
          }
        })();
      });
    },
    cancelar() {
      cancelarActual?.();
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/guia/escucha.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/escucha.ts web/test/guia/escucha.test.ts
git commit -m "Guía: escuchar un pedido con el reconocedor del navegador"
```

---

### Task 5: cambios chicos en lo existente

`navegacion.restanteM()` y `sinInicio`, `reparto.escuchando()`, `vozConMemoria()` y el tono "escuchando", y el último perfil en `almacen.ts`.

**Files:**
- Modify: `web/src/guia/navegacion.ts` (`crearNavegacion`)
- Modify: `web/src/guia/reparto.ts`
- Modify: `web/src/guia/audio.ts`
- Modify: `web/src/trayecto/almacen.ts`
- Modify: `web/test/guia/a11y.test.ts:16` (el tono falso suma `avisoEscucha`)
- Test: `web/test/guia/navegacion.test.ts`, `web/test/guia/reparto.test.ts`, `web/test/guia/audio.test.ts`, `web/test/trayecto/almacen.test.ts`

- [ ] **Step 1: Write the failing tests**

Al final de `web/test/guia/navegacion.test.ts` (usa `L`, `p`, `lectura` y `caminar` que ya están en el archivo):

```ts
// Parte 3 (voz): "cuánto falta" y el trayecto pedido por voz.
test("restanteM: el largo antes de ubicarse, el largo menos lo avanzado, y 0 al llegar", () => {
  const nav = crearNavegacion(L);
  expect(nav.restanteM()).toBeCloseTo(187, 0);
  nav.decidir(lectura(p(0, 50)), 0);
  expect(nav.restanteM()).toBeCloseTo(137, 0);
  nav.decidir(lectura(p(84, 103)), 2000);
  expect(nav.restanteM()).toBe(0);
});

test("sinInicio: no dice la frase de inicio, pero sí los giros", () => {
  const nav = crearNavegacion(L, { sinInicio: true });
  expect(caminar(nav, [lectura(p(0, 0)), lectura(p(0, 75))])).toEqual([
    { t: 2000, frase: "En 30 metros, la ruta dobla a la derecha." },
  ]);
});
```

Al final de `web/test/guia/reparto.test.ts`:

```ts
test("mientras escucha: la voz no está libre, la cámara no urgente se descarta y los avisos esperan", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.escuchando(true);
  expect(r.libre(10_000)).toBe(false);
  expect(r.camara("Mesa a la derecha, lejos.", false, 10_000)).toBeNull();
  r.sistema("Modo sin conexión.");
  expect(r.avanzar(10_000)).toBeNull();
  expect(r.pendiente()).toBe(true);
  expect(r.camara("Silla en el camino.", true, 10_000)).toBe("Silla en el camino.");
  r.escuchando(false);
  expect(r.libre(10_000 + HUECO_MS)).toBe(true);
  expect(r.avanzar(10_000 + HUECO_MS)).toBe("Modo sin conexión.");
});
```

En `web/test/guia/audio.test.ts`: cambiar la línea del import por

```ts
import { crearTono, crearVoz, elegirVoz, sonidoWebAudio, vozConMemoria, type Sonido, type Voz } from "../../src/guia/audio";
```

cambiar `sonidoFalso()` por

```ts
function sonidoFalso() {
  return { pulso: vi.fn(), continuo: vi.fn(), silencio: vi.fn(), preparar: vi.fn(), aviso: vi.fn() } satisfies Sonido;
}
```

y agregar al final:

```ts
test("tono 'escuchando': suena el aviso, no el pitido de proximidad", () => {
  const { s, tono } = tonoFalso();
  tono.avisoEscucha();
  expect(s.aviso).toHaveBeenCalledTimes(1);
  expect(s.pulso).not.toHaveBeenCalled();
});

test("vozConMemoria: recuerda la última frase dicha y delega todo lo demás", () => {
  const base: Voz = { decir: vi.fn(), callar: vi.fn(), hablando: true, voz: "Paulina", lang: "es-CL" };
  const v = vozConMemoria(base);
  expect(v.ultimaFrase()).toBeNull();
  v.decir("Silla en el camino.", true);
  v.decir("Puerta a la derecha, lejos.");
  expect(v.ultimaFrase()).toBe("Puerta a la derecha, lejos.");
  expect(base.decir).toHaveBeenNthCalledWith(1, "Silla en el camino.", true);
  expect(base.decir).toHaveBeenNthCalledWith(2, "Puerta a la derecha, lejos.", undefined);
  v.callar();
  expect(base.callar).toHaveBeenCalledTimes(1);
  expect([v.hablando, v.voz, v.lang]).toEqual([true, "Paulina", "es-CL"]);
});
```

Al final de `web/test/trayecto/almacen.test.ts` (agregar `guardarUltimoPerfil, leerUltimoPerfil` al import de `../../src/trayecto/almacen`):

```ts
function almacenFalso(inicial: Record<string, string> = {}) {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (k: string) => datos[k] ?? null,
    setItem: (k: string, v: string) => {
      datos[k] = v;
    },
  };
}

test("el último perfil de Cerca: se guarda y se lee; sin uno válido, normal", () => {
  const a = almacenFalso();
  expect(leerUltimoPerfil(a)).toBe("normal");
  guardarUltimoPerfil("silla", a);
  expect(a.datos["rovalia.ultimo-perfil"]).toBe("silla");
  expect(leerUltimoPerfil(a)).toBe("silla");
  expect(leerUltimoPerfil(almacenFalso({ "rovalia.ultimo-perfil": "volando" }))).toBe("normal");
  const roto = { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("bloqueado"); } };
  expect(leerUltimoPerfil(roto)).toBe("normal");
  expect(() => guardarUltimoPerfil("neuro", roto)).not.toThrow();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/guia/navegacion.test.ts test/guia/reparto.test.ts test/guia/audio.test.ts test/trayecto/almacen.test.ts`
Expected: FAIL: `restanteM`, `escuchando`, `avisoEscucha`, `vozConMemoria` y `leerUltimoPerfil` no existen.

- [ ] **Step 3: Implement**

`web/src/guia/navegacion.ts`: la firma de `crearNavegacion` y el inicio.

```ts
/**
 * `nueva`: ruta recalculada ("Ruta nueva de …"). `sinInicio`: no dice la frase de inicio (un trayecto pedido por
 * voz ya se anunció con "Te llevo a …").
 */
export function crearNavegacion(t: TrayectoGuardado, opciones: { nueva?: boolean; sinInicio?: boolean } = {}) {
```

```ts
      if (!iniciado) {
        iniciado = true;
        if (!opciones.sinInicio) cola.set("inicio", { r: "inicio" });
      }
```

y en el objeto que devuelve, después de `llegadaDicha`:

```ts
    /** Metros que faltan por la ruta (el largo antes de la primera lectura; 0 después de llegar). */
    restanteM: () => (llego ? 0 : Math.max(0, linea.largoM - avanceM)),
```

`web/src/guia/reparto.ts`: en el tipo `Reparto`, después de `pendiente()`:

```ts
  /** Mientras la guía escucha un pedido: la voz no está libre y la cámara no urgente se descarta. */
  escuchando(si: boolean): void;
```

y en `crearReparto`:

```ts
  const avisos: string[] = [];
  let ultimaEn = -Infinity;
  let oyendo = false;
  const decir = (frase: string, urgente: boolean, ahoraMs: number) => {
    voz.decir(frase, urgente);
    ultimaEn = ahoraMs;
    return frase;
  };
  const libre = (ahoraMs: number) => !oyendo && !voz.hablando && ahoraMs - ultimaEn >= HUECO_MS;
  return {
    libre,
    navegacion: (frase, ahoraMs) => decir(frase, false, ahoraMs),
    camara(frase, urgente, ahoraMs) {
      if (urgente) return decir(frase, true, ahoraMs);
      if (oyendo || navPendiente() || avisos.length || voz.hablando) return null;
      return decir(frase, false, ahoraMs);
    },
    sistema(frase) {
      if (!avisos.includes(frase)) avisos.push(frase);
    },
    avanzar(ahoraMs) {
      if (!avisos.length || !libre(ahoraMs) || navPendiente()) return null;
      return decir(avisos.shift()!, false, ahoraMs);
    },
    pendiente: () => avisos.length > 0,
    escuchando(si) {
      oyendo = si;
    },
  };
```

`web/src/guia/audio.ts`: después de `crearVoz()`:

```ts
/** La voz de la guía, que recuerda la última frase dicha (de la cámara, la navegación o un aviso): "repite". */
export function vozConMemoria(v: Voz): Voz & { ultimaFrase(): string | null } {
  let ultima: string | null = null;
  return {
    decir(frase, urgente) {
      ultima = frase;
      v.decir(frase, urgente);
    },
    callar: () => v.callar(),
    get hablando() {
      return v.hablando;
    },
    get voz() {
      return v.voz;
    },
    get lang() {
      return v.lang;
    },
    ultimaFrase: () => ultima,
  };
}
```

En `ReproductorTono`, después de `preparar()`:

```ts
  /** Un tono corto, distinto del pitido de proximidad: la guía empieza a escuchar. */
  avisoEscucha(): void;
```

En `Sonido`, después de `preparar()`:

```ts
  /** Tono corto de "escuchando": 1320 Hz, 120 ms, al centro. */
  aviso(): void;
```

En `sonidoWebAudio()`, sacar el armado del pitido a una función interna y usarla en `pulso` y en `aviso`. Las constantes nuevas van junto a `FRECUENCIA`:

```ts
const FRECUENCIA_AVISO = 1320;
const AVISO_MS = 120;
```

```ts
  /** Un pitido corto en el contexto que ya suena. */
  const pitido = (c: AudioContext, hz: number, ms: number, pan: number) => {
    const osc = c.createOscillator();
    const gan = c.createGain();
    const paneo = c.createStereoPanner();
    osc.frequency.value = hz;
    paneo.pan.value = pan;
    const t = c.currentTime;
    gan.gain.setValueAtTime(0, t);
    gan.gain.linearRampToValueAtTime(VOLUMEN, t + 0.005);
    gan.gain.setValueAtTime(VOLUMEN, t + ms / 1000 - 0.01);
    gan.gain.linearRampToValueAtTime(0, t + ms / 1000);
    osc.connect(gan).connect(paneo).connect(c.destination);
    osc.start(t);
    osc.stop(t + ms / 1000);
  };
```

```ts
    pulso(pan) {
      const c = contexto();
      if (!c) return;
      if (c.state !== "running") {
        // Suspendido o interrumpido: el reloj está congelado y los pitidos se acumularían.
        void c.resume().catch(() => {});
        return;
      }
      pitido(c, FRECUENCIA, PULSO_MS, pan);
    },
    aviso() {
      const c = contexto();
      if (!c) return;
      // Uno solo: si el contexto estaba suspendido, suena apenas se reanuda.
      if (c.state !== "running") void c.resume().catch(() => {});
      pitido(c, FRECUENCIA_AVISO, AVISO_MS, 0);
    },
```

En `crearTono`, en el objeto que devuelve:

```ts
    avisoEscucha: () => sonido.aviso(),
```

`web/test/guia/a11y.test.ts:16`: el tono falso queda

```ts
    tono: { actualizar: vi.fn(), detener: vi.fn(), preparar: vi.fn(), avisoEscucha: vi.fn() },
```

`web/src/trayecto/almacen.ts`: agregar `import type { Perfil } from "../cerca/backend";` y, después de `rutaConRecorrido`:

```ts
/** El último perfil que se usó en Cerca: la guía lo usa para la ruta hasta un lugar pedido por voz, sin trayecto. */
export const CLAVE_ULTIMO_PERFIL = "rovalia.ultimo-perfil";
const PERFILES_VALIDOS: readonly Perfil[] = ["normal", "silla", "neuro", "mayor"];

export function guardarUltimoPerfil(perfil: string, almacen: Pick<Storage, "setItem"> = localStorage): void {
  try {
    almacen.setItem(CLAVE_ULTIMO_PERFIL, perfil);
  } catch {
    // Sin almacenamiento (modo privado): la guía usará "normal".
  }
}

export function leerUltimoPerfil(almacen: Pick<Storage, "getItem"> = localStorage): Perfil {
  try {
    const v = almacen.getItem(CLAVE_ULTIMO_PERFIL);
    return PERFILES_VALIDOS.find((p) => p === v) ?? "normal";
  } catch {
    return "normal";
  }
}
```

- [ ] **Step 4: Run tests and type-check**

Run: `npx vitest run --exclude test/guia/a11y.test.ts --exclude test/cerca/a11y.test.ts` → PASS (todas).
Run: `npx tsc --noEmit -p .` → sin errores.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/navegacion.ts web/src/guia/reparto.ts web/src/guia/audio.ts web/src/trayecto/almacen.ts web/test
git commit -m "Guía: restanteM, sinInicio, reparto que escucha, voz con memoria, tono de escucha y último perfil"
```

---

### Task 6: `destinos.ts`: buscar el lugar y armar el trayecto

**Files:**
- Create: `web/src/guia/destinos.ts`
- Test: `web/test/guia/destinos.test.ts`

Depende de las Tasks 1, 3 y 5.

- [ ] **Step 1: Write the failing test**

```ts
// web/test/guia/destinos.test.ts
import { expect, test, vi } from "vitest";
import type { LugarEnMapa } from "../../src/cerca/backend";
import { ErrorRovalia, type Coordenada, type RutaRovalia } from "../../src/cerca/textos";
import {
  buscarDestino, cajaAlrededor, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_SIN_POSICION, lugarMasCercano, NOMBRE_TIPO,
  posicionDelNavegador, todasLasFrasesDestinos, type BackendDestinos, type FuenteDestinos,
} from "../../src/guia/destinos";
import { desplazar, distanciaM } from "../../src/guia/trayecto";
import { esperarSinOrdenes } from "./sinOrdenes";

const DESDE: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(DESDE, este, norte);

function lugar(tipo: string, punto: Coordenada, nombre: string | null = null, id = 1): LugarEnMapa {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: punto },
    properties: {
      id, clave: `k${id}`, tipo, nombre, es_safepoint: false, wheelchair_boarding: null, google_place_id: null,
      categoria: null, wheelchair: null, toilets_wheelchair: null, estacion: null, estado: null, fuente_url: null,
    },
  };
}

function rutaRecta(o: Coordenada, d: Coordenada, perfil = "normal"): RutaRovalia {
  return {
    perfil,
    geojson: { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "LineString", coordinates: [o, d] }, properties: {} }] },
    largo_m: distanciaM(o, d), costo: 0, ruido_medio: null, tramos_desconocidos: 0, safepoints: [],
  };
}
const rutaVacia = (): RutaRovalia => ({ ...rutaRecta(DESDE, DESDE), geojson: { type: "FeatureCollection", features: [] } });

const BANO = lugar("bano", p(0, 350), "Baño del parque", 1);
const BANO_LEJOS = lugar("bano", p(0, 600), null, 2);
const BANCA = lugar("banca", p(0, 20), null, 3);
const SP = p(0, 350);

function backendFalso(cambios: Partial<BackendDestinos> = {}): BackendDestinos {
  return {
    capas: vi.fn(async () => ({ type: "FeatureCollection" as const, features: [BANO_LEJOS, BANCA, BANO] })),
    ruta: vi.fn(async (o: Coordenada, d: Coordenada, perfil: string) => rutaRecta(o, d, perfil)),
    safepointCercano: vi.fn(async () => ({
      safepoint: { id: 9, nombre: "Biblioteca de Providencia", tipo: "biblioteca", lon: SP[0], lat: SP[1] },
      ruta: rutaRecta(DESDE, SP, "neuro"),
    })),
    ...cambios,
  } as BackendDestinos;
}

function fuente(b: BackendDestinos, cambios: Partial<FuenteDestinos> = {}): FuenteDestinos & { guardar: ReturnType<typeof vi.fn> } {
  return { posicion: async () => DESDE, backend: async () => b, guardar: vi.fn(async () => {}), ahora: () => 42, ...cambios } as never;
}

test("lugarMasCercano: el más cercano del tipo pedido; otros tipos no cuentan; null si no hay", () => {
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "bano", DESDE)).toBe(BANO);
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "banca", DESDE)).toBe(BANCA);
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "ascensor", DESDE)).toBeNull();
});

test("cajaAlrededor: ~1 km por lado, centrada en la persona", () => {
  const c = cajaAlrededor(DESDE);
  expect(distanciaM([c.min_lon, c.min_lat], [c.min_lon, c.max_lat])).toBeCloseTo(1000, -1);
  expect(distanciaM([c.min_lon, c.min_lat], [c.max_lon, c.min_lat])).toBeCloseTo(1000, -1);
  expect((c.min_lat + c.max_lat) / 2).toBeCloseTo(DESDE[1], 6);
  expect(c.recortada).toBe(false);
});

test("nombres por defecto según el tipo", () => {
  expect(NOMBRE_TIPO).toEqual({ pausa: "Lugar de pausa", bano: "Baño público", ascensor: "Ascensor de Metro", banca: "Banca", parada: "Parada" });
});

test("lugar de pausa: safepoint_cercano, trayecto guardado y 'Te llevo a …'", async () => {
  const b = backendFalso();
  const f = fuente(b);
  const r = await buscarDestino("pausa", "silla", f);
  expect(b.safepointCercano).toHaveBeenCalledWith(DESDE, expect.any(AbortSignal));
  expect(r.frase).toBe("Te llevo a Biblioteca de Providencia, a 350 metros.");
  expect(r.trayecto).toMatchObject({ perfil: "neuro", origen: DESDE, origenNombre: "Mi ubicación", destino: SP, destinoNombre: "Biblioteca de Providencia", creadoEn: 42 });
  expect(f.guardar).toHaveBeenCalledWith(r.trayecto);
});

test("lugar de pausa sin nombre: 'Lugar de pausa'", async () => {
  const b = backendFalso({
    safepointCercano: vi.fn(async () => ({ safepoint: { id: 9, nombre: null, tipo: "biblioteca", lon: SP[0], lat: SP[1] }, ruta: rutaRecta(DESDE, SP, "neuro") })),
  });
  expect((await buscarDestino("pausa", "normal", fuente(b))).frase).toBe("Te llevo a Lugar de pausa, a 350 metros.");
});

test("otro tipo: capas alrededor, el más cercano y la ruta con el perfil dado", async () => {
  const b = backendFalso();
  const r = await buscarDestino("bano", "silla", fuente(b));
  expect(b.capas).toHaveBeenCalledWith(cajaAlrededor(DESDE), expect.any(AbortSignal));
  expect(b.ruta).toHaveBeenCalledWith(DESDE, BANO.geometry.coordinates, "silla", expect.any(AbortSignal));
  expect(r.frase).toBe("Te llevo a Baño del parque, a 350 metros.");
  expect(r.trayecto?.destinoNombre).toBe("Baño del parque");
});

test("un lugar sin nombre toma el nombre de su tipo", async () => {
  const b = backendFalso({ capas: vi.fn(async () => ({ type: "FeatureCollection" as const, features: [BANO_LEJOS] })) });
  expect((await buscarDestino("bano", "normal", fuente(b))).frase).toBe("Te llevo a Baño público, a 600 metros.");
});

test("sin lugar de ese tipo: no encontré, y no pide ruta", async () => {
  const b = backendFalso();
  const r = await buscarDestino("ascensor", "normal", fuente(b));
  expect(r).toEqual({ frase: "No encontré un ascensor cerca.", trayecto: null });
  expect(b.ruta).not.toHaveBeenCalled();
});

test("sin_safepoint del backend: no encontré un lugar de pausa", async () => {
  const b = backendFalso({ safepointCercano: vi.fn(async () => { throw new ErrorRovalia("sin_safepoint"); }) });
  expect(await buscarDestino("pausa", "normal", fuente(b))).toEqual({ frase: "No encontré un lugar de pausa cerca.", trayecto: null });
});

test("ruta vacía: ya está ahí, sin trayecto ni guardado", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => rutaVacia()) });
  const f = fuente(b);
  expect(await buscarDestino("bano", "normal", f)).toEqual({ frase: "Ya estás en Baño del parque.", trayecto: null });
  expect(f.guardar).not.toHaveBeenCalled();
});

test("error de red: no pude buscar", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => { throw new ErrorRovalia("sin_conexion"); }) });
  expect(await buscarDestino("bano", "normal", fuente(b))).toEqual({ frase: FRASE_SIN_CONEXION_BUSQUEDA, trayecto: null });
});

test("pasado el tiempo máximo: no pude buscar, y la consulta se cancela", async () => {
  let senal: AbortSignal | undefined;
  const b = backendFalso({ capas: vi.fn((_c, s?: AbortSignal) => { senal = s; return new Promise<never>(() => {}); }) });
  expect(await buscarDestino("bano", "normal", fuente(b), 20)).toEqual({ frase: FRASE_SIN_CONEXION_BUSQUEDA, trayecto: null });
  expect(senal?.aborted).toBe(true);
});

test("sin posición: no sé dónde estás, y no carga el backend", async () => {
  const backend = vi.fn(async () => backendFalso());
  const r = await buscarDestino("bano", "normal", fuente(backendFalso(), { posicion: async () => { throw new Error("x"); }, backend }));
  expect(r).toEqual({ frase: FRASE_SIN_POSICION, trayecto: null });
  expect(backend).not.toHaveBeenCalled();
});

test("si no se puede guardar, igual se guía", async () => {
  const r = await buscarDestino("bano", "normal", fuente(backendFalso(), { guardar: vi.fn(async () => { throw new Error("idb"); }) }));
  expect(r.trayecto).not.toBeNull();
});

test("posicionDelNavegador: GPS preciso, 10 s, acepta una lectura de hasta 30 s", async () => {
  const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -70.6, latitude: -33.4 } } as GeolocationPosition));
  expect(await posicionDelNavegador({ getCurrentPosition })).toEqual([-70.6, -33.4]);
  expect(getCurrentPosition.mock.calls[0][2]).toEqual({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  await expect(posicionDelNavegador(undefined)).rejects.toThrow();
});

test("ninguna frase de la búsqueda da órdenes", () => {
  esperarSinOrdenes(todasLasFrasesDestinos());
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/guia/destinos.test.ts`
Expected: FAIL, no se encuentra el módulo.

- [ ] **Step 3: Write minimal implementation**

```ts
// web/src/guia/destinos.ts
// Busca el lugar pedido por voz (el más cercano de su tipo), pide la ruta hasta él y arma el trayecto.
// El backend se pasa como función: la página lo carga recién al buscar (import()).
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §5
import type * as Backend from "../cerca/backend";
import type { LugarEnMapa, Perfil } from "../cerca/backend";
import type { Caja, Coordenada, RutaRovalia } from "../cerca/textos";
import { rutaConRecorrido, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { LUGAR_CON_ARTICULO } from "./atender";
import { largoDelTrayecto, redondearMetros } from "./navegacion";
import type { LugarPedido } from "./pedidos";
import { distanciaM } from "./trayecto";

/** Una lectura del GPS de la guía más nueva que esto sirve de punto de partida. */
export const RECIENTE_MS = 30_000;
/** Tiempo máximo para la posición y, aparte, para las consultas al backend. */
export const BUSQUEDA_MAX_MS = 10_000;
export const LADO_CAJA_M = 1000;

export const NOMBRE_TIPO: Record<LugarPedido, string> = {
  pausa: "Lugar de pausa",
  bano: "Baño público",
  ascensor: "Ascensor de Metro",
  banca: "Banca",
  parada: "Parada",
};
export const FRASE_SIN_POSICION = "No sé dónde estás. Revisa que la ubicación esté activa.";
export const FRASE_SIN_CONEXION_BUSQUEDA = "No pude buscar el lugar. Revisa la conexión.";
export const FRASE_YA_BUSCANDO = "Ya estoy buscando.";
export const fraseNoEncontre = (lugar: LugarPedido) => `No encontré ${LUGAR_CON_ARTICULO[lugar]} cerca.`;
export const fraseTeLlevo = (nombre: string, m: number) => `Te llevo a ${nombre}, a ${redondearMetros(m)} metros.`;
export const fraseYaEstas = (nombre: string) => `Ya estás en ${nombre}.`;

export type BackendDestinos = Pick<typeof Backend, "ruta" | "safepointCercano" | "capas">;
export type FuenteDestinos = {
  /** Dónde está la persona; lanza si no se sabe. */
  posicion(): Promise<Coordenada>;
  backend(): Promise<BackendDestinos>;
  guardar(t: TrayectoGuardado): Promise<void>;
  ahora?: () => number;
};
export type ResultadoDestino = { frase: string; trayecto: TrayectoGuardado | null };

/** Una caja de `ladoM` por lado alrededor del punto, para `capas`. */
export function cajaAlrededor([lon, lat]: Coordenada, ladoM = LADO_CAJA_M): Caja {
  const dLat = ladoM / 2 / 111_320;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  return { min_lat: lat - dLat, min_lon: lon - dLon, max_lat: lat + dLat, max_lon: lon + dLon, recortada: false };
}

/** El lugar del tipo pedido más cercano en línea recta; null si no hay ninguno. */
export function lugarMasCercano(lugares: readonly LugarEnMapa[], tipo: Exclude<LugarPedido, "pausa">, desde: Coordenada): LugarEnMapa | null {
  let mejor: LugarEnMapa | null = null;
  let mejorM = Infinity;
  for (const l of lugares) {
    if (l.properties.tipo !== tipo) continue;
    const m = distanciaM(desde, l.geometry.coordinates);
    if (m < mejorM) {
      mejor = l;
      mejorM = m;
    }
  }
  return mejor;
}

/** La posición del GPS del navegador, como [lon, lat]. */
export function posicionDelNavegador(
  geo: Pick<Geolocation, "getCurrentPosition"> | undefined = globalThis.navigator?.geolocation,
): Promise<Coordenada> {
  return new Promise((ok, mal) => {
    if (!geo) return mal(new Error("sin_geolocalizacion"));
    geo.getCurrentPosition(
      (p) => ok([p.coords.longitude, p.coords.latitude]),
      mal,
      { enableHighAccuracy: true, timeout: BUSQUEDA_MAX_MS, maximumAge: RECIENTE_MS },
    );
  });
}

/** Rechaza si la señal se cancela, aunque la promesa no la escuche. */
function conLimite<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((ok, mal) => {
    if (signal.aborted) return mal(new Error("cancelada"));
    signal.addEventListener("abort", () => mal(new Error("cancelada")), { once: true });
    p.then(ok, mal);
  });
}

export async function buscarDestino(
  lugar: LugarPedido,
  perfil: Perfil,
  fuente: FuenteDestinos,
  limiteMs = BUSQUEDA_MAX_MS,
): Promise<ResultadoDestino> {
  const nada = (frase: string): ResultadoDestino => ({ frase, trayecto: null });
  let desde: Coordenada;
  try {
    desde = await fuente.posicion();
  } catch {
    return nada(FRASE_SIN_POSICION);
  }
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), limiteMs);
  const { signal } = control;
  try {
    const b = await conLimite(fuente.backend(), signal);
    let destino: Coordenada;
    let nombre: string;
    let ruta: RutaRovalia;
    if (lugar === "pausa") {
      // El backend elige entre los 10 más cercanos y calcula la ruta con el perfil neuro.
      const r = await conLimite(b.safepointCercano(desde, signal), signal);
      destino = [r.safepoint.lon, r.safepoint.lat];
      nombre = r.safepoint.nombre || NOMBRE_TIPO.pausa;
      ruta = r.ruta;
    } else {
      const capas = await conLimite(b.capas(cajaAlrededor(desde), signal), signal);
      const l = lugarMasCercano(capas.features, lugar, desde);
      if (!l) return nada(fraseNoEncontre(lugar));
      destino = l.geometry.coordinates;
      nombre = l.properties.nombre || NOMBRE_TIPO[lugar];
      ruta = await conLimite(b.ruta(desde, destino, perfil, signal), signal);
    }
    if (!rutaConRecorrido(ruta)) return nada(fraseYaEstas(nombre));
    const lugares = { origen: desde, origenNombre: "Mi ubicación", destino, destinoNombre: nombre };
    const t = trayectoDesdeRuta(ruta, lugares, (fuente.ahora ?? Date.now)());
    await fuente.guardar(t).catch(() => {}); // sin guardarlo igual se guía; solo no queda para después
    return { frase: fraseTeLlevo(nombre, largoDelTrayecto(t)), trayecto: t };
  } catch (e) {
    if ((e as { codigo?: string } | null)?.codigo === "sin_safepoint") return nada(fraseNoEncontre(lugar));
    return nada(FRASE_SIN_CONEXION_BUSQUEDA);
  } finally {
    clearTimeout(reloj);
  }
}

/** Todas las frases de este módulo, para la prueba de que ninguna da órdenes. */
export function todasLasFrasesDestinos(): string[] {
  const lugares = Object.keys(NOMBRE_TIPO) as LugarPedido[];
  return [
    FRASE_SIN_POSICION, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_YA_BUSCANDO,
    fraseTeLlevo("Biblioteca de Providencia", 350), fraseYaEstas("Biblioteca de Providencia"),
    ...lugares.map(fraseNoEncontre),
  ];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/guia/destinos.test.ts` → PASS.
Run: `npx tsc --noEmit -p .` → sin errores.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/destinos.ts web/test/guia/destinos.test.ts
git commit -m "Guía: buscar el lugar pedido y armar el trayecto hasta él"
```

---

### Task 7: Cerca guarda el último perfil

**Files:**
- Modify: `web/src/cerca/cerca.js` (import de almacen y handler de `guide-route`)
- Test: `web/test/cerca/guiarme.test.ts`

Depende de la Task 5.

- [ ] **Step 1: Write the failing test** (al final de `web/test/cerca/guiarme.test.ts`)

```ts
test("'Guiarme' recuerda el perfil de la ruta para los pedidos por voz", () => {
  expect(js).toMatch(/guardarUltimoPerfil\(backendRoute\.perfil\)/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/cerca/guiarme.test.ts` → FAIL.

- [ ] **Step 3: Implement**

En `web/src/cerca/cerca.js`, el import queda:

```js
import { guardarTrayecto, guardarUltimoPerfil, rutaConRecorrido, trayectoDesdeRuta } from "../trayecto/almacen";
```

y en el handler de `guide-route`, antes de `await guardarTrayecto(trayecto);`:

```js
      guardarUltimoPerfil(backendRoute.perfil);
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run test/cerca/guiarme.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/cerca/cerca.js web/test/cerca/guiarme.test.ts
git commit -m "Cerca: Guiarme recuerda el último perfil para la guía"
```

---

### Task 8: la pantalla de la guía habla con la persona

**Files:**
- Modify: `web/src/guia/guia.ts`
- Modify: `web/guia.html` (estilos)
- Modify: `web/test/guia/a11y.test.ts`

Depende de todas las anteriores. Esta tarea no tiene pruebas que corran en este notebook (jsdom); `a11y.test.ts` se actualiza y tiene que compilar. Después se verifica en el navegador (Task 9).

- [ ] **Step 1: Imports, DepsGuia y el DOM**

Imports nuevos o cambiados en `guia.ts`:

```ts
import { guardarTrayecto, leerTrayecto, leerUltimoPerfil, rutaConRecorrido, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { atenderPedido, type EstadoPedido } from "./atender";
import { crearTono, crearVoz, vozConMemoria, type ReproductorTono, type Voz } from "./audio";
import { buscarDestino, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_YA_BUSCANDO, posicionDelNavegador, RECIENTE_MS, type ResultadoDestino } from "./destinos";
import { crearDobleToque } from "./dobleToque";
import { crearEscucha, fraseDeErrorEscucha, type Escucha, type ResultadoEscucha } from "./escucha";
import { crearNavegacion, largoDelTrayecto, PRECISION_MAX_M, textoResumen, type Lectura } from "./navegacion";
import { entenderPedido, type LugarPedido, type Pedido } from "./pedidos";
```

En `DepsGuia`, al final:

```ts
  /** Reconocimiento de voz para los pedidos hablados; sin él, el toque doble no hace nada. */
  escucha?: Escucha;
  /** Busca el lugar pedido y arma un trayecto. `reciente`: la última lectura buena del GPS (< 30 s), si hay. */
  buscarDestino?: (lugar: LugarPedido, ctx: { reciente: Coordenada | null; perfil: Perfil }) => Promise<ResultadoDestino>;
  /** El último perfil usado en Cerca (por defecto, el de localStorage). */
  ultimoPerfil?: () => Perfil;
  vibrar?: (ms: number) => void;
```

El comienzo de `pantallaGuia` queda (sale `conTrayecto`: un trayecto puede llegar después, por voz):

```ts
export function pantallaGuia(raiz: HTMLElement, deps: DepsGuia) {
  const { detector, tono, camara } = deps;
  /** La voz recuerda la última frase dicha: "repite" la vuelve a decir, venga de donde venga. */
  const voz = vozConMemoria(deps.voz);
  let trayecto = deps.trayecto ?? null;

  // TODO(red de ayuda): … (el comentario que ya está)
  raiz.innerHTML = `
    <main class="guia">
      <h1></h1>
      <p class="resumen" hidden></p>
      <p class="aviso"></p>
      <button type="button" class="hablar" aria-label="Hablar con la guía"><span class="frase" aria-hidden="true"></span></button>
      <div class="controles">
        <button type="button" class="principal"></button>
        <button type="button" class="boton-camara" hidden></button>
      </div>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const titulo = raiz.querySelector("h1") as HTMLElement;
  const avisoInicio = raiz.querySelector(".aviso") as HTMLElement;
  const hablar = raiz.querySelector(".hablar") as HTMLButtonElement;
  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement;
  const resumen = raiz.querySelector(".resumen") as HTMLElement;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;
```

Variables nuevas, junto a las del trayecto:

```ts
  let ultimaLecturaEn = -Infinity;
  /** Lo que faltaba al pausar: "cuánto falta" en pausa. */
  let restantePausa: number | null = null;

  // Pedidos hablados.
  let escuchando = false;
  let buscando = false;
```

- [ ] **Step 2: Modo, botones y ayudantes de la navegación**

`ponerResumen()` se reemplaza por `ponerModo()` (y la llamada en `recalcular` y al final de `pantallaGuia` pasa a `ponerModo()`):

```ts
  /** Título, texto de inicio, resumen y botón de cámara: dependen de si hay un trayecto. */
  function ponerModo() {
    titulo.textContent = trayecto ? "Guía del trayecto" : "Guía por cámara";
    avisoInicio.textContent = trayecto ? TEXTO_INICIO_TRAYECTO : TEXTO_INICIO;
    resumen.hidden = !trayecto;
    botonCamara.hidden = !trayecto;
    if (trayecto) resumen.textContent = textoResumen(trayecto);
  }

  function ponerBotones() {
    principal.textContent = trayecto
      ? activo ? "Pausar trayecto" : "Empezar trayecto"
      : activo ? "Pausar guía" : "Empezar guía";
    botonCamara.disabled = !activo;
    botonCamara.textContent = camaraActiva ? "Apagar cámara" : "Encender cámara";
  }
```

En `decirCamara`, la rama sin reparto:

```ts
    } else {
      if (escuchando && !urgente) return; // mientras escucha, la voz está ocupada
      voz.decir(frase, urgente);
      mostrar(frase);
    }
```

En `ciclo`: `tono.actualizar(escuchando ? null : m.tono);` (el pitido se pausa mientras escucha y vuelve en el cuadro siguiente).

En `encenderCamara`: `if (trayecto) void pedirPermisoBrujula();` y en el catch `if (trayecto) apagarCamara(); else pausar();`.

En `pasoNav`:

```ts
    if (lectura && lectura.precisionM <= PRECISION_MAX_M) {
      ultimaLectura = lectura;
      ultimaLecturaEn = ahora;
    }
```

Dos funciones nuevas, antes de `terminar()`:

```ts
  /** El GPS y la navegación del trayecto: al empezar, o con un trayecto que llega por voz. */
  function arrancarNav(miTurno: number, opciones: { sinInicio?: boolean } = {}) {
    if (!trayecto) return;
    reparto = crearReparto(voz, () => nav?.pendiente() ?? false);
    reparto.escuchando(escuchando);
    nav = crearNavegacion(trayecto, opciones);
    restantePausa = null;
    if (deps.posicion) {
      detenerPosicion = deps.posicion.vigilar(
        (l) => pasoNav(l),
        (e) => {
          if (sinPermiso(e) && turno === miTurno) anunciar(AVISO_SIN_UBICACION);
        },
        () => camaraActiva,
      );
    } else {
      anunciar(AVISO_SIN_UBICACION);
    }
    reloj = setInterval(() => pasoNav(null), PASO_NAV_MS);
  }

  function detenerNav() {
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    reparto = null;
  }
```

`terminar()` queda:

```ts
  function terminar() {
    terminado = true;
    detenerNav();
    if (!camaraActiva) soltarWakeLock();
  }
```

La rama del trayecto en `empezar()` queda:

```ts
    if (trayecto) {
      voz.decir(TEXTO_INICIO_TRAYECTO + avisoVoz, false);
      mostrar(TEXTO_INICIO_TRAYECTO);
      mostrarEstado(avisoVoz.trim());
      arrancarNav(miTurno);
      await retenerPantalla(miTurno);
      return;
    }
```

`pausar()` queda:

```ts
  function pausar() {
    activo = false;
    turno++;
    restantePausa = terminado ? null : nav?.restanteM() ?? restantePausa;
    apagarCamara();
    detenerNav();
    voz.callar();
    soltarWakeLock();
    ponerBotones();
  }
```

En el click de `principal`: `mostrarEstado(trayecto ? "Trayecto en pausa." : "Guía en pausa.");`. En el click de `botonCamara`, `botonCamara?.` pasa a `botonCamara.`.

- [ ] **Step 3: Escuchar, atender, buscar y ponerTrayecto**

Después de `pausar()`:

```ts
  /** Un trayecto que llega por voz: reemplaza al actual y se sigue sin repetir el inicio (spec voz §6). */
  function ponerTrayecto(t: TrayectoGuardado) {
    detenerNav();
    trayecto = t;
    terminado = false;
    ponerModo();
    if (!activo) {
      // El toque doble fue el gesto: la guía empieza con el trayecto (la cámara queda como estaba).
      activo = true;
      turno++;
      tono.preparar();
    }
    const miTurno = turno;
    arrancarNav(miTurno, { sinInicio: true });
    ponerBotones();
    void retenerPantalla(miTurno);
  }

  /** La respuesta a un pedido hablado: corta lo que haya. `recordar`: si "repite" la puede repetir. */
  function responder(frase: string, recordar = true) {
    (recordar ? voz : deps.voz).decir(frase, true);
    mostrar(frase);
  }

  function estadoPedido(): EstadoPedido {
    return {
      activo,
      restanteM: !trayecto || terminado ? null : nav ? nav.restanteM() : restantePausa ?? largoDelTrayecto(trayecto),
      destino: trayecto?.destinoNombre ?? null,
      ultimaFrase: voz.ultimaFrase(),
      enLinea: (deps.enLinea ?? (() => navigator.onLine))(),
    };
  }

  async function buscar(lugar: LugarPedido) {
    if (!deps.buscarDestino) return;
    buscando = true;
    try {
      const reciente = ultimaLectura && performance.now() - ultimaLecturaEn < RECIENTE_MS ? ultimaLectura.punto : null;
      const perfil = (trayecto?.perfil as Perfil | undefined) ?? (deps.ultimoPerfil ?? leerUltimoPerfil)();
      const r = await deps.buscarDestino(lugar, { reciente, perfil });
      if (r.trayecto) ponerTrayecto(r.trayecto);
      responder(r.frase);
    } catch {
      responder(FRASE_SIN_CONEXION_BUSQUEDA);
    } finally {
      buscando = false;
    }
  }

  function atender(pedido: Pedido) {
    const { decir, accion } = atenderPedido(pedido, estadoPedido());
    if (accion === "pausar") {
      pausar(); // calla la voz: "Guía en pausa." se dice después
    } else if (accion === "seguir") {
      void empezar(); // empezar dice su inicio
    } else if (accion) {
      if (buscando) return responder(FRASE_YA_BUSCANDO, false);
      if (decir) responder(decir, false);
      void buscar(accion.buscar);
      return;
    }
    if (decir) responder(decir, pedido.tipo !== "no_entendi");
  }

  /** Toque doble: escucha un pedido. Otro toque doble mientras escucha lo cancela, sin decir nada. */
  async function escuchar() {
    const escucha = deps.escucha;
    if (!escucha) return;
    if (escuchando) {
      escucha.cancelar();
      return;
    }
    escuchando = true;
    reparto?.escuchando(true);
    voz.callar();
    tono.detener();
    tono.preparar(); // dentro del gesto
    (deps.vibrar ?? ((ms: number) => navigator.vibrate?.(ms)))(60);
    tono.avisoEscucha();
    let r: ResultadoEscucha;
    try {
      r = await escucha.escuchar();
    } finally {
      escuchando = false;
      reparto?.escuchando(false);
    }
    if ("error" in r) {
      const frase = fraseDeErrorEscucha(r.error);
      if (frase) responder(frase, false);
      return;
    }
    atender(entenderPedido(r.textos));
  }

  const toques = crearDobleToque();
  hablar.addEventListener("pointerdown", (e) => toques.abajo(e.timeStamp));
  hablar.addEventListener("pointerup", (e) => {
    if (toques.arriba(e.timeStamp, e.clientX, e.clientY)) void escuchar();
  });
  hablar.addEventListener("click", (e) => {
    if (toques.click(e.timeStamp)) void escuchar();
  });
```

El final de `pantallaGuia` queda:

```ts
  ponerModo();
  ponerBotones();
  return { anunciar: avisar, informar: mostrarEstado, pausar, empezar, ponerTrayecto, escuchar };
}
```

En `iniciarConTrayecto`, en las deps de `pantallaGuia`:

```ts
    escucha: crearEscucha(),
    buscarDestino: (lugar, { reciente, perfil }) =>
      buscarDestino(lugar, perfil, {
        posicion: () => (reciente ? Promise.resolve(reciente) : posicionDelNavegador()),
        backend: () => import("../cerca/backend"),
        guardar: (t) => guardarTrayecto(t),
      }),
```

Actualizar el comentario de cabecera de `guia.ts` para mencionar el spec de voz (`docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md`).

- [ ] **Step 4: Estilos en `web/guia.html`**

Agregar dentro de `<style>`:

```css
      html {
        touch-action: manipulation; /* sin zoom por toque doble */
      }
      [hidden] {
        display: none !important;
      }
      .hablar {
        min-height: 45vh;
        padding: 1rem;
        touch-action: manipulation;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
      }
      .hablar .frase:empty::before {
        content: "Toque doble para hablar con la guía";
        font-weight: 400;
        opacity: 0.7;
      }
      .controles {
        display: flex;
        gap: 1rem;
      }
      .controles button {
        flex: 1;
      }
```

Y cambiar `.principal` a `min-height: 4rem; font-size: 1.4rem;` (sigue blanco y en negrita), y `.frase` (ahora un `span` dentro del botón grande) a:

```css
      .frase {
        font-size: 1.8rem;
        font-weight: 700;
      }
```

- [ ] **Step 5: Actualizar `web/test/guia/a11y.test.ts`**

- `raiz.querySelector("button")!` pasa a `raiz.querySelector(".principal") as HTMLButtonElement` (líneas ~271 y ~284).
- `const [principal, botonCamara] = raiz.querySelectorAll("button");` (~222) pasa a `const principal = raiz.querySelector(".principal") as HTMLButtonElement; const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement;`.
- La prueba de la línea ~63 (botones visibles) pasa a: los botones sin `hidden` son el de "Hablar con la guía" (por `aria-label`) y "Empezar guía"; el de la cámara existe pero está oculto sin trayecto.
- Pruebas nuevas, con un `escucha` falso (`{ escuchar: vi.fn(async () => ({ textos: [...] })), cancelar: vi.fn() }`):
  1. Un click (sin `pointerdown`) en `.hablar` llama a `escucha.escuchar`, calla la voz, detiene el tono y llama a `tono.avisoEscucha`.
  2. Con un trayecto, "¿cuánto falta?" hace `voz.decir("Faltan 140 metros hasta Biblioteca.", true)` (usar el trayecto que ya usa el archivo; el largo es el del resumen "Hacia Biblioteca · 140 m").
  3. "repite" dice de nuevo, urgente, la última frase dicha.
  4. Sin trayecto, en pausa, "llévame a un baño" con `buscarDestino` falso que devuelve un trayecto: el título pasa a "Guía del trayecto", el resumen y el botón de cámara se ven, el principal dice "Pausar trayecto" y la voz dice la frase de `buscarDestino` después de "Buscando un baño.".
  5. Un error `{ error: "cancelada" }` no dice nada.
  6. El botón grande tiene el nombre accesible fijo "Hablar con la guía" aunque cambie la frase visible.

- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit -p .` → sin errores.
Run: `npx vitest run --exclude test/guia/a11y.test.ts --exclude test/cerca/a11y.test.ts` → PASS.
Run: `npm run build` → sin errores; ningún archivo de `dist` sobre 24 MB.

- [ ] **Step 7: Commit**

```bash
git add web/src/guia/guia.ts web/guia.html web/test/guia/a11y.test.ts
git commit -m "Guía: hablar con la guía con un toque doble"
```

---

### Task 9: verificación en el navegador (la hace el coordinador)

Sin jsdom, la integración se prueba en el navegador con `npm run dev` y la pestaña del navegador integrado:

1. Reemplazar `webkitSpeechRecognition` por uno falso desde la consola (devuelve el texto que se le dé) y `speechSynthesis.speak` por uno que anote las frases.
2. Sin trayecto: click en "Hablar con la guía" → "repite", "cuánto falta", "pausa", "sigue", algo sin sentido.
3. Con `navigator.geolocation.getCurrentPosition` falso en Providencia: "llévame a un baño" y "llévame al punto de silencio" contra el backend real; la pantalla pasa a "Guía del trayecto" y se dice "Te llevo a …".
4. Sin errores en la consola.

Lo que solo se puede probar en el celular queda en el ticket de prueba en el celular: el toque doble con el dedo y con TalkBack, el reconocimiento real con red y sin red, y la cámara y el micrófono a la vez.
