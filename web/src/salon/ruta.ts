// Pide la ruta del salón a `ruta_recinto` (Supabase, PR #14). Misma URL y clave publicable que cerca/backend.ts,
// sin importarlo: la demo no toca la app.
import type { RutaSalon } from "./recorrido";

export const RECINTO = "auditorio-demo";
export const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL ?? "https://kfysmokfvcqryupexher.supabase.co";
export const CLAVE = import.meta.env.VITE_SUPABASE_KEY ?? "sb_publishable_o6QiWer6IxVhgxqA6NgLEQ_TzC8iZ3E";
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
  let cuerpo: { error?: string; puntos?: unknown; avisos?: unknown } | null;
  try {
    cuerpo = (await respuesta.json()) as typeof cuerpo;
  } catch {
    return { error: "otro" };
  }
  if (!cuerpo || typeof cuerpo !== "object") return { error: "otro" };
  if (cuerpo.error === "sin_ruta" || cuerpo.error === "punto_desconocido") return { error: cuerpo.error };
  if (cuerpo.error || !Array.isArray(cuerpo.puntos)) return { error: "otro" };
  // Postgres puede devolver avisos nulo.
  return { ruta: { ...(cuerpo as RutaSalon), avisos: Array.isArray(cuerpo.avisos) ? cuerpo.avisos : [] } };
}

/**
 * El centro de cada puesto del salón (de `plano_recinto`), para decir al llegar de qué lado queda. Sin red o con un
 * cuerpo raro, ninguno: la llegada no dice el lado, nada más.
 */
export async function pedirPuestos(f: Fetch = fetch): Promise<Map<string, { x: number; y: number }>> {
  const puestos = new Map<string, { x: number; y: number }>();
  try {
    const respuesta = await f(`${URL_SUPABASE}/rest/v1/rpc/plano_recinto`, {
      method: "POST",
      headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recinto: RECINTO }),
      signal: AbortSignal.timeout(ESPERA_MAX_MS),
    });
    if (!respuesta.ok) return puestos;
    const cuerpo = (await respuesta.json()) as { puestos?: unknown } | null;
    if (!cuerpo || !Array.isArray(cuerpo.puestos)) return puestos;
    for (const p of cuerpo.puestos as { codigo?: unknown; geom?: { coordinates?: unknown } | null }[]) {
      const anillo = (p?.geom?.coordinates as unknown[] | undefined)?.[0];
      if (typeof p?.codigo !== "string" || !Array.isArray(anillo)) continue;
      const vertices = (anillo as unknown[]).filter(
        (v): v is [number, number] => Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number",
      );
      if (!vertices.length) continue;
      const xs = vertices.map((v) => v[0]);
      const ys = vertices.map((v) => v[1]);
      puestos.set(p.codigo, { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 });
    }
  } catch {
    // sin plano: la llegada sin lado
  }
  return puestos;
}
