# Guía con trayecto (origen → destino por GPS): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- Desde Trayectos de Cerca, un botón "Guiarme" abre la guía con la ruta guardada.
- La guía lleva a la persona hasta el destino con el GPS: dice los giros, la llegada y cuándo se alejó de la ruta.
- La cámara es opcional.

**Architecture:**
- **Funciones puras, probadas como `orientacion.ts`:**
  - `trayecto.ts`: la geometría de la ruta, los giros y la proyección.
  - `navegacion.ts`: qué decir y cuándo.
  - `reparto.ts`: el reparto de la voz entre la navegación y la cámara.
- **Envolturas finas del navegador:**
  - `posicion.ts`: GPS y brújula.
  - `almacen.ts`: IndexedDB.
- **Pantalla:** `guia.ts` une todo. Cerca suma el botón.

**Tech Stack:** TypeScript, Vite 8, Vitest 5, Web Geolocation API, DeviceOrientation, IndexedDB (`fake-indexeddb` en las pruebas), Supabase RPC `ruta` (solo para recalcular).

**Spec:** `docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md`.

---

## Contexto para quien implementa

- **Dónde trabajar:**
  - Repo: worktree `C:\Dev\Rovalia-guia-trayecto`, rama `guia-trayecto`. Parte de `main` (Cerca) y ya tiene juntada la rama `guia-camara` (la guía con pitido).
  - Todo el código web está en `web/`. Los comandos se corren desde `web/`.
- **Pruebas:**
  - Suite: `npx vitest run --exclude test/guia/a11y.test.ts --exclude test/cerca/a11y.test.ts`. Línea base: 141 pruebas en 8 archivos.
  - Las dos pruebas a11y usan jsdom, que no arranca con el Node 22.14 de este notebook (undici). Deben seguir compilando con `tsc`, aunque no corran.
  - Tipos: `npx tsc --noEmit -p .`. Incluye `src`, `test` y `offline`.
- **Convenciones del proyecto:**
  - Todo en español: nombres, comentarios, commits.
  - Las frases de la guía **describen y nunca ordenan**. Se dice "La ruta dobla a la derecha.", nunca "Dobla a la derecha.".
- **Commits:** cada uno termina con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. **No hacer push.**
- **Tipo de coordenada:** `Coordenada = [lon, lat]` ya existe en `web/src/cerca/textos.ts`. Se importa como tipo desde ahí.
- **Voz:**
  - `Voz` está en `web/src/guia/audio.ts`.
  - `decir(frase, urgente)`: una urgente corta lo que se está diciendo. Una no urgente se descarta si la voz está ocupada.

## Archivos

| Archivo | Qué hace |
|---|---|
| Crear `web/src/guia/trayecto.ts` | Metros ↔ coordenadas, unir tramos, línea, giros y proyección. Puro. |
| Crear `web/src/guia/navegacion.ts` | `crearNavegacion(trayecto).decidir(lectura, ahoraMs)`: las frases del trayecto. Puro. |
| Crear `web/src/guia/reparto.ts` | Reparte la voz entre la navegación y la cámara. Puro, salvo por la `Voz` que recibe. |
| Crear `web/src/guia/posicion.ts` | Rumbo de la marcha (puro), brújula, y `watchPosition` como `FuentePosicion`. |
| Crear `web/src/trayecto/almacen.ts` | `TrayectoGuardado`, `trayectoDesdeRuta`, y `guardarTrayecto` / `leerTrayecto` en IndexedDB. |
| Modificar `web/src/guia/audio.ts` | `Voz.hablando`. |
| Modificar `web/src/guia/guia.ts` | La pantalla con trayecto, el ciclo del GPS, la cámara opcional y el recálculo. |
| Modificar `web/guia.html` | Estilos de `.resumen` y `.boton-camara`. |
| Modificar `web/index.html` y `web/src/cerca/cerca.js` | El botón "Guiarme". |
| Pruebas | `web/test/guia/trayecto.test.ts`, `navegacion.test.ts`, `reparto.test.ts`, `posicion.test.ts`; `web/test/trayecto/almacen.test.ts`; `web/test/cerca/guiarme.test.ts`. Además se ajusta `web/test/guia/a11y.test.ts`. |

---

### Task 1: La ruta como una sola línea (`trayecto.ts`)

**Files:**
- Create: `web/src/guia/trayecto.ts`
- Test: `web/test/guia/trayecto.test.ts`

- [ ] **Step 1: Escribir las pruebas (rojo)**

```ts
// web/test/guia/trayecto.test.ts
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import {
  crearLinea,
  desplazar,
  diferencia,
  distanciaM,
  girosDe,
  proyectar,
  rumboEntre,
  unirTramos,
} from "../../src/guia/trayecto";

// Providencia. p(este, norte) en metros desde O.
const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);

test("desplazar y distanciaM son inversos", () => {
  expect(distanciaM(O, p(30, 40))).toBeCloseTo(50, 6);
});

test("rumboEntre: 0 al norte, 90 al este, 270 al oeste", () => {
  expect(rumboEntre(O, p(0, 10))).toBeCloseTo(0, 6);
  expect(rumboEntre(O, p(10, 0))).toBeCloseTo(90, 6);
  expect(rumboEntre(O, p(-10, 0))).toBeCloseTo(270, 6);
});

test("diferencia: positiva a la derecha, negativa a la izquierda, en (−180, 180]", () => {
  expect(diferencia(350, 10)).toBeCloseTo(20);
  expect(diferencia(10, 350)).toBeCloseTo(-20);
  expect(diferencia(0, 270)).toBeCloseTo(-90);
  expect(diferencia(0, 180)).toBe(180);
});

test("unirTramos da vuelta los tramos que vienen al revés y quita el punto repetido", () => {
  const tramos = [
    [p(0, 50), p(0, 0)],
    [p(0, 100), p(0, 50)],
    [p(0, 100), p(80, 100)],
  ];
  expect(unirTramos(tramos, p(0, 0))).toEqual([p(0, 0), p(0, 50), p(0, 100), p(80, 100)]);
});

test("una esquina a la derecha y una a la izquierda", () => {
  const derecha = girosDe(crearLinea([p(0, 0), p(0, 103), p(84, 103)]));
  expect(derecha).toHaveLength(1);
  expect(derecha[0].lado).toBe("derecha");
  expect(derecha[0].distanciaM).toBeCloseTo(103, 6);

  const izquierda = girosDe(crearLinea([p(0, 0), p(0, 103), p(-84, 103)]));
  expect(izquierda.map((g) => g.lado)).toEqual(["izquierda"]);
});

test("una esquina dibujada con 3 vértices es un solo giro, donde empieza el cambio", () => {
  const giros = girosDe(crearLinea([p(0, 0), p(0, 96), p(2, 99), p(4, 100), p(80, 100)]));
  expect(giros).toHaveLength(1);
  expect(giros[0].lado).toBe("derecha");
  expect(giros[0].distanciaM).toBeCloseTo(96, 6);
});

test("una curva suave de 20° no es giro", () => {
  expect(girosDe(crearLinea([p(0, 0), p(0, 100), p(34.2, 194)]))).toEqual([]);
});

test("proyectar: cuánto se avanzó y a cuántos metros está la ruta", () => {
  const linea = crearLinea([p(0, 0), p(0, 103), p(84, 103)]);
  const r = proyectar(linea, p(3, 50), 0);
  expect(r.distanciaM).toBeCloseTo(50, 3);
  expect(r.alejamientoM).toBeCloseTo(3, 3);
  expect(distanciaM(r.puntoMasCercano, p(0, 50))).toBeLessThan(0.01);
});

test("una ruta de ida y vuelta por la misma vereda no hace saltar la posición", () => {
  const linea = crearLinea([p(0, 0), p(0, 100), p(2, 0)]);
  // De ida, a 30 m: no salta a la vuelta (que pasa a 1,4 m).
  expect(proyectar(linea, p(0, 30), 0).distanciaM).toBeCloseTo(30, 3);
  // De vuelta, ya en 165 m: no salta a la ida.
  expect(Math.abs(proyectar(linea, p(1, 35), 165).distanciaM - 165)).toBeLessThan(1);
});
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npx vitest run test/guia/trayecto.test.ts`
Expected: FAIL. El módulo no existe.

- [ ] **Step 3: Implementar**

