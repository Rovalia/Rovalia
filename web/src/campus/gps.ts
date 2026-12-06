// La ruta exterior (RPC `ruta` de Supabase, sobre la red de veredas) llevada al plano local que usa el recorrido del
// salón: metros, con +x hacia donde parte la ruta (así «sin brújula» se supone que la persona mira hacia allá) y +y a
// su derecha. El rumbo absoluto (desde el norte, horario) de +x queda en el marco, para comparar con el GPS.
import type { RutaSalon } from "../salon/recorrido";
import { CLAVE, ESPERA_MAX_MS, URL_SUPABASE } from "../salon/ruta";

export type Geo = { lat: number; lon: number };
export type Marco = { lat0: number; lon0: number; k: number; theta: number };
export type ErrorGps = "sin_ruta" | "fuera_de_area" | "muy_lejos" | "red" | "otro";

const M_POR_GRADO = 111_195;
/** Puntos de la ruta más cerca que esto de la recta entre sus vecinos se quitan: las curvas chicas no son giros. */
const SIMPLIFICAR_M = 2.5;

export const FRASES_ERROR_GPS: Record<ErrorGps, string> = {
  sin_ruta: "No encontré un camino hasta ahí.",
  fuera_de_area: "Estás lejos de los caminos que conozco. Acércate a una vereda e intenta de nuevo.",
  muy_lejos: "Ese lugar queda demasiado lejos para ir a pie.",
  red: "No pude pedir la ruta. Intenta de nuevo.",
  otro: "No pude pedir la ruta. Intenta de nuevo.",
};

/** Norte y este en metros desde el origen del marco. */
const neDe = (m: Pick<Marco, "lat0" | "lon0" | "k">, g: Geo) => ({
  n: (g.lat - m.lat0) * M_POR_GRADO,
  e: (g.lon - m.lon0) * M_POR_GRADO * m.k,
});

export function aLocal(m: Marco, g: Geo): { x: number; y: number } {
  const { n, e } = neDe(m, g);
  const t = (m.theta * Math.PI) / 180;
  return { x: n * Math.cos(t) + e * Math.sin(t), y: -n * Math.sin(t) + e * Math.cos(t) };
}

const d2 = (a: [number, number], b: [number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** Encadena los tramos de la ruta (cada uno puede venir al revés) en una sola línea [lon, lat]. */
export function encadenar(tramos: [number, number][][]): [number, number][] {
  const out: [number, number][] = [];
  tramos.forEach((t, i) => {
    let c = t;
    if (i === 0 && tramos.length > 1) {
      const s = tramos[1];
      const fin = Math.min(d2(c[c.length - 1], s[0]), d2(c[c.length - 1], s[s.length - 1]));
      const ini = Math.min(d2(c[0], s[0]), d2(c[0], s[s.length - 1]));
      if (ini < fin) c = [...c].reverse();
    } else if (i > 0) {
      const prev = out[out.length - 1];
      if (d2(prev, c[c.length - 1]) < d2(prev, c[0])) c = [...c].reverse();
    }
    for (const p of c) if (!out.length || d2(out[out.length - 1], p) > 1e-14) out.push(p);
  });
  return out;
}

type P = { x: number; y: number };
function distSeg(p: P, a: P, b: P): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function simplificar(ps: P[], tol: number): P[] {
  if (ps.length < 3) return ps;
  let max = 0;
  let idx = 0;
  for (let i = 1; i < ps.length - 1; i++) {
    const d = distSeg(ps[i], ps[0], ps[ps.length - 1]);
    if (d > max) [max, idx] = [d, i];
  }
  if (max <= tol) return [ps[0], ps[ps.length - 1]];
  return [...simplificar(ps.slice(0, idx + 1), tol).slice(0, -1), ...simplificar(ps.slice(idx), tol)];
}

/** Dónde cae `p` sobre la ruta: metros desde el inicio (s) y a cuántos metros de ella está (dist). */
export function proyectar(puntos: readonly P[], p: P): { s: number; dist: number } {
  let acum = 0;
  let mejor = { s: 0, dist: Infinity };
  for (let i = 0; i + 1 < puntos.length; i++) {
    const a = puntos[i];
    const b = puntos[i + 1];
    const largo = Math.hypot(b.x - a.x, b.y - a.y);
    const t = largo ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (largo * largo))) : 0;
    const d = Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
    if (d < mejor.dist) mejor = { s: acum + t * largo, dist: d };
    acum += largo;
  }
  return mejor;
}

