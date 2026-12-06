// Una sola voz para tres fuentes: la cámara (obstáculos), la navegación (giros, llegada) y los avisos del sistema.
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
  /** Una frase de la cámara. La urgente se dice al tiro; la otra cede si hay navegación o un aviso esperando. Devuelve lo dicho. */
  camara(frase: string, urgente: boolean, ahoraMs: number): string | null;
  /** Un aviso del sistema (cámara que falla, modo sin conexión): no corta nada y no se pierde; espera su turno. */
  sistema(frase: string): void;
  /** Dice el aviso del sistema que espera, si la voz está libre y la navegación no tiene nada. Devuelve lo dicho. */
  avanzar(ahoraMs: number): string | null;
  /** Hay un aviso del sistema esperando. */
  pendiente(): boolean;
  /** Mientras la guía escucha un pedido: la voz no está libre y la cámara no urgente se descarta. */
  escuchando(si: boolean): void;
};

/** `navPendiente`: si la navegación tiene una frase esperando a la voz (va antes que los avisos del sistema). */
export function crearReparto(voz: Pick<Voz, "decir" | "hablando">, navPendiente: () => boolean = () => false): Reparto {
  const avisos: string[] = [];
  let ultimaEn = -Infinity;
  let oyendo = false;
  const decir = (frase: string, urgente: boolean, ahoraMs: number) => {
    voz.decir(frase, urgente);
    ultimaEn = ahoraMs;
    return frase;
  };
  const libre = (ahoraMs: number) => !oyendo && !voz.hablando && ahoraMs - ultimaEn >= HUECO_MS;
  return {
    libre,
    navegacion: (frase, ahoraMs) => decir(frase, false, ahoraMs),
    camara(frase, urgente, ahoraMs) {
      if (urgente) return decir(frase, true, ahoraMs);
      if (oyendo || navPendiente() || avisos.length || voz.hablando) return null;
      return decir(frase, false, ahoraMs);
    },
    sistema(frase) {
      if (!avisos.includes(frase)) avisos.push(frase);
    },
    avanzar(ahoraMs) {
      if (!avisos.length || !libre(ahoraMs) || navPendiente()) return null;
      return decir(avisos.shift()!, false, ahoraMs);
    },
    pendiente: () => avisos.length > 0,
    escuchando(si) {
      oyendo = si;
    },
  };
}
