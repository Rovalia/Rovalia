// El plano del salón como grafo, para buscar un desvío en el celular cuando un obstáculo bloquea el camino
// (spec §5 nonies): `ruta_recinto` no permite excluir un tramo. Mismos costos que el backend (`costo_tramo_recinto`
// y `factor_zona`, supabase/migrations/20261206000016_recinto.sql). Puro: el plano entra ya leído.
import type { RutaSalon } from "./recorrido";
import type { Punto } from "./rumbo";

export type NodoPlano = { id: number; x: number; y: number; baliza: string | null };
export type TramoPlano = { source: number; target: number; largo_m: number };
/** `caja`: [x1, y1, x2, y2] (las zonas del salón son rectángulos). */
export type ZonaPlano = { codigo: string; tipo: string; severidad: number; activa: boolean; caja: [number, number, number, number] };
export type Plano = { nodos: NodoPlano[]; tramos: TramoPlano[]; zonas: ZonaPlano[]; margen: number };

/** Un punto de la ruta (redondeado a 2 decimales) es un nodo si está a esto o menos. */
const MISMO_PUNTO_M = 0.05;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Los vértices [x, y] del anillo exterior de un polígono GeoJSON, o null. */
export function cajaDe(geom: unknown): [number, number, number, number] | null {
  const anillo = ((geom as { coordinates?: unknown } | null)?.coordinates as unknown[] | undefined)?.[0];
  if (!Array.isArray(anillo)) return null;
  const v = anillo.filter((p): p is [number, number] => Array.isArray(p) && num(p[0]) && num(p[1]));
  if (!v.length) return null;
  const xs = v.map((p) => p[0]);
  const ys = v.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** El cuerpo de `plano_recinto` como grafo; null si no trae nodos y tramos. Lo que venga mal formado se salta. */
export function leerPlano(cuerpo: unknown): Plano | null {
  const c = cuerpo as { nodos?: unknown; tramos?: unknown; zonas?: unknown; recinto?: { margen_zona_m?: unknown } | null } | null;
  if (!c || !Array.isArray(c.nodos) || !Array.isArray(c.tramos)) return null;
  const nodos = (c.nodos as Partial<NodoPlano>[])
    .filter((n) => n && num(n.id) && num(n.x) && num(n.y))
    .map((n) => ({ id: n.id!, x: n.x!, y: n.y!, baliza: typeof n.baliza === "string" ? n.baliza : null }));
  const tramos = (c.tramos as Partial<TramoPlano>[])
    .filter((t) => t && num(t.source) && num(t.target) && num(t.largo_m))
    .map((t) => ({ source: t.source!, target: t.target!, largo_m: t.largo_m! }));
  const zonas = (Array.isArray(c.zonas) ? (c.zonas as { codigo?: unknown; tipo?: unknown; severidad?: unknown; activa?: unknown; geom?: unknown }[]) : []).flatMap(
    (z) => {
      const caja = cajaDe(z?.geom);
      if (!caja || typeof z.codigo !== "string" || typeof z.tipo !== "string") return [];
      return [{ codigo: z.codigo, tipo: z.tipo, severidad: num(z.severidad) ? z.severidad : 0, activa: z.activa === true, caja }];
    },
  );
  const margen = c.recinto?.margen_zona_m;
  return { nodos, tramos, zonas, margen: num(margen) ? margen : 0 };
}

/** El nodo del plano que está en `p` (un punto de la ruta), o null. */
export function nodoEn(plano: Plano, p: Punto): NodoPlano | null {
  let mejor: NodoPlano | null = null;
  let dMejor = MISMO_PUNTO_M;
  for (const n of plano.nodos) {
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d <= dMejor) {
      mejor = n;
      dMejor = d;
    }
  }
  return mejor;
}

/** Los `n` nodos del plano más cercanos a `p` (por donde volver al camino desde un punto cualquiera). */
export function nodosCercanos(plano: Plano, p: Punto, n = 3): NodoPlano[] {
  const d = (q: NodoPlano) => Math.hypot(q.x - p.x, q.y - p.y);
  return [...plano.nodos].sort((a, b) => d(a) - d(b)).slice(0, n);
}

