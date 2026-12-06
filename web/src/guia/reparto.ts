// Una sola voz para dos fuentes: la cámara (obstáculos) y la navegación (giros, llegada).
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §7
import type { Voz } from "./audio";

/** Mínimo entre una frase y la siguiente de navegación. */
export const HUECO_MS = 1500;
/** Frases de navegación que pueden esperar; si llegan más, se descarta la más vieja (ya describe algo pasado). */
const MAX_ESPERANDO = 3;

export type Reparto = {
  /** Una frase de navegación: espera a que la voz esté libre y al hueco. No se pierde. */
  navegacion(frase: string): void;
  /** Una frase de la cámara. La urgente se dice al tiro; la otra cede si hay navegación esperando. Devuelve lo dicho. */
  camara(frase: string, urgente: boolean, ahoraMs: number): string | null;
  /** Dice la frase de navegación que espera, si ya se puede. Devuelve lo dicho. */
  avanzar(ahoraMs: number): string | null;
};

export function crearReparto(voz: Pick<Voz, "decir" | "hablando">): Reparto {
  const esperando: string[] = [];
  let ultimaEn = -Infinity;
  const decir = (frase: string, urgente: boolean, ahoraMs: number) => {
    voz.decir(frase, urgente);
    ultimaEn = ahoraMs;
    return frase;
  };
  return {
    navegacion(frase) {
      esperando.push(frase);
      if (esperando.length > MAX_ESPERANDO) esperando.shift();
    },
    camara(frase, urgente, ahoraMs) {
      if (urgente) return decir(frase, true, ahoraMs);
      if (esperando.length || voz.hablando) return null;
      return decir(frase, false, ahoraMs);
    },
    avanzar(ahoraMs) {
      if (!esperando.length || voz.hablando || ahoraMs - ultimaEn < HUECO_MS) return null;
      return decir(esperando.shift()!, false, ahoraMs);
    },
  };
}
