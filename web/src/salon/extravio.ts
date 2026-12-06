// Cuánto se salió la persona del camino. La ruta solo cuenta los pasos que avanzan por ella: los demás (a más de 60°
// del tramo: se fue para otro lado) y la parte de costado de los que van torcidos se suman aquí, como un vector en el
// plano. Si vuelve, el vector se achica solo. Pasado `FUERA_M`, la guía ya no sabe dónde está respecto del camino: se
// calcula otra ruta desde donde quedó (spec §5 decies). Sin DOM.
import { normalizar, type Punto } from "./rumbo";

/** A esta distancia del camino se da por perdida la ruta y se calcula otra desde donde está. */
export const FUERA_M = 2.5;
/** A esta distancia del camino se avisa que se está desviando (una vez, hasta que vuelva). */
export const ALERTA_M = 1;
/** A esto o menos del camino, volvió. */
export const VUELTA_M = 0.4;
/** Un paso que avanza, pero a más de esto del rumbo del tramo, también se corre de costado. */
export const TORCIDO = 20;

const rad = Math.PI / 180;

export function crearExtravio() {
  let x = 0;
  let y = 0;
  let avisado = false;
  return {
    /**
     * Qué decir ahora: "desviado" al pasar `ALERTA_M` (una vez), "volvio" al quedar de nuevo en el camino tras ese
     * aviso. Llamarlo solo cuando se puede hablar: lo que devuelve se da por dicho.
     */
    alerta(): "desviado" | "volvio" | null {
      const m = Math.hypot(x, y);
      if (!avisado && m >= ALERTA_M) {
        avisado = true;
        return "desviado";
      }
      if (avisado && m <= VUELTA_M) {
        avisado = false;
        return "volvio";
      }
      return null;
    },
    /** Ya se avisó que se desvió y todavía no vuelve. */
    get avisado() {
      return avisado;
    },
    /** Rumbo en el plano (grados) hacia el camino desde donde está. */
    get haciaElCamino() {
      return normalizar((Math.atan2(-y, -x) * 180) / Math.PI);
    },
    /** Un paso de `largo` m con `rumbo` (grados en el plano) que no avanzó por la ruta. */
    fuera(rumbo: number, largo: number) {
      x += largo * Math.cos(rumbo * rad);
      y += largo * Math.sin(rumbo * rad);
    },
    /** Un paso que avanzó por un tramo de rumbo `tramo`, caminado con `rumbo`: si iba torcido, lo que se corrió de costado. */
    avanzo(rumbo: number, tramo: number, largo: number) {
      const dif = normalizar(rumbo - tramo);
      if (Math.abs(dif) <= TORCIDO) return;
      const costado = largo * Math.sin(dif * rad);
      x += costado * Math.cos((tramo + 90) * rad);
      y += costado * Math.sin((tramo + 90) * rad);
    },
    /** Metros fuera del camino. */
    get metros() {
      return Math.hypot(x, y);
    },
    get perdido() {
      return Math.hypot(x, y) >= FUERA_M;
    },
    /** Dónde está de verdad, si la ruta la cree en `p`. */
    desde: (p: Punto): Punto => ({ x: p.x + x, y: p.y + y }),
    borrar() {
      avisado = false;
      x = y = 0;
    },
  };
}