export type RutaGps = { ruta: RutaSalon; marco: Marco };

export async function pedirRutaGps(origen: Geo, destino: Geo, perfil: string): Promise<RutaGps | { error: ErrorGps }> {
  const p = ["silla", "neuro", "mayor", "normal"].includes(perfil) ? perfil : "normal";
  let cuerpo: { error?: string; geojson?: { features?: { geometry?: { coordinates?: [number, number][] } }[] } } | null;
  try {
    const r = await fetch(`${URL_SUPABASE}/rest/v1/rpc/ruta`, {
      method: "POST",
      headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ o_lat: origen.lat, o_lon: origen.lon, d_lat: destino.lat, d_lon: destino.lon, perfil: p }),
      signal: AbortSignal.timeout(ESPERA_MAX_MS),
    });
    if (!r.ok) return { error: "otro" };
    cuerpo = (await r.json()) as typeof cuerpo;
  } catch {
    return { error: "red" };
  }
  if (!cuerpo || typeof cuerpo !== "object") return { error: "otro" };
  if (cuerpo.error === "sin_ruta" || cuerpo.error === "fuera_de_area" || cuerpo.error === "muy_lejos") return { error: cuerpo.error };
  if (cuerpo.error) return { error: "otro" };
  const tramos = (cuerpo.geojson?.features ?? []).map((f) => f.geometry?.coordinates ?? []).filter((c) => c.length >= 2);
  const linea: Geo[] = encadenar(tramos).map(([lon, lat]) => ({ lat, lon }));
  // De donde está la persona, por la red, hasta el lugar mismo.
  const geos: Geo[] = [origen, ...linea, destino];
  const base = { lat0: origen.lat, lon0: origen.lon, k: Math.cos((origen.lat * Math.PI) / 180) };
  let ne = geos.map((g) => ({ x: neDe(base, g).n, y: neDe(base, g).e }));
  ne = simplificar(ne, SIMPLIFICAR_M).filter((q, i, a) => i === 0 || Math.hypot(q.x - a[i - 1].x, q.y - a[i - 1].y) >= 0.5);
  if (ne.length < 2) ne = [ne[0] ?? { x: 0, y: 0 }, ne[0] ?? { x: 0, y: 0 }];
  // +x hacia donde parte la ruta: el primer tramo de al menos 3 m.
  const primero = ne.find((q) => Math.hypot(q.x, q.y) >= 3) ?? ne[ne.length - 1];
  const theta = (Math.atan2(primero.y, primero.x) * 180) / Math.PI;
  const marco: Marco = { ...base, theta };
  const t = (theta * Math.PI) / 180;
  const puntos = ne.map((q) => ({ x: q.x * Math.cos(t) + q.y * Math.sin(t), y: -q.x * Math.sin(t) + q.y * Math.cos(t), baliza: null }));
  let largo = 0;
  for (let i = 1; i < puntos.length; i++) largo += Math.hypot(puntos[i].x - puntos[i - 1].x, puntos[i].y - puntos[i - 1].y);
  return { ruta: { largo_m: Math.round(largo * 10) / 10, puntos, avisos: [] }, marco };
}

const CARDINALES = ["norte", "nororiente", "oriente", "suroriente", "sur", "surponiente", "poniente", "norponiente"];
/** «hacia el norte», etc., para un rumbo absoluto en grados. */
export const cardinal = (rumbo: number) => CARDINALES[Math.round((((rumbo % 360) + 360) % 360) / 45) % 8];