```ts
// web/src/guia/trayecto.ts
// La ruta de Rovalia como una sola línea en metros: giros y dónde va la persona sobre ella. Funciones puras.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §4
import type { Coordenada } from "../cerca/textos";

const RAD = Math.PI / 180;
const M_POR_GRADO = 6_371_008.8 * RAD;

/** Un cambio de rumbo de al menos esto (sumado dentro de JUNTAR_GIRO_M) es un giro. */
export const GIRO_MIN_GRADOS = 35;
/** Los cambios de rumbo dentro de estos metros se suman en un solo giro. */
export const JUNTAR_GIRO_M = 15;
/** Un cambio menor a esto no empieza un giro (ruido del dibujo). */
const INICIO_GIRO_GRADOS = 10;
/** Segmentos más cortos que esto no definen rumbo. */
const SEGMENTO_MIN_M = 3;
/** Ventana de búsqueda alrededor del último avance. */
const VENTANA_ATRAS_M = 10;
const VENTANA_ADELANTE_M = 200;
/** Si en la ventana nada queda a menos de esto, se busca en toda la ruta. */
const BUSCAR_TODO_SI_M = 25;

/** Metros: x hacia el este, y hacia el norte. */
export type XY = [x: number, y: number];
export type Giro = { distanciaM: number; lado: "derecha" | "izquierda" };
export type Linea = {
  origen: Coordenada;
  puntos: Coordenada[];
  xy: XY[];
  /** Distancia sobre la línea hasta cada punto. */
  acumulado: number[];
  largoM: number;
};
export type Proyeccion = { distanciaM: number; alejamientoM: number; puntoMasCercano: Coordenada };

/** [lon, lat] → metros respecto de `origen` (equirectangular: el área es chica). */
export function aMetros(origen: Coordenada, p: Coordenada): XY {
  return [(p[0] - origen[0]) * M_POR_GRADO * Math.cos(origen[1] * RAD), (p[1] - origen[1]) * M_POR_GRADO];
}

/** El punto que queda `este` y `norte` metros desde `origen`. */
export function desplazar(origen: Coordenada, este: number, norte: number): Coordenada {
  return [origen[0] + este / (M_POR_GRADO * Math.cos(origen[1] * RAD)), origen[1] + norte / M_POR_GRADO];
}

export const distanciaM = (a: Coordenada, b: Coordenada): number => Math.hypot(...aMetros(a, b));

/** Rumbo de a hacia b en grados: 0 = norte, 90 = este. */
export function rumboXY(a: XY, b: XY): number {
  return (Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD + 360) % 360;
}

export const rumboEntre = (a: Coordenada, b: Coordenada): number => rumboXY([0, 0], aMetros(a, b));

/** Cuánto hay que girar desde el rumbo `a` para quedar en `b`, en (−180, 180]: positivo = a la derecha. */
export function diferencia(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Une los tramos de `ruta` (vienen en orden, pero cada uno puede venir al revés: pgRouting es no dirigido)
 * en una sola polilínea que parte cerca de `origen`. Quita los puntos a menos de 0,5 m del anterior.
 */
export function unirTramos(tramos: readonly (readonly Coordenada[])[], origen: Coordenada): Coordenada[] {
  const linea: Coordenada[] = [];
  for (const tramo of tramos) {
    if (tramo.length === 0) continue;
    const t = [...tramo];
    const ref = linea.length ? linea[linea.length - 1] : origen;
    if (distanciaM(ref, t[t.length - 1]) < distanciaM(ref, t[0])) t.reverse();
    for (const punto of t) {
      if (linea.length && distanciaM(linea[linea.length - 1], punto) < 0.5) continue;
      linea.push(punto);
    }
  }
  return linea;
}

export function crearLinea(puntos: Coordenada[]): Linea {
  const origen = puntos[0];
  const xy = puntos.map((p) => aMetros(origen, p));
  const acumulado = [0];
  for (let i = 1; i < xy.length; i++) {
    acumulado.push(acumulado[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  }
  return { origen, puntos, xy, acumulado, largoM: acumulado[acumulado.length - 1] ?? 0 };
}

const largo = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Los giros de la línea, en orden. Una curva suave no es giro; una esquina con varios vértices es uno solo. */
export function girosDe(linea: Linea): Giro[] {
  // Vértices que definen rumbo: se salta el que queda a menos de SEGMENTO_MIN_M del anterior.
  const ultimo = linea.xy.length - 1;
  const idx: number[] = [0];
  for (let i = 1; i <= ultimo; i++) {
    const cerca = largo(linea.xy[idx[idx.length - 1]], linea.xy[i]) < SEGMENTO_MIN_M;
    if (!cerca) idx.push(i);
    else if (i === ultimo && idx.length > 1) idx[idx.length - 1] = i; // el final manda sobre un vértice muy cercano
  }
  const vertices: { d: number; cambio: number }[] = [];
  for (let k = 1; k + 1 < idx.length; k++) {
    const [a, b, c] = [linea.xy[idx[k - 1]], linea.xy[idx[k]], linea.xy[idx[k + 1]]];
    vertices.push({ d: linea.acumulado[idx[k]], cambio: diferencia(rumboXY(a, b), rumboXY(b, c)) });
  }
  const giros: Giro[] = [];
  let k = 0;
  while (k < vertices.length) {
    if (Math.abs(vertices[k].cambio) < INICIO_GIRO_GRADOS) {
      k++;
      continue;
    }
    const inicio = vertices[k].d;
    let suma = 0;
    while (k < vertices.length && vertices[k].d - inicio <= JUNTAR_GIRO_M) suma += vertices[k++].cambio;
    if (Math.abs(suma) >= GIRO_MIN_GRADOS) giros.push({ distanciaM: inicio, lado: suma > 0 ? "derecha" : "izquierda" });
  }
  return giros;
}

/**
 * Dónde va la persona sobre la línea. Busca solo entre `desdeM − 10` y `desdeM + 200`, así una ruta que vuelve
 * por la misma vereda no hace saltar la posición; si ahí nada queda a menos de 25 m, busca en toda la línea.
 */
export function proyectar(linea: Linea, punto: Coordenada, desdeM = 0): Proyeccion {
  const p = aMetros(linea.origen, punto);
  const buscar = (min: number, max: number) => {
    let mejor: { dist: number; d: number; q: XY } | null = null;
    for (let i = 0; i + 1 < linea.xy.length; i++) {
      const [d0, d1] = [linea.acumulado[i], linea.acumulado[i + 1]];
      if (d1 < min || d0 > max) continue;
      const [a, b] = [linea.xy[i], linea.xy[i + 1]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l2 = dx * dx + dy * dy;
      const seg = d1 - d0;
      const tMin = seg > 0 ? Math.max(0, (min - d0) / seg) : 0;
      const tMax = seg > 0 ? Math.min(1, (max - d0) / seg) : 0;
      const t0 = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
      const t = Math.min(tMax, Math.max(tMin, t0));
      const q: XY = [a[0] + t * dx, a[1] + t * dy];
      const dist = largo(p, q);
      if (!mejor || dist < mejor.dist) mejor = { dist, d: d0 + t * seg, q };
    }
    return mejor;
  };
  let r = buscar(desdeM - VENTANA_ATRAS_M, desdeM + VENTANA_ADELANTE_M);
  if (!r || r.dist > BUSCAR_TODO_SI_M) {
    const todo = buscar(-Infinity, Infinity);
    if (todo && (!r || todo.dist < r.dist)) r = todo;
  }
  if (!r) return { distanciaM: 0, alejamientoM: distanciaM(linea.origen, punto), puntoMasCercano: linea.origen };
  return { distanciaM: r.d, alejamientoM: r.dist, puntoMasCercano: desplazar(linea.origen, r.q[0], r.q[1]) };
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run test/guia/trayecto.test.ts`
Expected: PASS, 9 pruebas.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/trayecto.ts web/test/guia/trayecto.test.ts
git commit -m "Trayecto: la ruta como una línea en metros, con giros y proyección

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: El trayecto guardado en el celular (`almacen.ts`)

Va antes que la navegación, porque `navegacion.ts` usa el tipo `TrayectoGuardado`.

**Files:**
- Create: `web/src/trayecto/almacen.ts`
- Test: `web/test/trayecto/almacen.test.ts`
- Modify: `web/package.json` (devDependency `fake-indexeddb`)

- [ ] **Step 1: Instalar `fake-indexeddb` para las pruebas**

Run: `npm install --save-dev fake-indexeddb`
Expected: queda en `devDependencies` de `web/package.json` y en `package-lock.json`.

- [ ] **Step 2: Escribir las pruebas (rojo)**

```ts
// web/test/trayecto/almacen.test.ts
import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  MAX_TRAYECTOS,
  guardarTrayecto,
  leerTrayecto,
  trayectoDesdeRuta,
  type TrayectoGuardado,
} from "../../src/trayecto/almacen";
import type { Coordenada } from "../../src/cerca/textos";

const a: Coordenada = [-70.61, -33.425];
const b: Coordenada = [-70.609, -33.424];

const ejemplo = (id: string, creadoEn: number): TrayectoGuardado => ({
  id, creadoEn, perfil: "silla", origen: a, origenNombre: "Mi ubicación", destino: b, destinoNombre: "Biblioteca",
  tramos: [[a, b]], largoM: 140,
});

test("guardar y leer", async () => {
  const idb = new IDBFactory();
  await guardarTrayecto(ejemplo("uno", 1), idb);
  expect(await leerTrayecto("uno", idb)).toEqual(ejemplo("uno", 1));
});

test("un id que no existe da null", async () => {
  expect(await leerTrayecto("no-existe", new IDBFactory())).toBeNull();
});

test(`guarda solo los últimos ${MAX_TRAYECTOS}`, async () => {
  const idb = new IDBFactory();
  for (let i = 1; i <= MAX_TRAYECTOS + 2; i++) await guardarTrayecto(ejemplo(`t${i}`, i), idb);
  expect(await leerTrayecto("t1", idb)).toBeNull();
  expect(await leerTrayecto("t2", idb)).toBeNull();
  expect(await leerTrayecto("t3", idb)).not.toBeNull();
  expect(await leerTrayecto(`t${MAX_TRAYECTOS + 2}`, idb)).not.toBeNull();
});

test("guardar con el mismo id reemplaza (recálculo)", async () => {
  const idb = new IDBFactory();
  await guardarTrayecto(ejemplo("uno", 1), idb);
  await guardarTrayecto({ ...ejemplo("uno", 2), largoM: 90 }, idb);
  expect((await leerTrayecto("uno", idb))?.largoM).toBe(90);
});

test("trayectoDesdeRuta guarda los tramos en el orden de la ruta", () => {
  const ruta = {
    perfil: "silla",
    largo_m: 140.4,
    geojson: {
      type: "FeatureCollection" as const,
      features: [
        { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [a, b] }, properties: {} },
        { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [b, a] }, properties: {} },
      ],
    },
  };
  const t = trayectoDesdeRuta(ruta, { origen: a, origenNombre: "Mi ubicación", destino: b, destinoNombre: "Biblioteca" }, 7, "id-1");
  expect(t).toEqual({
    id: "id-1", creadoEn: 7, perfil: "silla", origen: a, origenNombre: "Mi ubicación", destino: b,
    destinoNombre: "Biblioteca", tramos: [[a, b], [b, a]], largoM: 140.4,
  });
});
```

- [ ] **Step 3: Correrlas y ver que fallan**

Run: `npx vitest run test/trayecto/almacen.test.ts`
Expected: FAIL. El módulo no existe.

- [ ] **Step 4: Implementar**

