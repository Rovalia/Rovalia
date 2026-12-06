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

/** Dos puntos del plano a menos de esto son el mismo (las rutas salen del mismo grafo). */
const MISMO_PUNTO_M = 0.3;
type Punto = { x: number; y: number };
const mismoPunto = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y) < MISMO_PUNTO_M;

/** Los puntos de la ruta desde el que está a `en` metros del inicio (un punto de la ruta, con código). */
function puntosDesde(ruta: RutaSalon, en: number): Punto[] {
  let acum = 0;
  for (let i = 0; i < ruta.puntos.length; i++) {
    if (Math.abs(acum - en) < 0.01) return ruta.puntos.slice(i);
    const q = ruta.puntos[i + 1];
    const largo = q ? Math.hypot(q.x - ruta.puntos[i].x, q.y - ruta.puntos[i].y) : 0;
    if (largo >= 0.01) acum += largo; // como crearRecorrido: los tramos de menos de 1 cm no cuentan
  }
  return [];
}

/**
 * La ruta nueva (pedida desde el punto a `en` metros del inicio de la vieja) sigue el mismo camino que lo que quedaba de
 * la vieja: mismos puntos, en orden (no solo las balizas: casi todos los puntos de una ruta no tienen código).
 */
export function mismoCamino(vieja: RutaSalon, en: number, nueva: RutaSalon): boolean {
  const resto = puntosDesde(vieja, en);
  return resto.length === nueva.puntos.length && resto.every((p, i) => mismoPunto(p, nueva.puntos[i]));
}

/** Cuántos metros del comienzo de la ruta nueva coinciden con la vieja desde el punto a `en` metros (lo compartido). */
export function tramoComun(vieja: RutaSalon, en: number, nueva: RutaSalon): number {
  const resto = puntosDesde(vieja, en);
  const nuevos = nueva.puntos;
  if (!resto.length || !nuevos.length || !mismoPunto(resto[0], nuevos[0])) return 0;
  let metros = 0;
  let i = 1;
  for (; i < Math.min(resto.length, nuevos.length) && mismoPunto(resto[i], nuevos[i]); i++)
    metros += Math.hypot(resto[i].x - resto[i - 1].x, resto[i].y - resto[i - 1].y);
  // Se separan a mitad de un tramo que sale igual (mismo punto y dirección): lo compartido llega hasta el más corto.
  if (i < resto.length && i < nuevos.length) {
    const a = resto[i - 1];
    const [u, v] = [resto[i], nuevos[i]];
    const [lu, lv] = [Math.hypot(u.x - a.x, u.y - a.y), Math.hypot(v.x - a.x, v.y - a.y)];
    const coseno = ((u.x - a.x) * (v.x - a.x) + (u.y - a.y) * (v.y - a.y)) / (lu * lv || 1);
    if (coseno > 0.996) metros += Math.min(lu, lv); // menos de ~5°
  }
  return metros;
}
