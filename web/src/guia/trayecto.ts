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
 * por la misma vereda no hace saltar la posición; si ahí nada queda a menos de 25 m y `buscarTodo`, busca en toda
 * la línea (para quien estuvo fuera de la ruta y vuelve en otra parte).
 */
export function proyectar(linea: Linea, punto: Coordenada, desdeM = 0, buscarTodo = true): Proyeccion {
  // Una línea sin puntos (ruta vacía) no tiene dónde proyectar.
  if (!linea.puntos.length) return { distanciaM: 0, alejamientoM: Infinity, puntoMasCercano: punto };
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
  if (buscarTodo && (!r || r.dist > BUSCAR_TODO_SI_M)) {
    const todo = buscar(-Infinity, Infinity);
    if (todo && (!r || todo.dist < r.dist)) r = todo;
  }
  if (!r) return { distanciaM: 0, alejamientoM: distanciaM(linea.origen, punto), puntoMasCercano: linea.origen };
  return { distanciaM: r.d, alejamientoM: r.dist, puntoMasCercano: desplazar(linea.origen, r.q[0], r.q[1]) };
}