```ts
// web/src/trayecto/almacen.ts
// El trayecto que Cerca prepara y la guía sigue, guardado en el celular (IndexedDB): la guía lo lee sin red.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §2
import type { Coordenada, RutaRovalia } from "../cerca/textos";

export type TrayectoGuardado = {
  id: string;
  creadoEn: number;
  perfil: string;
  origen: Coordenada;
  origenNombre: string;
  destino: Coordenada;
  destinoNombre: string;
  /** La geometría de cada tramo de la ruta, en el orden de la ruta (cada uno puede venir al revés). */
  tramos: Coordenada[][];
  largoM: number;
};

export const MAX_TRAYECTOS = 5;
const BASE = "rovalia";
const ALMACEN = "trayectos";

export function trayectoDesdeRuta(
  ruta: Pick<RutaRovalia, "perfil" | "geojson" | "largo_m">,
  lugares: { origen: Coordenada; origenNombre: string; destino: Coordenada; destinoNombre: string },
  ahora = Date.now(),
  id: string = crypto.randomUUID(),
): TrayectoGuardado {
  return {
    id,
    creadoEn: ahora,
    perfil: ruta.perfil,
    ...lugares,
    tramos: ruta.geojson.features.map((f) => f.geometry.coordinates),
    largoM: ruta.largo_m,
  };
}

function abrir(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const pedido = idb.open(BASE, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(ALMACEN, { keyPath: "id" });
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => mal(pedido.error);
  });
}

/** Guarda (o reemplaza, con el mismo id) y deja solo los últimos MAX_TRAYECTOS. */
export async function guardarTrayecto(t: TrayectoGuardado, idb: IDBFactory = indexedDB): Promise<void> {
  const db = await abrir(idb);
  try {
    await new Promise<void>((ok, mal) => {
      const tx = db.transaction(ALMACEN, "readwrite");
      const almacen = tx.objectStore(ALMACEN);
      almacen.put(t);
      const todos = almacen.getAll();
      todos.onsuccess = () => {
        const viejos = (todos.result as TrayectoGuardado[])
          .sort((x, y) => y.creadoEn - x.creadoEn)
          .slice(MAX_TRAYECTOS);
        for (const v of viejos) almacen.delete(v.id);
      };
      tx.oncomplete = () => ok();
      tx.onerror = () => mal(tx.error);
      tx.onabort = () => mal(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function leerTrayecto(id: string, idb: IDBFactory = indexedDB): Promise<TrayectoGuardado | null> {
  const db = await abrir(idb);
  try {
    return await new Promise((ok, mal) => {
      const pedido = db.transaction(ALMACEN, "readonly").objectStore(ALMACEN).get(id);
      pedido.onsuccess = () => ok((pedido.result as TrayectoGuardado | undefined) ?? null);
      pedido.onerror = () => mal(pedido.error);
    });
  } finally {
    db.close();
  }
}
```

- [ ] **Step 5: Correr y ver que pasan; tipos**

Run: `npx vitest run test/trayecto/almacen.test.ts`, y después `npx tsc --noEmit -p .`
Expected: PASS, 5 pruebas. `tsc` sin errores.

- [ ] **Step 6: Commit**

```bash
git add web/src/trayecto/almacen.ts web/test/trayecto/almacen.test.ts web/package.json web/package-lock.json
git commit -m "Trayecto: guardar y leer el trayecto en el celular (IndexedDB)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Qué dice la navegación (`navegacion.ts`)

**Files:**
- Create: `web/src/guia/navegacion.ts`
- Test: `web/test/guia/navegacion.test.ts`

**Cómo se calcularon los tiempos esperados de las pruebas.**
- Las rutas tienen la esquina en 103 m, y no en 100 m, para que ninguna lectura caiga justo en un umbral (30, 12, 15 m). Así la prueba no depende de un error de redondeo de punto flotante.
- Se camina de a 5 m cada 2 s.
- **Ruta L,** de 187 m: al norte 103 m y al este 84 m.
  - y=75: faltan 28 m, así que dice "En 30 metros…". Es la lectura 15, en t=30000.
  - y=95: faltan 8 m, así que dice "La ruta dobla…". Es la lectura 19, en t=38000.
  - x=70 sobre y=103: el avance es 173 y faltan 14 m, así que dice "Llegaste". Es la lectura 34, en t=68000.
- **Ruta Z,** de 176 m: al norte 103 m, al este 23 m y al norte 50 m. Tiene un giro a la derecha en 103 m y otro a la izquierda en 126 m.
  - Aviso del primer giro en t=30000 y el giro en t=38000.
  - y=100: faltan 26 m para el segundo giro, así que dice "En 25 metros…" en t=40000.
  - x=15: faltan 8 m, así que dice el giro en t=46000.
  - y=140 en el último tramo: el avance es 163, así que dice "Llegaste" en t=64000.
- **Si una prueba no coincide con las reglas:** trázala lectura a lectura y repórtalo. No la ajustes por tu cuenta.

- [ ] **Step 1: Escribir las pruebas (rojo)**

```ts
// web/test/guia/navegacion.test.ts
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import {
  crearNavegacion,
  ladoRelativo,
  redondearMetros,
  todasLasFrasesNav,
  type Lectura,
} from "../../src/guia/navegacion";
import { desplazar } from "../../src/guia/trayecto";
import type { TrayectoGuardado } from "../../src/trayecto/almacen";

const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);
const rango = (a: number, b: number, paso = 5) =>
  Array.from({ length: Math.floor((b - a) / paso) + 1 }, (_, i) => a + i * paso);

function trayecto(puntos: Coordenada[]): TrayectoGuardado {
  return {
    id: "t", creadoEn: 0, perfil: "silla", origen: puntos[0], origenNombre: "Inicio",
    destino: puntos[puntos.length - 1], destinoNombre: "Biblioteca",
    tramos: puntos.slice(1).map((b, i) => [puntos[i], b]), largoM: 0,
  };
}
const L = trayecto([p(0, 0), p(0, 103), p(84, 103)]);
const Z = trayecto([p(0, 0), p(0, 103), p(23, 103), p(23, 153)]);

const lectura = (punto: Coordenada, extra: Partial<Lectura> = {}): Lectura => ({
  punto, precisionM: 5, rumboMarcha: null, rumboBrujula: null, ...extra,
});

/** Entrega las lecturas cada `cadaMs` y devuelve las frases dichas con su tiempo. */
function caminar(nav: ReturnType<typeof crearNavegacion>, lecturas: Lectura[], cadaMs = 2000) {
  return lecturas
    .map((l, i) => ({ t: i * cadaMs, frase: nav.decidir(l, i * cadaMs).frase }))
    .filter((x) => x.frase !== null);
}

test("redondea a 5 m bajo 100 y a 10 m desde 100", () => {
  expect(redondearMetros(28)).toBe(30);
  expect(redondearMetros(26)).toBe(25);
  expect(redondearMetros(2)).toBe(5);
  expect(redondearMetros(187)).toBe(190);
});

test("ladoRelativo: al frente, a tu derecha, a tu izquierda, atrás", () => {
  expect(ladoRelativo(0, 10)).toBe("al frente");
  expect(ladoRelativo(0, 90)).toBe("a tu derecha");
  expect(ladoRelativo(0, 270)).toBe("a tu izquierda");
  expect(ladoRelativo(0, 180)).toBe("atrás");
});

test("un trayecto con un giro: inicio, aviso a 30 m, el giro y la llegada, una vez cada uno", () => {
  const puntos = [...rango(0, 100).map((y) => p(0, y)), ...rango(5, 84).map((x) => p(x, 103)), p(84, 103)];
  expect(caminar(crearNavegacion(L), puntos.map((q) => lectura(q)))).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 30000, frase: "En 30 metros, la ruta dobla a la derecha." },
    { t: 38000, frase: "La ruta dobla a la derecha." },
    { t: 68000, frase: "Llegaste a Biblioteca." },
  ]);
});

test("dos giros seguidos van en orden, y el aviso del segundo espera al primero", () => {
  const puntos = [
    ...rango(0, 100).map((y) => p(0, y)),
    ...rango(5, 20).map((x) => p(x, 103)),
    ...rango(105, 150).map((y) => p(23, y)),
  ];
  expect(caminar(crearNavegacion(Z), puntos.map((q) => lectura(q)))).toEqual([
    { t: 0, frase: "Ruta de 180 metros hasta Biblioteca." },
    { t: 30000, frase: "En 30 metros, la ruta dobla a la derecha." },
    { t: 38000, frase: "La ruta dobla a la derecha." },
    { t: 40000, frase: "En 25 metros, la ruta dobla a la izquierda." },
    { t: 46000, frase: "La ruta dobla a la izquierda." },
    { t: 64000, frase: "Llegaste a Biblioteca." },
  ]);
});

test("si la primera lectura ya está en el giro, no dice el aviso de 30 m; y respeta 1,5 s entre frases", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(lectura(p(0, 97)), 0).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(nav.decidir(null, 1000).frase).toBeNull();
  expect(nav.decidir(null, 1500).frase).toBe("La ruta dobla a la derecha.");
  expect(nav.decidir(lectura(p(0, 100)), 3500).frase).toBeNull();
});

test("te alejaste: tras 2 lecturas lejos, con el lado; se repite a los 20 s; volviste", () => {
  const lejos = () => lectura(p(32, 40), { rumboMarcha: 0 });
  const lecturas = [
    lectura(p(0, 40)),
    lectura(p(30, 40), { rumboMarcha: 0 }),
    ...rango(2, 12, 1).map(() => lejos()), // t = 4000 … 24000
    lectura(p(10, 40)),
  ];
  const alejada = "Te alejaste de la ruta. La ruta está a 30 metros, a tu izquierda.";
  expect(caminar(crearNavegacion(L), lecturas)).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 4000, frase: alejada },
    { t: 24000, frase: alejada },
    { t: 26000, frase: "Volviste a la ruta." },
  ]);
});

test("una sola lectura lejos no basta", () => {
  const lecturas = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(0, 45))];
  expect(caminar(crearNavegacion(L), lecturas).map((x) => x.frase)).toEqual(["Ruta de 190 metros hasta Biblioteca."]);
});

