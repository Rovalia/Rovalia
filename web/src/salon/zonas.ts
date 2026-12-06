// Bloqueos del salón (spec §5 septies, nivel 2): las zonas dinámicas de `recinto_zonas` (accidente, congestiones) se
// prenden y apagan desde el panel durante la demo, y `ruta_recinto` ya las evita. La página las lee cada tanto y, si
// cambian con una ruta en curso, la vuelve a pedir; solo se dice algo si el camino que queda es otro.
import type { RutaSalon } from "./recorrido";
import { CLAVE, ESPERA_MAX_MS, RECINTO, URL_SUPABASE } from "./ruta";

export type Zona = { codigo: string; activa: boolean; mensaje: string | null };
type Fetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Las zonas dinámicas del salón; null si no se pudieron leer (se intenta de nuevo en la próxima vuelta). */
export async function pedirZonas(f: Fetch = fetch): Promise<Zona[] | null> {
  try {
    const r = await f(
      `${URL_SUPABASE}/rest/v1/recinto_zonas?recinto_id=eq.${RECINTO}&dinamica=eq.true&select=codigo,activa,mensaje`,
      { headers: { apikey: CLAVE, Authorization: `Bearer ${CLAVE}` }, signal: AbortSignal.timeout(ESPERA_MAX_MS) },
    );
    if (!r.ok) return null;
    const cuerpo = await r.json();
    if (!Array.isArray(cuerpo)) return null;
    return cuerpo.filter((z): z is Zona => typeof z?.codigo === "string" && typeof z?.activa === "boolean");
  } catch {
    return null;
  }
}

/** Qué zonas están activas, en una cadena comparable ("" si ninguna). */
export const huella = (zonas: readonly Zona[]) =>
  zonas
    .filter((z) => z.activa)
    .map((z) => z.codigo)
    .sort()
    .join(",");

/** Las que están activas ahora y no lo estaban antes. */
export const encendidas = (antes: readonly Zona[], ahora: readonly Zona[]) =>
  ahora.filter((z) => z.activa && !antes.some((a) => a.codigo === z.codigo && a.activa));

/** Las balizas por las que pasa la ruta, en orden, desde `desde` (incluida); null si `desde` no está en la ruta. */
function balizasDesde(ruta: RutaSalon, desde: string): string[] | null {
  const balizas = ruta.puntos.map((p) => p.baliza).filter((b): b is string => b !== null);
  const i = balizas.indexOf(desde);
  return i < 0 ? null : balizas.slice(i);
}

/** La ruta nueva (pedida desde `desde`) sigue el mismo camino que lo que quedaba de la vieja. */
export function mismoCamino(vieja: RutaSalon, desde: string, nueva: RutaSalon): boolean {
  const resto = balizasDesde(vieja, desde);
  const otra = nueva.puntos.map((p) => p.baliza).filter((b): b is string => b !== null);
  return resto !== null && resto.length === otra.length && resto.every((b, i) => b === otra[i]);
}
