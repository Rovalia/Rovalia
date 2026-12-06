// Cuándo pedir una ruta nueva: alejada de la ruta un rato, con red, de a un pedido y sin insistir.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §6

/** Alejada de la ruta por este tiempo y con red: se pide una ruta nueva. */
export const RECALCULAR_TRAS_MS = 10_000;
/** Mínimo entre dos intentos. */
export const RECALCULAR_CADA_MS = 30_000;

export function debeRecalcular(e: {
  alejadaDesde: number | null;
  ahora: number;
  ultimoIntento: number;
  enCurso: boolean;
  enLinea: boolean;
}): boolean {
  if (e.alejadaDesde === null || e.enCurso || !e.enLinea) return false;
  return e.ahora - e.alejadaDesde >= RECALCULAR_TRAS_MS && e.ahora - e.ultimoIntento >= RECALCULAR_CADA_MS;
}