test("el lado sale de la brújula si no hay rumbo de marcha; sin ningún rumbo, solo la distancia", () => {
  const conBrujula = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(32, 40), { rumboBrujula: 180 })];
  expect(caminar(crearNavegacion(L), conBrujula).map((x) => x.frase)[1]).toBe(
    "Te alejaste de la ruta. La ruta está a 30 metros, a tu derecha.",
  );
  const sinRumbo = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(32, 40))];
  expect(caminar(crearNavegacion(L), sinRumbo).map((x) => x.frase)[1]).toBe(
    "Te alejaste de la ruta. La ruta está a 30 metros.",
  );
});

test("las lecturas imprecisas se ignoran", () => {
  const imprecisa = (q: Coordenada) => lectura(q, { precisionM: 40, rumboMarcha: 0 });
  const lecturas = [lectura(p(0, 40)), imprecisa(p(30, 40)), imprecisa(p(32, 40)), imprecisa(p(32, 40))];
  expect(caminar(crearNavegacion(L), lecturas).map((x) => x.frase)).toEqual(["Ruta de 190 metros hasta Biblioteca."]);
});

test("perdí la señal tras 15 s sin una lectura buena; ubicación de nuevo al volver", () => {
  const nav = crearNavegacion(L);
  const dichas: { t: number; frase: string }[] = [];
  const anotar = (t: number, frase: string | null) => frase && dichas.push({ t, frase });
  anotar(0, nav.decidir(lectura(p(0, 0)), 0).frase);
  for (const t of rango(1000, 16000, 1000)) anotar(t, nav.decidir(null, t).frase);
  anotar(17000, nav.decidir(lectura(p(0, 5)), 17000).frase);
  expect(dichas).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 15000, frase: "Perdí la señal de ubicación." },
    { t: 17000, frase: "Ubicación de nuevo." },
  ]);
});

test("después de llegar no dice nada más", () => {
  const nav = crearNavegacion(L);
  // La llegada manda sobre el inicio (la cola se vacía): es lo único que se dice.
  expect(nav.decidir(lectura(p(80, 103)), 0).frase).toBe("Llegaste a Biblioteca.");
  expect(nav.decidir(lectura(p(0, 50)), 4000)).toEqual({ frase: null, alejadaDesde: null, llegada: true });
});

test("alejadaDesde: cuándo empezó a estar alejada (para recalcular)", () => {
  const nav = crearNavegacion(L);
  nav.decidir(lectura(p(0, 40)), 0);
  nav.decidir(lectura(p(30, 40)), 2000);
  expect(nav.decidir(lectura(p(32, 40)), 4000).alejadaDesde).toBe(4000);
  expect(nav.decidir(lectura(p(10, 40)), 6000).alejadaDesde).toBeNull();
});

test("una ruta nueva (recalculada) lo dice", () => {
  expect(crearNavegacion(L, { nueva: true }).decidir(lectura(p(0, 0)), 0).frase).toBe("Ruta nueva de 190 metros.");
});

test("ninguna frase de la navegación da órdenes", () => {
  const todas = todasLasFrasesNav();
  expect(todas.length).toBeGreaterThan(10);
  for (const f of todas) {
    const sinRuta = f.replace(/la ruta dobla/gi, "");
    expect(sinRuta).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue|vuelve|regresa)\b/i);
  }
});
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npx vitest run test/guia/navegacion.test.ts`
Expected: FAIL. El módulo no existe.

- [ ] **Step 3: Implementar**

```ts
// web/src/guia/navegacion.ts
// Qué dice la guía durante un trayecto: inicio, giros, llegada, "te alejaste" y la señal del GPS.
// Función pura como orientacion.ts: describe, nunca ordena.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §5
import type { Coordenada } from "../cerca/textos";
import type { TrayectoGuardado } from "../trayecto/almacen";
import { crearLinea, diferencia, distanciaM, girosDe, proyectar, rumboEntre, unirTramos } from "./trayecto";

/** Lecturas con precisión peor que esto se ignoran. */
export const PRECISION_MAX_M = 25;
/** Sin una lectura buena por este tiempo: "Perdí la señal de ubicación.". */
export const SIN_SENAL_MS = 15_000;
/** Faltando esto o menos para un giro (y más que EN_GIRO_M): "En 30 metros, la ruta dobla…". */
export const AVISO_GIRO_M = 30;
/** Faltando esto o menos: "La ruta dobla…". */
export const EN_GIRO_M = 12;
/** A esto o menos del destino (sobre la ruta o en línea recta): "Llegaste a …". */
export const LLEGADA_M = 15;
/** Más lejos que esto de la ruta, en LECTURAS_ALEJADO lecturas seguidas: "Te alejaste de la ruta.". */
export const ALEJADO_M = 25;
export const LECTURAS_ALEJADO = 2;
/** Estando alejada, a esto o menos de la ruta: "Volviste a la ruta.". */
export const VUELTA_M = 15;
/** Mientras sigue alejada, la frase se repite cada tanto. */
export const REPETIR_ALEJADO_MS = 20_000;
/** Mínimo entre dos frases de navegación. */
export const HUECO_NAV_MS = 1500;
/** Un giro que quedó más de esto atrás sin decirse se da por pasado (p. ej. un salto del GPS). */
const PASADO_M = 10;

export type Lectura = {
  punto: Coordenada;
  precisionM: number;
  /** Hacia dónde camina (GPS), en grados; null si no se sabe. */
  rumboMarcha: number | null;
  /** Hacia dónde apunta el celular (solo con la cámara encendida); null si no se sabe. */
  rumboBrujula: number | null;
};
export type MensajeNav = {
  frase: string | null;
  /** Desde cuándo está alejada de la ruta (para recalcular); null si no lo está. */
  alejadaDesde: number | null;
  llegada: boolean;
};
type Lado = "derecha" | "izquierda";

export const FRASE_SIN_SENAL = "Perdí la señal de ubicación.";
export const FRASE_CON_SENAL = "Ubicación de nuevo.";
export const FRASE_VOLVISTE = "Volviste a la ruta.";

export function redondearMetros(m: number): number {
  return m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10;
}

/** Dónde queda `rumboHacia` visto desde quien mira hacia `rumboPersona`. */
export function ladoRelativo(rumboPersona: number, rumboHacia: number): string {
  const d = diferencia(rumboPersona, rumboHacia);
  if (Math.abs(d) <= 45) return "al frente";
  if (d > 45 && d <= 135) return "a tu derecha";
  if (d < -45 && d >= -135) return "a tu izquierda";
  return "atrás";
}

export const fraseInicio = (largoM: number, destino: string, nueva = false) =>
  nueva ? `Ruta nueva de ${redondearMetros(largoM)} metros.` : `Ruta de ${redondearMetros(largoM)} metros hasta ${destino}.`;
export const fraseAviso = (faltaM: number, lado: Lado) => `En ${redondearMetros(faltaM)} metros, la ruta dobla a la ${lado}.`;
export const fraseGiro = (lado: Lado) => `La ruta dobla a la ${lado}.`;
export const fraseLlegada = (destino: string) => `Llegaste a ${destino}.`;
export const fraseAlejada = (m: number, lado: string | null) =>
  `Te alejaste de la ruta. La ruta está a ${redondearMetros(m)} metros${lado ? `, ${lado}` : ""}.`;

/** Para la prueba de "no da órdenes". */
export function todasLasFrasesNav(): string[] {
  const lados: Lado[] = ["derecha", "izquierda"];
  return [
    fraseInicio(850, "Biblioteca"),
    fraseInicio(420, "Biblioteca", true),
    ...lados.flatMap((l) => [fraseAviso(30, l), fraseGiro(l)]),
    fraseLlegada("Biblioteca"),
    ...[null, "al frente", "a tu derecha", "a tu izquierda", "atrás"].map((l) => fraseAlejada(30, l)),
    FRASE_VOLVISTE,
    FRASE_SIN_SENAL,
    FRASE_CON_SENAL,
  ];
}

/** Ranuras de la cola, en orden de prioridad (el inicio va primero tras la llegada). */
const ORDEN = ["llegada", "inicio", "ruta", "giro", "aviso", "senal"] as const;
type Ranura = (typeof ORDEN)[number];

