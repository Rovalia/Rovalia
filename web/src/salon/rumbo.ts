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

/** Bajo este largo, la proyección de la cámara al suelo no sirve (el celular está casi plano). */
const PROYECCION_MINIMA = 0.5;

/**
 * Hacia dónde apunta la cámara trasera, proyectado al suelo: grados en sentido horario, en (−180, 180]. Con el
 * celular casi plano, hacia dónde apunta su borde de arriba. Null si falta alpha, beta o gamma.
 * Ángulos del W3C (R = Rz(α)·Rx(β)·Ry(γ); tierra: x al este, y al norte): alpha crece girando a la izquierda.
 * Como el rumbo se usa relativo a la lectura al empezar, no importa que alpha no sea absoluto.
 */
export function rumboDelCelular(o: { alpha?: number | null; beta?: number | null; gamma?: number | null }): number | null {
  const { alpha, beta, gamma } = o;
  if (typeof alpha !== "number" || typeof beta !== "number" || typeof gamma !== "number") return null;
  if (!Number.isFinite(alpha) || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const rad = Math.PI / 180;
  const [sa, ca] = [Math.sin(alpha * rad), Math.cos(alpha * rad)];
  const [sb, cb] = [Math.sin(beta * rad), Math.cos(beta * rad)];
  const [sg, cg] = [Math.sin(gamma * rad), Math.cos(gamma * rad)];
  // Cámara trasera: −z del celular.
  let x = -ca * sg - sa * sb * cg;
  let y = -sa * sg + ca * sb * cg;
  if (Math.hypot(x, y) < PROYECCION_MINIMA) {
    // Casi plano: el borde de arriba (+y del celular).
    x = -sa * cb;
    y = ca * cb;
  }
  return normalizar(Math.atan2(x, y) / rad);
}

/** Rumbo de brújula (grados desde el norte, sentido horario) de un evento de orientación, o null si no trae. */
export function lecturaBrujula(e: { webkitCompassHeading?: number | null; alpha?: number | null; absolute?: boolean }): number | null {
  if (typeof e.webkitCompassHeading === "number" && Number.isFinite(e.webkitCompassHeading)) return e.webkitCompassHeading;
  if (e.absolute && typeof e.alpha === "number" && Number.isFinite(e.alpha)) return (360 - e.alpha) % 360;
  return null;
}
