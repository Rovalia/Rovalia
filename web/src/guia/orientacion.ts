// Qué decir y de qué lado suena. Funciones puras: Rovalia describe, nunca ordena.
import { OBJETIVOS, OBSTACULOS, type Deteccion, type Mensaje, type Objetivo } from "./tipos";

export const CONF_MINIMA = 0.35;
export const NO_REPETIR_MS = 3000;
export const NO_VEO_CADA_MS = 5000;

export type Direccion = "a la izquierda" | "al frente" | "a la derecha";
export type Cercania = "cerca" | "a unos pasos" | "lejos";

const DIRECCIONES: Direccion[] = ["a la izquierda", "al frente", "a la derecha"];
const CERCANIAS: Cercania[] = ["cerca", "a unos pasos", "lejos"];

const centroX = (caja: Deteccion["caja"]) => (caja[0] + caja[2]) / 2;
const alto = (caja: Deteccion["caja"]) => caja[3] - caja[1];

export function direccion(caja: Deteccion["caja"]): Direccion {
  const cx = centroX(caja);
  if (cx < 1 / 3) return "a la izquierda";
  if (cx > 2 / 3) return "a la derecha";
  return "al frente";
}

export function cercania(caja: Deteccion["caja"]): Cercania {
  const h = alto(caja);
  if (h > 0.5) return "cerca";
  if (h >= 0.2) return "a unos pasos";
  return "lejos";
}

const ARTICULO: Record<Objetivo, string> = {
  puerta: "la",
  escalera: "la",
  ascensor: "el",
  banca: "la",
  salida: "la",
};

const INTERVALO: Record<Cercania, number> = { cerca: 300, "a unos pasos": 600, lejos: 1000 };

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fraseObjeto = (clase: string, d: Direccion, c: Cercania) => `${mayuscula(clase)} ${d}, ${c}.`;
export const fraseNoVeo = (objetivo: Objetivo) => `No veo ${ARTICULO[objetivo]} ${objetivo}.`;

/** Clases que cuentan como obstáculo cuando se busca `objetivo`. */
function esObstaculo(clase: string, objetivo: Objetivo): boolean {
  if (clase === objetivo) return false;
  return OBSTACULOS.includes(clase) || clase === "banca" || clase === "escalera";
}

const mejor = (dets: Deteccion[]) => dets.reduce((a, b) => (b.conf > a.conf ? b : a));

export function crearGuia(objetivo: Objetivo): { decidir(dets: Deteccion[], ahoraMs: number): Mensaje } {
  let ultimaFrase: string | null = null;
  let ultimaVez = -Infinity;
  let ultimoNoVeo = -Infinity;

  return {
    decidir(dets, ahoraMs) {
      const confiables = dets.filter((d) => d.conf >= CONF_MINIMA);

      const delObjetivo = confiables.filter((d) => d.clase === objetivo);
      const objetivoVisto = delObjetivo.length > 0 ? mejor(delObjetivo) : null;

      const peligros = confiables.filter(
        (d) => esObstaculo(d.clase, objetivo) && cercania(d.caja) === "cerca" && direccion(d.caja) === "al frente",
      );

      let frase: string | null = null;
      if (peligros.length > 0) {
        frase = fraseObjeto(mejor(peligros).clase, "al frente", "cerca");
      } else if (objetivoVisto) {
        frase = fraseObjeto(objetivo, direccion(objetivoVisto.caja), cercania(objetivoVisto.caja));
      } else if (ahoraMs - ultimoNoVeo >= NO_VEO_CADA_MS) {
        frase = fraseNoVeo(objetivo);
        ultimoNoVeo = ahoraMs;
      }

      if (frase !== null && frase === ultimaFrase && ahoraMs - ultimaVez < NO_REPETIR_MS) {
        frase = null;
      }
      if (frase !== null) {
        ultimaFrase = frase;
        ultimaVez = ahoraMs;
      }

      let tono: Mensaje["tono"] = null;
      if (objetivoVisto) {
        const pan = Math.max(-1, Math.min(1, (centroX(objetivoVisto.caja) - 0.5) * 2));
        tono = { pan, intervaloMs: INTERVALO[cercania(objetivoVisto.caja)] };
      }
      return { frase, tono, urgente: peligros.length > 0 };
    },
  };
}

/** Todas las frases que la guía puede decir (para verificar que ninguna da órdenes). */
export function todasLasFrasesPosibles(): string[] {
  const clases = [...OBJETIVOS, ...OBSTACULOS];
  const frases: string[] = [];
  for (const c of clases) for (const d of DIRECCIONES) for (const k of CERCANIAS) frases.push(fraseObjeto(c, d, k));
  for (const o of OBJETIVOS) frases.push(fraseNoVeo(o));
  return frases;
}