export function crearNavegacion(t: TrayectoGuardado, opciones: { nueva?: boolean } = {}) {
  const linea = crearLinea(unirTramos(t.tramos, t.origen));
  const fin = linea.puntos[linea.puntos.length - 1];
  const giros = girosDe(linea);
  const dichoEnGiro = giros.map(() => false);
  const avisado = giros.map(() => false);
  const cola = new Map<Ranura, string>();
  let avisoDe = -1; // giro cuyo aviso espera en la cola

  let avanceM = 0;
  let iniciado = false;
  let llego = false;
  let ultimaBuenaEn = -Infinity;
  let senalPerdida = false;
  let lejosSeguidas = 0;
  let alejadaDesde: number | null = null;
  let ultimaAlejadaEn = -Infinity;
  let ultimaFraseEn = -Infinity;

  function sacar(ahoraMs: number): string | null {
    if (ahoraMs - ultimaFraseEn < HUECO_NAV_MS) return null;
    for (const r of ORDEN) {
      const frase = cola.get(r);
      if (!frase) continue;
      cola.delete(r);
      if (r === "aviso") avisoDe = -1;
      ultimaFraseEn = ahoraMs;
      return frase;
    }
    return null;
  }
  const responder = (ahoraMs: number): MensajeNav => ({ frase: sacar(ahoraMs), alejadaDesde, llegada: llego });

  return {
    /** `lectura` null: no llegó una lectura (se llama igual cada ~250 ms, para la señal y el ritmo). */
    decidir(lectura: Lectura | null, ahoraMs: number): MensajeNav {
      if (llego) return responder(ahoraMs);

      if (!lectura || lectura.precisionM > PRECISION_MAX_M) {
        if (Number.isFinite(ultimaBuenaEn) && !senalPerdida && ahoraMs - ultimaBuenaEn >= SIN_SENAL_MS) {
          senalPerdida = true;
          cola.set("senal", FRASE_SIN_SENAL);
        }
        return responder(ahoraMs);
      }
      if (senalPerdida) {
        senalPerdida = false;
        cola.set("senal", FRASE_CON_SENAL);
      }
      ultimaBuenaEn = ahoraMs;
      if (!iniciado) {
        iniciado = true;
        cola.set("inicio", fraseInicio(linea.largoM, t.destinoNombre, opciones.nueva));
      }

      const p = proyectar(linea, lectura.punto, avanceM);
      const enRuta = p.alejamientoM <= ALEJADO_M;
      if (enRuta) avanceM = p.distanciaM;

      // Llegada: manda sobre todo y después no se dice nada más.
      if ((enRuta && linea.largoM - avanceM <= LLEGADA_M) || distanciaM(lectura.punto, fin) <= LLEGADA_M) {
        llego = true;
        alejadaDesde = null;
        cola.clear();
        cola.set("llegada", fraseLlegada(t.destinoNombre));
        return responder(ahoraMs);
      }

      // Alejada de la ruta.
      const rumbo = lectura.rumboMarcha ?? lectura.rumboBrujula;
      const lado = () => (rumbo === null ? null : ladoRelativo(rumbo, rumboEntre(lectura.punto, p.puntoMasCercano)));
      lejosSeguidas = enRuta ? 0 : lejosSeguidas + 1;
      if (alejadaDesde === null && lejosSeguidas >= LECTURAS_ALEJADO) {
        alejadaDesde = ultimaAlejadaEn = ahoraMs;
        cola.set("ruta", fraseAlejada(p.alejamientoM, lado()));
      } else if (alejadaDesde !== null && p.alejamientoM <= VUELTA_M) {
        alejadaDesde = null;
        cola.set("ruta", FRASE_VOLVISTE);
      } else if (alejadaDesde !== null && ahoraMs - ultimaAlejadaEn >= REPETIR_ALEJADO_MS) {
        ultimaAlejadaEn = ahoraMs;
        cola.set("ruta", fraseAlejada(p.alejamientoM, lado()));
      }

      // Giros: solo sobre la ruta, de a uno (el aviso del siguiente espera a que se diga el anterior).
      if (alejadaDesde === null && enRuta) {
        const k = dichoEnGiro.findIndex((dicho, i) => !dicho && giros[i].distanciaM - avanceM > -PASADO_M);
        for (let i = 0; i < (k === -1 ? giros.length : k); i++) dichoEnGiro[i] = avisado[i] = true;
        if (k !== -1) {
          const falta = giros[k].distanciaM - avanceM;
          if (falta <= EN_GIRO_M) {
            dichoEnGiro[k] = avisado[k] = true;
            if (avisoDe === k) {
              cola.delete("aviso");
              avisoDe = -1;
            }
            cola.set("giro", fraseGiro(giros[k].lado));
          } else if (falta <= AVISO_GIRO_M && !avisado[k]) {
            avisado[k] = true;
            avisoDe = k;
            cola.set("aviso", fraseAviso(falta, giros[k].lado));
          }
        }
      }
      return responder(ahoraMs);
    },
  };
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run test/guia/navegacion.test.ts`
Expected: PASS, 13 pruebas.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/navegacion.ts web/test/guia/navegacion.test.ts
git commit -m "Navegación: inicio, giros, llegada, te alejaste y señal del GPS; describe, no ordena

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Una sola voz para la navegación y la cámara (`reparto.ts`, `Voz.hablando`)

**Files:**
- Create: `web/src/guia/reparto.ts`
- Modify: `web/src/guia/audio.ts` (tipo `Voz` y `crearVoz`)
- Modify: `web/test/guia/a11y.test.ts` (las dos voces falsas suman `hablando: false`)
- Test: `web/test/guia/reparto.test.ts`

- [ ] **Step 1: Escribir las pruebas (rojo)**

```ts
// web/test/guia/reparto.test.ts
import { expect, test } from "vitest";
import { HUECO_MS, crearReparto } from "../../src/guia/reparto";

function vozFalsa() {
  const dichas: [string, boolean][] = [];
  return { dichas, hablando: false, decir(frase: string, urgente = false) { dichas.push([frase, urgente]); } };
}

test("la urgente de la cámara se dice al tiro y corta, aunque la voz esté hablando", () => {
  const voz = vozFalsa();
  voz.hablando = true;
  const r = crearReparto(voz);
  expect(r.camara("Silla en el camino.", true, 0)).toBe("Silla en el camino.");
  expect(voz.dichas).toEqual([["Silla en el camino.", true]]);
});

test("la de navegación espera a que la voz esté libre y al hueco, y no se pierde", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.camara("Mesa a la derecha, lejos.", false, 0);
  r.navegacion("En 30 metros, la ruta dobla a la derecha.");
  voz.hablando = true;
  expect(r.avanzar(HUECO_MS)).toBeNull();
  voz.hablando = false;
  expect(r.avanzar(HUECO_MS - 1)).toBeNull();
  expect(r.avanzar(HUECO_MS)).toBe("En 30 metros, la ruta dobla a la derecha.");
  expect(r.avanzar(HUECO_MS * 3)).toBeNull();
});

test("la no urgente de la cámara cede ante una de navegación que espera", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.navegacion("La ruta dobla a la izquierda.");
  expect(r.camara("Persona al frente, lejos.", false, 0)).toBeNull();
  expect(r.avanzar(0)).toBe("La ruta dobla a la izquierda.");
  expect(voz.dichas).toEqual([["La ruta dobla a la izquierda.", false]]);
});

test("varias de navegación esperando salen en orden, con el hueco entre ellas", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  voz.hablando = true;
  r.navegacion("Ruta de 190 metros hasta Biblioteca.");
  r.navegacion("En 30 metros, la ruta dobla a la derecha.");
  voz.hablando = false;
  expect(r.avanzar(0)).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(r.avanzar(HUECO_MS)).toBe("En 30 metros, la ruta dobla a la derecha.");
});
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npx vitest run test/guia/reparto.test.ts`
Expected: FAIL. El módulo no existe.

- [ ] **Step 3: `Voz.hablando` en `audio.ts`**

En el tipo `Voz`, después de `callar(): void;`:

```ts
  /** Si está diciendo algo (o tiene algo por decir). */
  readonly hablando: boolean;
```

En el objeto que devuelve `crearVoz()`, después de `callar() { … },`:

```ts
    get hablando() {
      return Boolean(sintesis && (sintesis.speaking || sintesis.pending));
    },
```

En `web/test/guia/a11y.test.ts`, agregar `hablando: false` a las dos voces falsas (líneas 14 y 164):

```ts
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Paulina", lang: "es-CL", hablando: false },
```

```ts
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Samantha", lang: "en-US", hablando: false },
```

- [ ] **Step 4: Implementar `reparto.ts`**

```ts
// web/src/guia/reparto.ts
// Una sola voz para dos fuentes: la cámara (obstáculos) y la navegación (giros, llegada).
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §7
import type { Voz } from "./audio";

/** Mínimo entre una frase y la siguiente de navegación. */
export const HUECO_MS = 1500;
/** Frases de navegación que pueden esperar; si llegan más, se descarta la más vieja (ya describe algo pasado). */
const MAX_ESPERANDO = 3;

export type Reparto = {
  /** Una frase de navegación: espera a que la voz esté libre y al hueco. No se pierde. */
  navegacion(frase: string): void;
  /** Una frase de la cámara. La urgente se dice al tiro; la otra cede si hay navegación esperando. Devuelve lo dicho. */
  camara(frase: string, urgente: boolean, ahoraMs: number): string | null;
  /** Dice la frase de navegación que espera, si ya se puede. Devuelve lo dicho. */
  avanzar(ahoraMs: number): string | null;
};

export function crearReparto(voz: Pick<Voz, "decir" | "hablando">): Reparto {
  const esperando: string[] = [];
  let ultimaEn = -Infinity;
  const decir = (frase: string, urgente: boolean, ahoraMs: number) => {
    voz.decir(frase, urgente);
    ultimaEn = ahoraMs;
    return frase;
  };
  return {
    navegacion(frase) {
      esperando.push(frase);
      if (esperando.length > MAX_ESPERANDO) esperando.shift();
    },
    camara(frase, urgente, ahoraMs) {
      if (urgente) return decir(frase, true, ahoraMs);
      if (esperando.length || voz.hablando) return null;
      return decir(frase, false, ahoraMs);
    },
    avanzar(ahoraMs) {
      if (!esperando.length || voz.hablando || ahoraMs - ultimaEn < HUECO_MS) return null;
      return decir(esperando.shift()!, false, ahoraMs);
    },
  };
}
```

- [ ] **Step 5: Correr las pruebas y los tipos**

Run: `npx vitest run test/guia/reparto.test.ts test/guia/audio.test.ts`, y después `npx tsc --noEmit -p .`
Expected: PASS. `tsc` sin errores.

- [ ] **Step 6: Commit**

```bash
git add web/src/guia/reparto.ts web/src/guia/audio.ts web/test/guia/reparto.test.ts web/test/guia/a11y.test.ts
git commit -m "Guía: una sola voz para la navegación y la cámara

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Posición y rumbo (`posicion.ts`)

**Files:**
- Create: `web/src/guia/posicion.ts`
- Test: `web/test/guia/posicion.test.ts`

- [ ] **Step 1: Escribir las pruebas (rojo)**

