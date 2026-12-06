// web/src/guia/dobleToque.ts
// Cuándo empezar a escuchar: un toque doble con el dedo, o el click que manda el lector de pantalla o el teclado.
// Un toque simple no hace nada: un roce contra la ropa no lo activa. Spec: …-guia-voz-design.md §2.2
export const DOBLE_TOQUE_MS = 350;
export const DOBLE_TOQUE_PX = 40;
/** Un click sin `pointerdown` en este tiempo (o con `detail` 0) no vino de un dedo: lo mandó TalkBack, VoiceOver o el teclado. */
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
    /**
     * Devuelve true si el click no vino de un dedo (y por eso cuenta solo): sin `pointerdown` reciente, o con
     * `detail === 0` (teclado o tecnología de asistencia; VoiceOver en iOS puede sintetizar eventos de puntero).
     */
    click(t: number, detail?: number): boolean {
      return detail === 0 || t - ultimoAbajo > SIN_DEDO_MS;
    },
  };
}
