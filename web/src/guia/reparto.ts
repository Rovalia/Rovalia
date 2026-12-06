// Una sola voz para dos fuentes: la cámara (obstáculos) y la navegación (giros, llegada).
// La navegación no empuja frases: guarda las suyas y suelta una solo cuando el reparto dice que la voz está libre,
// así cada frase se arma con el estado de ese momento y nada se dice tarde.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §7
import type { Voz } from "./audio";

/** Mínimo entre una frase y la siguiente de navegación. */
export const HUECO_MS = 1500;

export type Reparto = {
  /** La voz puede tomar una frase de navegación: no está hablando y pasó el hueco desde la última frase. */
  libre(ahoraMs: number): boolean;
  /** Dice la frase que la navegación soltó (porque la voz estaba libre). Devuelve lo dicho. */
  navegacion(frase: string, ahoraMs: number): string;
  /** Una frase de la cámara. La urgente se dice al tiro; la otra cede si la navegación tiene algo por decir. Devuelve lo dicho. */
  camara(frase: string, urgente: boolean, ahoraMs: number): string | null;
};

/** `navPendiente`: si la navegación tiene una frase esperando a la voz. */
export function crearReparto(voz: Pick<Voz, "decir" | "hablando">, navPendiente: () => boolean = () => false): Reparto {
  let ultimaEn = -Infinity;
  const decir = (frase: string, urgente: boolean, ahoraMs: number) => {
    voz.decir(frase, urgente);
    ultimaEn = ahoraMs;
    return frase;
  };
  return {
    libre: (ahoraMs) => !voz.hablando && ahoraMs - ultimaEn >= HUECO_MS,
    navegacion: (frase, ahoraMs) => decir(frase, false, ahoraMs),
    camara(frase, urgente, ahoraMs) {
      if (urgente) return decir(frase, true, ahoraMs);
      if (navPendiente() || voz.hablando) return null;
      return decir(frase, false, ahoraMs);
    },
  };
}