```ts
// web/test/guia/posicion.test.ts
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import { crearRumboMarcha, escucharBrujula, sinPermiso } from "../../src/guia/posicion";
import { desplazar } from "../../src/guia/trayecto";

const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);

test("rumbo de marcha: el del GPS si va a más de 0,5 m/s", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), 120, 1.2, 5, 0)).toBe(120);
});

test("rumbo de marcha: sin rumbo del GPS, sale de dos lecturas a más de 5 m", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), null, null, 5, 0)).toBeNull();
  expect(rumbo(p(0, 3), null, null, 5, 1000)).toBeNull(); // 3 m: muy poco
  expect(rumbo(p(0, 6), null, 0.2, 5, 2000)).toBeCloseTo(0, 3);
  expect(rumbo(p(0, 7), null, null, 5, 3000)).toBeCloseTo(0, 3); // sigue vigente
  expect(rumbo(p(0, 7), null, null, 5, 12_500)).toBeNull(); // más de 10 s sin moverse
});

test("rumbo de marcha: una lectura imprecisa no da rumbo", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), 90, 1.5, 40, 0)).toBeNull();
});

test("brújula: Android (absoluta) e iOS; una lectura no absoluta se ignora", () => {
  const objetivo = new EventTarget();
  const brujula = escucharBrujula(objetivo);
  expect(brujula.leer()).toBeNull();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { absolute: false, alpha: 30 }));
  expect(brujula.leer()).toBeNull();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"), { absolute: true, alpha: 90 }));
  expect(brujula.leer()).toBe(270);
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { webkitCompassHeading: 45 }));
  expect(brujula.leer()).toBe(45);
  brujula.detener();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { webkitCompassHeading: 10 }));
  expect(brujula.leer()).toBe(45);
});

test("sinPermiso: solo el código 1 de la geolocalización", () => {
  expect(sinPermiso({ code: 1 })).toBe(true);
  expect(sinPermiso({ code: 2 })).toBe(false);
  expect(sinPermiso(null)).toBe(false);
});
```

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npx vitest run test/guia/posicion.test.ts`
Expected: FAIL. El módulo no existe.

- [ ] **Step 3: Implementar**

```ts
// web/src/guia/posicion.ts
// GPS y brújula del celular → Lectura para la navegación.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §6
import type { Coordenada } from "../cerca/textos";
import { PRECISION_MAX_M, type Lectura } from "./navegacion";
import { distanciaM, rumboEntre } from "./trayecto";

/** Sobre esta velocidad (m/s) se usa el rumbo que da el GPS. */
const VELOCIDAD_MIN = 0.5;
/** Para calcular el rumbo con dos lecturas, tienen que estar al menos a esto. */
const MOVIMIENTO_MIN_M = 5;
/** Un rumbo calculado vale por este tiempo. */
const RUMBO_VIGENTE_MS = 10_000;

export type FuentePosicion = {
  /** Empieza a entregar lecturas. `alFallar`: sin permiso o sin GPS. Devuelve cómo detenerla. */
  vigilar(alLeer: (l: Lectura) => void, alFallar: (e: unknown) => void, brujulaActiva: () => boolean): () => void;
};

/** El error de geolocalización es "sin permiso" (code 1). */
export const sinPermiso = (e: unknown): boolean => (e as { code?: number } | null)?.code === 1;

/** Hacia dónde camina la persona: el rumbo del GPS si se mueve, o el de dos lecturas a más de 5 m. */
export function crearRumboMarcha() {
  let ancla: Coordenada | null = null;
  let ultimo: { rumbo: number; en: number } | null = null;
  return (punto: Coordenada, heading: number | null, speed: number | null, precisionM: number, ahoraMs: number) => {
    if (precisionM > PRECISION_MAX_M) return null;
    if (heading !== null && Number.isFinite(heading) && (speed ?? 0) >= VELOCIDAD_MIN) {
      ultimo = { rumbo: heading, en: ahoraMs };
      ancla = punto;
      return heading;
    }
    if (!ancla) ancla = punto;
    else if (distanciaM(ancla, punto) > MOVIMIENTO_MIN_M) {
      ultimo = { rumbo: rumboEntre(ancla, punto), en: ahoraMs };
      ancla = punto;
    }
    return ultimo && ahoraMs - ultimo.en < RUMBO_VIGENTE_MS ? ultimo.rumbo : null;
  };
}

type EventoBrujula = Event & { absolute?: boolean; alpha?: number | null; webkitCompassHeading?: number };

/** La brújula: `deviceorientationabsolute` en Android, `webkitCompassHeading` en iOS. */
export function escucharBrujula(objetivo: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window) {
  let rumbo: number | null = null;
  const alGirar = (e: Event) => {
    const ev = e as EventoBrujula;
    if (typeof ev.webkitCompassHeading === "number") rumbo = ev.webkitCompassHeading;
    else if (ev.absolute && typeof ev.alpha === "number") rumbo = (360 - ev.alpha) % 360;
  };
  objetivo.addEventListener("deviceorientationabsolute", alGirar);
  objetivo.addEventListener("deviceorientation", alGirar);
  return {
    leer: () => rumbo,
    detener() {
      objetivo.removeEventListener("deviceorientationabsolute", alGirar);
      objetivo.removeEventListener("deviceorientation", alGirar);
    },
  };
}

/** iOS pide permiso para la brújula, y solo dentro de un gesto. En otros navegadores no hace nada. */
export async function pedirPermisoBrujula(): Promise<void> {
  const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceOrientationEvent;
  try {
    await D?.requestPermission?.();
  } catch {
    // Sin brújula: se usa el rumbo de la marcha.
  }
}

export function fuentePosicionNavegador(): FuentePosicion {
  return {
    vigilar(alLeer, alFallar, brujulaActiva) {
      const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
      if (!geo) {
        alFallar({ code: 2 });
        return () => {};
      }
      const rumbo = crearRumboMarcha();
      const brujula = escucharBrujula();
      const id = geo.watchPosition(
        (pos) => {
          const c = pos.coords;
          const punto: Coordenada = [c.longitude, c.latitude];
          alLeer({
            punto,
            precisionM: c.accuracy,
            rumboMarcha: rumbo(punto, c.heading, c.speed, c.accuracy, performance.now()),
            rumboBrujula: brujulaActiva() ? brujula.leer() : null,
          });
        },
        alFallar,
        { enableHighAccuracy: true, maximumAge: 2000 },
      );
      return () => {
        geo.clearWatch(id);
        brujula.detener();
      };
    },
  };
}
```

- [ ] **Step 4: Correr y ver que pasan; tipos**

Run: `npx vitest run test/guia/posicion.test.ts`, y después `npx tsc --noEmit -p .`
Expected: PASS, 5 pruebas. `tsc` sin errores.

- [ ] **Step 5: Commit**

```bash
git add web/src/guia/posicion.ts web/test/guia/posicion.test.ts
git commit -m "Guía: posición del GPS, rumbo de la marcha y brújula

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: "Guiarme" en Trayectos de Cerca

**Files:**
- Modify: `web/index.html` (dentro de `<section hidden id="backend-route-result" …>`, después de `<p id="backend-route-coverage" class="muted"></p>`)
- Modify: `web/src/cerca/cerca.js` (import y `bindBackendRoutes()`)
- Test: `web/test/cerca/guiarme.test.ts`

- [ ] **Step 1: Escribir la prueba (rojo)**

```ts
// web/test/cerca/guiarme.test.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const html = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");
const js = readFileSync(resolve(import.meta.dirname, "../../src/cerca/cerca.js"), "utf8");

test("'Guiarme' está dentro del resultado del trayecto (solo aparece con un resultado)", () => {
  const inicio = html.indexOf('id="backend-route-result"');
  const fin = html.indexOf("</section>", inicio);
  expect(inicio).toBeGreaterThan(-1);
  expect(html.slice(inicio, fin)).toMatch(/<button type="button" class="primary" id="guide-route">Guiarme<\/button>/);
});

test("'Guiarme' guarda el trayecto y abre la guía con su id", () => {
  expect(js).toContain('from "../trayecto/almacen"');
  expect(js).toMatch(/guardarTrayecto\(/);
  expect(js).toContain('"guia.html?trayecto="');
});
```

- [ ] **Step 2: Correrla y ver que falla**

Run: `npx vitest run test/cerca/guiarme.test.ts`
Expected: FAIL. El botón no existe.

- [ ] **Step 3: El botón en `index.html`**

Después de `<p id="backend-route-coverage" class="muted"></p>`, agregar:

```html
                <button type="button" class="primary" id="guide-route">Guiarme</button>
```

- [ ] **Step 4: El manejador en `cerca.js`**

Después de `import * as rovalia from "./backend";`, agregar:

```js
import { guardarTrayecto, trayectoDesdeRuta } from "../trayecto/almacen";
```

Al final de `bindBackendRoutes()`, antes de su `}` de cierre, agregar:

```js
  // Guiarme: el trayecto queda guardado en el celular y la guía lo sigue por GPS, aunque se corte la red.
  byId("guide-route").addEventListener("click", async () => {
    if (!backendRoute) return;
    try {
      const trayecto = trayectoDesdeRuta(backendRoute, {
        origen: backendRoute.origin, origenNombre: backendRoute.originName,
        destino: backendRoute.destination, destinoNombre: backendRoute.destinationName
      });
      await guardarTrayecto(trayecto);
      location.href = "guia.html?trayecto=" + encodeURIComponent(trayecto.id);
    } catch {
      byId("backend-route-status").textContent = "No pude guardar el trayecto en este celular.";
    }
  });
```

`backendRoute` ya trae `origin`, `destination`, `originName` y `destinationName`, tanto por "Calcular con Rovalia" como por "Buscar la pausa más cercana". Hay que confirmarlo en `runRouteRequest` y en `bindBackendRoutes()`.

- [ ] **Step 5: Correr la prueba, la suite y los tipos**

Run: `npx vitest run test/cerca/guiarme.test.ts`, después la suite completa (ver Contexto), y después `npx tsc --noEmit -p .`
Expected: PASS. `tsc` sin errores.

- [ ] **Step 6: Commit**

