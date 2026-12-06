// Qué decir y de qué lado suena. Funciones puras: Rovalia describe, nunca ordena.
import { OBJETIVOS, OBSTACULOS, type Deteccion, type Mensaje, type Objetivo } from "./tipos";

export const CONF_MINIMA = 0.35;
export const NO_REPETIR_MS = 3000;
export const NO_VEO_CADA_MS = 5000;
export const HUECO_MINIMO_MS = 1500;

export type Direccion = "a la izquierda" | "al frente" | "a la derecha";
export type Cercania = "cerca" | "a unos pasos" | "lejos";

const DIRECCIONES: Direccion[] = ["a la izquierda", "al frente", "a la derecha"];
const CERCANIAS: Cercania[] = ["cerca", "a unos pasos", "lejos"];

/**
 * Cercanía por el borde inferior de la caja (dónde toca el suelo el objeto), no por su altura:
 * con la cámara al pecho y mirando de frente, ese borde baja en la imagen al acercarse, sea cual
 * sea el tamaño del objeto. Puntos de partida; se calibran en la UDD (spec §13.4).
 */
export const BORDE_CERCA = 0.85;
export const BORDE_A_UNOS_PASOS = 0.65;

const centroX = (caja: Deteccion["caja"]) => (caja[0] + caja[2]) / 2;
const bordeInferior = (caja: Deteccion["caja"]) => caja[3];

export function direccion(caja: Deteccion["caja"]): Direccion {
  const cx = centroX(caja);
  if (cx < 1 / 3) return "a la izquierda";
  if (cx > 2 / 3) return "a la derecha";
  return "al frente";
}

export function cercania(caja: Deteccion["caja"]): Cercania {
  const abajo = bordeInferior(caja);
  if (abajo > BORDE_CERCA) return "cerca";
  if (abajo >= BORDE_A_UNOS_PASOS) return "a unos pasos";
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
  const dir = conHisteresis<Direccion>();
  const cerc = conHisteresis<Cercania>();

  return {
    decidir(dets, ahoraMs) {
      const confiables = dets.filter((d) => d.conf >= CONF_MINIMA);

      const delObjetivo = confiables.filter((d) => d.clase === objetivo);
      const objetivoVisto = delObjetivo.length > 0 ? mejor(delObjetivo) : null;

      const peligros = confiables.filter(
        (d) => esObstaculo(d.clase, objetivo) && cercania(d.caja) === "cerca" && direccion(d.caja) === "al frente",
      );
      const urgente = peligros.length > 0;

      let dirObjetivo: Direccion | null = null;
      let cercObjetivo: Cercania | null = null;
      if (objetivoVisto) {
        dirObjetivo = dir.ver(direccion(objetivoVisto.caja));
        cercObjetivo = cerc.ver(cercania(objetivoVisto.caja));
      } else {
        dir.olvidar();
        cerc.olvidar();
      }

      let frase: string | null = null;
      let esNoVeo = false;
      if (urgente) {
        frase = fraseObjeto(mejor(peligros).clase, "al frente", "cerca");
      } else if (dirObjetivo && cercObjetivo) {
        frase = fraseObjeto(objetivo, dirObjetivo, cercObjetivo);
      } else if (!objetivoVisto && ahoraMs - ultimoNoVeo >= NO_VEO_CADA_MS) {
        frase = fraseNoVeo(objetivo);
        esNoVeo = true;
      }

      if (frase !== null && frase === ultimaFrase && ahoraMs - ultimaVez < NO_REPETIR_MS) {
        frase = null;
      }
      // Hueco mínimo entre dos frases cualesquiera; las de obstáculo no esperan.
      if (frase !== null && !urgente && ahoraMs - ultimaVez < HUECO_MINIMO_MS) {
        frase = null;
      }
      if (frase !== null) {
        ultimaFrase = frase;
        ultimaVez = ahoraMs;
        if (esNoVeo) ultimoNoVeo = ahoraMs;
      }

      let tono: Mensaje["tono"] = null;
      if (objetivoVisto && cercObjetivo) {
        const pan = Math.max(-1, Math.min(1, (centroX(objetivoVisto.caja) - 0.5) * 2));
        tono = { pan, intervaloMs: INTERVALO[cercObjetivo] };
      }
      return { frase, tono, urgente };
    },
  };
}

/**
 * Categoría estable: la primera vez se acepta tal cual; después solo cambia
 * cuando 2 cuadros seguidos coinciden en la nueva categoría.
 */
function conHisteresis<T>() {
  let estable: T | null = null;
  let candidata: T | null = null;
  return {
    ver(valor: T): T {
      if (estable === null || valor === estable) {
        estable = valor;
        candidata = null;
      } else if (candidata === valor) {
        estable = valor;
        candidata = null;
      } else {
        candidata = valor;
      }
      return estable;
    },
    olvidar() {
      estable = null;
      candidata = null;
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