/** `factor_zona` del backend. */
function factorZona(tipo: string, perfil: string): number {
  if (tipo === "congestion") return { normal: 0.3, neuro: 4, silla: 2, mayor: 1.5, ciego: 2 }[perfil] ?? 0;
  if (tipo === "ruido") return { normal: 0, neuro: 3, silla: 0, mayor: 0.5, ciego: 0.5 }[perfil] ?? 0;
  if (tipo === "accidente") return 10;
  return 0;
}

const distanciaACaja = (p: Punto, [x1, y1, x2, y2]: ZonaPlano["caja"]) =>
  Math.hypot(Math.max(x1 - p.x, 0, p.x - x2), Math.max(y1 - p.y, 0, p.y - y2));

/**
 * Otro camino hasta `destino` desde donde va la persona (`punto`, en medio de un tramo de la ruta), sin pasar por los
 * tramos `bloqueados`. `salidas`: los puntos de la ruta por los que puede salir de ese tramo (el de atrás; también el
 * de adelante si el bloqueo está más allá). `estado`: si cada zona está activa ahora, por código (las que no trae,
 * como estaban al pedir el plano: el sondeo de zonas solo trae las dinámicas).
 * La ruta empieza en `punto` y sigue por nodos del plano; sin avisos. Null si no hay camino.
 */
export function desvio(
  plano: Plano,
  o: { punto: Punto; salidas: Punto[]; destino: Punto; bloqueados: [Punto, Punto][]; perfil: string; estado?: ReadonlyMap<string, boolean> | null },
): RutaSalon | null {
  const fin = nodoEn(plano, o.destino);
  if (!fin) return null;
  const porId = new Map(plano.nodos.map((n) => [n.id, n]));
  const clave = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const cerrados = new Set<string>();
  for (const [a, b] of o.bloqueados) {
    const [na, nb] = [nodoEn(plano, a), nodoEn(plano, b)];
    if (na && nb) cerrados.add(clave(na.id, nb.id));
  }
  const zonas = plano.zonas.filter((z) => o.estado?.get(z.codigo) ?? z.activa);
  /** `costo_tramo_recinto`: null = excluido. */
  const costo = (t: TramoPlano, a: NodoPlano, b: NodoPlano): number | null => {
    const medio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let f = 1;
    for (const z of zonas) {
      if (distanciaACaja(medio, z.caja) > plano.margen) continue;
      if (z.tipo === "accidente" && z.severidad >= 1) return null;
      f *= 1 + z.severidad * factorZona(z.tipo, o.perfil);
    }
    return t.largo_m * f;
  };
  const vecinos = new Map<number, { a: number; costo: number }[]>();
  for (const t of plano.tramos) {
    const [a, b] = [porId.get(t.source), porId.get(t.target)];
    if (!a || !b || cerrados.has(clave(a.id, b.id))) continue;
    const c = costo(t, a, b);
    if (c === null) continue;
    for (const [x, y] of [[a, b], [b, a]]) vecinos.set(x.id, [...(vecinos.get(x.id) ?? []), { a: y.id, costo: c }]);
  }
  // Dijkstra desde las salidas (cada una, a lo que cuesta llegar caminando desde `punto`).
  const dist = new Map<number, number>();
  const previo = new Map<number, number>();
  for (const s of o.salidas) {
    const n = nodoEn(plano, s);
    if (n) dist.set(n.id, Math.min(dist.get(n.id) ?? Infinity, Math.hypot(n.x - o.punto.x, n.y - o.punto.y)));
  }
  const listos = new Set<number>();
  for (;;) {
    let u: number | null = null;
    for (const [id, d] of dist) if (!listos.has(id) && (u === null || d < dist.get(u)!)) u = id;
    if (u === null) return null;
    if (u === fin.id) break;
    listos.add(u);
    for (const v of vecinos.get(u) ?? []) {
      const d = dist.get(u)! + v.costo;
      if (d < (dist.get(v.a) ?? Infinity)) {
        dist.set(v.a, d);
        previo.set(v.a, u);
      }
    }
  }
  const ids = [fin.id];
  while (previo.has(ids[0])) ids.unshift(previo.get(ids[0])!);
  const puntos = [{ x: o.punto.x, y: o.punto.y, baliza: null as string | null }, ...ids.map((id) => {
    const n = porId.get(id)!;
    return { x: n.x, y: n.y, baliza: n.baliza };
  })];
  const largo = puntos.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - puntos[i].x, p.y - puntos[i].y), 0);
  return { largo_m: Math.round(largo * 10) / 10, puntos, avisos: [] };
}