```bash
git add web/index.html web/src/cerca/cerca.js web/test/cerca/guiarme.test.ts
git commit -m "Cerca: 'Guiarme' guarda el trayecto y abre la guía

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: La pantalla de la guía con trayecto (`guia.ts`, `guia.html`)

**Files:**
- Modify: `web/src/guia/guia.ts` (se reemplaza completo por el de abajo)
- Modify: `web/guia.html` (estilos)
- Modify: `web/test/guia/a11y.test.ts` (dos pruebas nuevas del modo trayecto)

**Qué cambia y qué no:**
- **Sin `?trayecto`, la pantalla es la misma de hoy.** Las pruebas a11y existentes siguen describiendo ese modo.
- **Lo nuevo:**
  - el modo trayecto;
  - la cámara como encendido aparte (`encenderCamara` / `apagarCamara`), con su propio turno;
  - las frases de la cámara pasan por `decirCamara`, que usa el reparto cuando hay trayecto.

- [ ] **Step 1: Pruebas a11y del modo trayecto**

Estas pruebas no corren con el Node 22.14 de este notebook, pero deben compilar. Agregar al final de `web/test/guia/a11y.test.ts`:

```ts
const trayectoDePrueba = {
  id: "t", creadoEn: 0, perfil: "silla", origen: [-70.61, -33.425] as [number, number], origenNombre: "Inicio",
  destino: [-70.609, -33.424] as [number, number], destinoNombre: "Biblioteca",
  tramos: [[[-70.61, -33.425], [-70.609, -33.424]] as [number, number][]], largoM: 140,
};

test("con trayecto: resumen, 'Empezar trayecto' y la cámara se enciende aparte", async () => {
  const deps = depsFalsas({ trayecto: trayectoDePrueba, posicion: { vigilar: vi.fn(() => () => {}) } });
  pantalla = pantallaGuia(raiz, deps);
  expect(raiz.querySelector(".resumen")?.textContent).toBe("Hacia Biblioteca · 140 m");
  const [principal, botonCamara] = raiz.querySelectorAll("button");
  expect(principal.textContent).toBe("Empezar trayecto");
  expect(botonCamara.textContent).toBe("Encender cámara");
  expect((botonCamara as HTMLButtonElement).disabled).toBe(true);
  principal.click();
  await Promise.resolve();
  expect(principal.textContent).toBe("Pausar trayecto");
  expect(deps.camara.abrir).not.toHaveBeenCalled();
  expect((botonCamara as HTMLButtonElement).disabled).toBe(false);
  const r = await axe.run(raiz);
  expect(r.violations).toEqual([]);
});

test("con trayecto, sin permiso de ubicación: lo dice", async () => {
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn((_leer, fallar) => { fallar({ code: 1 }); return () => {}; }) },
  });
  pantalla = pantallaGuia(raiz, deps);
  raiz.querySelector("button")!.click();
  await Promise.resolve();
  expect(raiz.querySelector(".estado")?.textContent).toBe("Necesito tu ubicación para seguir el trayecto.");
});
```

- [ ] **Step 2: Reemplazar `web/src/guia/guia.ts`**

```ts
// Pantalla de la guía y sus dos ciclos: la cámara (capturar → detectar → decidir → voz y pitido) y, con un
// trayecto, el GPS (lectura → navegación → voz). Spec del trayecto: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md
import type { Perfil } from "../cerca/backend";
import type { Coordenada } from "../cerca/textos";
import { guardarTrayecto, leerTrayecto, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { crearTono, crearVoz, type ReproductorTono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { DetectorHibrido } from "./hibrido";
import { crearNavegacion, type Lectura } from "./navegacion";
import { crearGuia } from "./orientacion";
import { fuentePosicionNavegador, pedirPermisoBrujula, sinPermiso, type FuentePosicion } from "./posicion";
import { crearReparto, type Reparto } from "./reparto";
import { prepararSinConexion } from "./sinConexion";
import type { Cuadro, Detector } from "./tipos";

export type Camara = {
  abrir(video: HTMLVideoElement): Promise<void>;
  capturar(video: HTMLVideoElement): Promise<Cuadro>;
  mantenerPantalla(): Promise<() => void>;
  /** Detiene el stream de la cámara (se apaga el indicador). */
  cerrar(video: HTMLVideoElement): void;
};

export type DepsGuia = {
  detector: Detector;
  voz: Voz;
  tono: ReproductorTono;
  camara: Camara;
  /** Con trayecto, la guía sigue la ruta por GPS y la cámara es opcional. */
  trayecto?: TrayectoGuardado | null;
  posicion?: FuentePosicion;
  /** Una ruta nueva desde `desde` hasta el mismo destino; null si no se pudo. */
  recalcular?: (desde: Coordenada, t: TrayectoGuardado) => Promise<TrayectoGuardado | null>;
  enLinea?: () => boolean;
  /** Se pidió un trayecto (?trayecto=) que no está en este celular. */
  trayectoNoEncontrado?: boolean;
};

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";
export const TEXTO_INICIO_TRAYECTO =
  "Rovalia te acompaña por la ruta con el GPS. No reemplaza tu bastón ni tu perro guía. " +
  "Puedes llevar el celular guardado. Enciende la cámara para que te avise de los obstáculos.";
export const AVISO_SIN_UBICACION = "Necesito tu ubicación para seguir el trayecto.";
export const AVISO_SIN_TRAYECTO = "No encontré el trayecto. Prepáralo en Trayectos.";

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo). */
const CADENCIA_MS = 250;
/** Cada cuánto la navegación revisa la señal y el ritmo, aunque no llegue una lectura. */
const PASO_NAV_MS = 250;
/** Alejada de la ruta por este tiempo y con red: se pide una ruta nueva. */
const RECALCULAR_TRAS_MS = 10_000;
const RECALCULAR_CADA_MS = 30_000;

export const AVISO_FALLA = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
const FALLOS_PARA_AVISAR = 3;
const AVISO_FALLA_CADA_MS = 10_000;

export function mensajeDeErrorDeCamara(e: unknown): string {
  const nombre = (e as { name?: string } | null)?.name ?? "";
  if (nombre === "NotAllowedError" || nombre === "SecurityError" || nombre === "PermissionDeniedError") {
    return "Necesito permiso para usar la cámara. Actívalo en el navegador y vuelve a intentar.";
  }
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError" || nombre === "DevicesNotFoundError") {
    return "Este dispositivo no tiene cámara disponible.";
  }
  if (nombre === "NotSupportedError") {
    return "Este navegador no permite usar la cámara en esta página. Ábrela con una dirección https.";
  }
  return "No pude abrir la cámara. Vuelve a intentar.";
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function pantallaGuia(raiz: HTMLElement, deps: DepsGuia) {
  const { detector, voz, tono, camara } = deps;
  let trayecto = deps.trayecto ?? null;
  const conTrayecto = trayecto !== null;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = `
    <main class="guia">
      <h1>${conTrayecto ? "Guía del trayecto" : "Guía por cámara"}</h1>
      ${conTrayecto ? '<p class="resumen"></p>' : ""}
      <p class="aviso">${conTrayecto ? TEXTO_INICIO_TRAYECTO : TEXTO_INICIO}</p>
      <button type="button" class="principal"></button>
      ${conTrayecto ? '<button type="button" class="boton-camara"></button>' : ""}
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement | null;
  const resumen = raiz.querySelector(".resumen") as HTMLElement | null;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;

  /** Cambia en cada inicio o pausa de la guía: lo que quedó en vuelo de antes se detiene al verlo. */
  let turno = 0;
  let activo = false;
  let soltarPantalla: (() => void) | null = null;

  // Cámara.
  let guia: ReturnType<typeof crearGuia> | null = null;
  let turnoCamara = 0;
  let camaraActiva = false;
  let fallosSeguidos = 0;
  let ultimoAvisoFalla = -Infinity;

  // Trayecto.
  let nav: ReturnType<typeof crearNavegacion> | null = null;
  let reparto: Reparto | null = null;
  let detenerPosicion: (() => void) | null = null;
  let reloj: ReturnType<typeof setInterval> | null = null;
  let ultimaLectura: Lectura | null = null;
  let recalculando = false;
  let ultimoRecalculo = -Infinity;

  /** Frases de guía: las dice la voz; aquí solo se ven (no es región viva, para no oírlas dos veces). */
  function mostrar(frase: string) {
    fraseVisible.textContent = frase;
  }

  /** Estado y errores: van a la región aria-live. */
  function mostrarEstado(texto: string) {
    estado.textContent = texto;
  }

  /** Avisos del sistema (modo sin conexión, errores): se dicen cortando lo anterior y van a la región viva. */
  function anunciar(frase: string) {
    voz.decir(frase, true);
    mostrarEstado(frase);
  }

  function ponerResumen() {
    if (resumen && trayecto) resumen.textContent = `Hacia ${trayecto.destinoNombre} · ${Math.round(trayecto.largoM)} m`;
  }

  function ponerBotones() {
    principal.textContent = conTrayecto
      ? activo ? "Pausar trayecto" : "Empezar trayecto"
      : activo ? "Pausar guía" : "Empezar guía";
    if (botonCamara) {
      botonCamara.disabled = !activo;
      botonCamara.textContent = camaraActiva ? "Apagar cámara" : "Encender cámara";
    }
  }

  /** Frases de la cámara: con trayecto comparten la voz con la navegación. */
  function decirCamara(frase: string, urgente: boolean) {
    if (reparto) {
      const dicha = reparto.camara(frase, urgente, performance.now());
      if (dicha) mostrar(dicha);
    } else {
      voz.decir(frase, urgente);
      mostrar(frase);
    }
  }

  async function ciclo(miTurno: number) {
    while (camaraActiva && turnoCamara === miTurno) {
      const inicio = performance.now();
      try {
        const cuadro = await camara.capturar(video);
        const dets = await detector.detectar(cuadro);
        if (!camaraActiva || turnoCamara !== miTurno || !guia) break;
        const m = guia.decidir(dets, performance.now());
        tono.actualizar(m.tono);
        if (m.frase) decirCamara(m.frase, m.urgente);
        fallosSeguidos = 0;
      } catch {
        // Un cuadro que falla (p. ej. el modelo local no cargó) no detiene la guía, pero no se calla.
        if (!camaraActiva || turnoCamara !== miTurno) break;
        guia?.silenciarTono();
        tono.actualizar(null); // sin detección no se sabe qué hay en el camino
        fallosSeguidos++;
        const ahora = performance.now();
        if (fallosSeguidos >= FALLOS_PARA_AVISAR && ahora - ultimoAvisoFalla >= AVISO_FALLA_CADA_MS) {
          ultimoAvisoFalla = ahora;
          anunciar(AVISO_FALLA);
        }
      }
      await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
    }
  }

  /** Mantiene la pantalla encendida mientras la guía de este turno siga activa. */
  async function retenerPantalla(miTurno: number) {
    if (soltarPantalla) return;
    const soltar = await camara.mantenerPantalla();
    if (turno !== miTurno || soltarPantalla) {
      soltar();
      return;
    }
    soltarPantalla = soltar;
  }

  async function encenderCamara(miTurno: number) {
    tono.preparar(); // dentro del gesto del usuario: algunos navegadores solo dejan sonar desde ahí
    if (conTrayecto) void pedirPermisoBrujula(); // iOS: también dentro del gesto
    guia = crearGuia(); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    camaraActiva = true;
    const miCamara = ++turnoCamara;
    ponerBotones();
    try {
      await camara.abrir(video);
    } catch (e) {
      if (turno !== miTurno || turnoCamara !== miCamara) return;
      if (conTrayecto) apagarCamara();
      else pausar(); // sin trayecto, sin cámara no hay guía
      anunciar(mensajeDeErrorDeCamara(e));
      return;
    }
    if (turno !== miTurno || turnoCamara !== miCamara) return;
    await retenerPantalla(miTurno);
    if (turno !== miTurno || turnoCamara !== miCamara) return;
    void ciclo(miCamara);
  }

  function apagarCamara() {
    camaraActiva = false;
    turnoCamara++;
    tono.detener();
    camara.cerrar(video);
    ponerBotones();
  }

  /** Un paso de la navegación: con una lectura nueva, o sin ella (cada PASO_NAV_MS). */
  function pasoNav(lectura: Lectura | null) {
    if (!activo || !nav || !reparto) return;
    const ahora = performance.now();
    if (lectura) ultimaLectura = lectura;
    const m = nav.decidir(lectura, ahora);
    if (m.frase) reparto.navegacion(m.frase);
    const dicha = reparto.avanzar(ahora);
    if (dicha) mostrar(dicha);
    if (m.alejadaDesde !== null && ahora - m.alejadaDesde >= RECALCULAR_TRAS_MS) void recalcular(ahora);
  }

  async function recalcular(ahora: number) {
    const pedir = deps.recalcular;
    const enLinea = deps.enLinea ?? (() => navigator.onLine);
    if (!pedir || !trayecto || !ultimaLectura || recalculando) return;
    if (ahora - ultimoRecalculo < RECALCULAR_CADA_MS || !enLinea()) return;
    recalculando = true;
    ultimoRecalculo = ahora;
    const miTurno = turno;
    try {
      const nuevo = await pedir(ultimaLectura.punto, trayecto);
      if (nuevo && activo && turno === miTurno) {
        trayecto = nuevo;
        nav = crearNavegacion(nuevo, { nueva: true });
        ponerResumen();
      }
    } finally {
      recalculando = false;
    }
  }

  async function empezar() {
    activo = true;
    const miTurno = ++turno;
    tono.preparar(); // dentro del gesto del usuario
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    ponerBotones();

    if (trayecto) {
      reparto = crearReparto(voz);
      nav = crearNavegacion(trayecto);
      voz.decir(TEXTO_INICIO_TRAYECTO + avisoVoz, false);
      mostrar(TEXTO_INICIO_TRAYECTO);
      mostrarEstado(avisoVoz.trim());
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
      await retenerPantalla(miTurno);
      return;
    }

    const sinTrayecto = deps.trayectoNoEncontrado ? ` ${AVISO_SIN_TRAYECTO}` : "";
    voz.decir(TEXTO_INICIO + sinTrayecto + avisoVoz, false);
    mostrar(TEXTO_INICIO);
    mostrarEstado((sinTrayecto + avisoVoz).trim());
    await encenderCamara(miTurno);
  }

  function pausar() {
    activo = false;
    turno++;
    apagarCamara();
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    reparto = null;
    voz.callar();
    soltarPantalla?.();
    soltarPantalla = null;
    ponerBotones();
  }

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado(conTrayecto ? "Trayecto en pausa." : "Guía en pausa.");
    } else {
      void empezar();
    }
  });

  botonCamara?.addEventListener("click", () => {
    if (!activo) return;
    if (camaraActiva) {
      apagarCamara();
      mostrarEstado("Cámara apagada.");
    } else {
      void encenderCamara(turno);
    }
  });

  ponerResumen();
  ponerBotones();
  return { anunciar, informar: mostrarEstado, pausar, empezar };
}

/** Pide una ruta nueva a Rovalia (Supabase), con 10 s de tiempo máximo. El backend se carga solo si hace falta. */
async function recalcularRuta(desde: Coordenada, t: TrayectoGuardado): Promise<TrayectoGuardado | null> {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 10_000);
  try {
    const { ruta } = await import("../cerca/backend");
    const r = await ruta(desde, t.destino, t.perfil as Perfil, control.signal);
    const lugares = { origen: desde, origenNombre: "Mi ubicación", destino: t.destino, destinoNombre: t.destinoNombre };
    const nuevo = trayectoDesdeRuta(r, lugares, Date.now(), t.id);
    await guardarTrayecto(nuevo).catch(() => {});
    return nuevo;
  } catch {
    return null;
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * Arranque de la página real. `?trayecto=<id>`: la guía sigue ese trayecto guardado por Cerca.
 * El modelo del celular es el detector (el servidor del notebook solo con ?servidor=, para desarrollo).
 */
export function iniciar(raiz: HTMLElement): void {
  void iniciarConTrayecto(raiz);
}

async function iniciarConTrayecto(raiz: HTMLElement) {
  const url = urlServidor(location, localStorage);
  const remoto = url ? new DetectorRemoto(url) : null;
  let pantalla: ReturnType<typeof pantallaGuia> | null = null;
  const avisar = (frase: string) => pantalla?.anunciar(frase);

  // El aviso del modelo limitado (DetectorLocal.aviso) lo dice el detector al usar el modelo del celular.
  const local = async () => {
    const base = import.meta.env.BASE_URL;
    return DetectorLocal.crear(`${base}modelos/guia.onnx`, `${base}modelos/clases.json`);
  };

  const detector = new DetectorHibrido(remoto, local, avisar);
  // El modelo del celular se descarga ya, mientras hay red: debe servir aunque se corte el wifi.
  void detector.precargar();
  // La página, el código y el modelo quedan guardados: la próxima vez abre sin internet.
  // Solo en el build: en desarrollo, un service worker serviría archivos viejos.
  if (import.meta.env.PROD) {
    void prepararSinConexion(`${import.meta.env.BASE_URL}sw.js`, (texto) => pantalla?.informar(texto));
  }

  const id = new URLSearchParams(location.search).get("trayecto");
  const trayecto = id ? await leerTrayecto(id).catch(() => null) : null;

  pantalla = pantallaGuia(raiz, {
    detector,
    voz: crearVoz(),
    tono: crearTono(),
    camara: { abrir: abrirCamara, capturar, mantenerPantalla, cerrar: cerrarCamara },
    trayecto,
    posicion: fuentePosicionNavegador(),
    recalcular: recalcularRuta,
    trayectoNoEncontrado: Boolean(id) && !trayecto,
  });
  if (id && !trayecto) pantalla.informar(AVISO_SIN_TRAYECTO);
}
```

- [ ] **Step 3: Estilos en `web/guia.html`**

Dentro de `<style>`, después de la regla `.aviso { … }`, agregar:

```css
      .resumen {
        font-size: 1.3rem;
        font-weight: 700;
        margin: 0;
      }
      .boton-camara:disabled {
        opacity: 0.5;
      }
```

- [ ] **Step 4: Suite completa, tipos y build**

- Run: la suite completa (ver Contexto). Expected: PASS. Son las 141 de la base más las de las tasks 1 a 6.
- Run: `npx tsc --noEmit -p .`. Expected: sin errores.
- Run: `npm run build`. Expected: compila.
- **Verificar `dist/`:**
  - ningún archivo pasa de 24 MB;
  - `dist/sw.js` incluye `guia.html` y el chunk de `backend` (el `import()` dinámico).

- [ ] **Step 5: Revisión a mano del modo sin trayecto**

Las pruebas a11y no corren aquí. Comparar con las pruebas existentes de `web/test/guia/a11y.test.ts` que el modo cámara sigue igual:
- "Empezar guía" y "Pausar guía";
- un error de cámara pausa la guía y apaga el pitido;
- una sola captura en vuelo;
- pausar calla la voz y cierra la cámara.

Anotar en el reporte qué se revisó.

- [ ] **Step 6: Commit**

```bash
git add web/src/guia/guia.ts web/guia.html web/test/guia/a11y.test.ts
git commit -m "Guía: modo trayecto por GPS, cámara opcional y recálculo con red

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Prueba en el celular

Esta task la hace quien coordina, no un subagente.

- [ ] **Step 1: Pedir al usuario el OK para publicar**
  - **Qué se publica:** el build incluye ahora Cerca (`index.html`), además de la guía. Publicarlo en `rovalia-guia.pages.dev` deja Cerca en `/` y la guía en `/guia`. Cerca lleva la clave publicable de Supabase, que es pública por diseño.
  - **Comando:** `npx wrangler@4 pages deploy dist --project-name rovalia-guia --branch main --commit-dirty=true`.
- [ ] **Step 2: Probar en un trayecto real corto** (unas 2 cuadras con un giro):
  - **Con el celular en el bolsillo:** se oyen el inicio, "En 30 metros…", el giro y la llegada.
  - **Con la cámara encendida:** los obstáculos y el pitido se mezclan sin tapar los giros.
  - **Fuera de la ruta:** al salirse a propósito, se oyen "Te alejaste…" y "Volviste a la ruta.".
- [ ] **Step 3: Anotar los umbrales para ajustar** (30, 12, 15 y 25 m), según lo que se oyó.
