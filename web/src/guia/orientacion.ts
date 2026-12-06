// Qué decir y de qué lado suena. Funciones puras: Rovalia describe, nunca ordena.
import {
  CONF_MINIMA,
  OBJETIVOS,
  OBSTACULOS,
  confMinima,
  type Deteccion,
  type Mensaje,
  type Objetivo,
} from "./tipos";

export { CONF_MINIMA };
/** Una detección del objetivo bajo `CONF_MINIMA` cuenta si aparece en `CONFIRMAR_EN` de los últimos `VENTANA` cuadros. */
export const VENTANA = 3;
export const CONFIRMAR_EN = 2;
export const NO_REPETIR_MS = 3000;
export const NO_VEO_CADA_MS = 5000;
export const HUECO_MINIMO_MS = 1500;
/** Frase al cruzar la puerta. */
export const FRASE_PASASTE = "Pasaste la puerta.";
/** Cuadros seguidos sin ver la puerta para considerar que se dejó de verla. */
export const CUADROS_SIN_PUERTA = 4;
/** Máximo entre la última vez cerca y al frente y el primer cuadro sin verla. */
export const PASO_PLAZO_MS = 2000;
/** Cuánto puede quedar pendiente la frase si el hueco mínimo u otra frase la bloquea. */
export const PASO_PENDIENTE_MS = 3000;
/** Tras decir "Pasaste", no se dice "No veo la puerta." durante este tiempo. */
export const SILENCIO_NO_VEO_TRAS_PASO_MS = 5000;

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
  const dir = conHisteresis<Direccion>();
  const cerc = conHisteresis<Cercania>();
  /** Si se vio el objetivo (con su umbral de clase) en cada uno de los últimos cuadros. */
  const vistos: boolean[] = [];
  // Paso por la puerta (solo cuando el objetivo es "puerta").
  let puertaCercaEn = -Infinity; // última vez confirmada cerca y al frente
  let armado = false; // estuvo cerca y al frente y todavía no se dijo "Pasaste"
  let sinPuerta = 0; // cuadros seguidos sin verla
  let desaparecioEn = -Infinity; // primer cuadro de la racha sin verla
  let pasoPendienteDesde: number | null = null;
  let pasoDichoEn = -Infinity;

  return {
    decidir(dets, ahoraMs) {
      const confiables = dets.filter((d) => d.conf >= confMinima(d.clase));

      const delObjetivo = confiables.filter((d) => d.clase === objetivo);
      const candidato = delObjetivo.length > 0 ? mejor(delObjetivo) : null;
      vistos.push(candidato !== null);
      if (vistos.length > VENTANA) vistos.shift();
      // Con confianza baja (umbral propio de la clase) se exige verlo en varios cuadros: menos falsas alarmas.
      const confirmado =
        candidato !== null && (candidato.conf >= CONF_MINIMA || vistos.filter(Boolean).length >= CONFIRMAR_EN);
      const objetivoVisto = confirmado ? candidato : null;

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

      if (objetivo === "puerta") {
        if (objetivoVisto) {
          sinPuerta = 0;
          pasoPendienteDesde = null; // la volvió a ver: no la pasó
          if (cercania(objetivoVisto.caja) === "cerca" && direccion(objetivoVisto.caja) === "al frente") {
            puertaCercaEn = ahoraMs;
            armado = true;
          }
        } else {
          if (sinPuerta === 0) desaparecioEn = ahoraMs;
          sinPuerta++;
          if (armado && sinPuerta >= CUADROS_SIN_PUERTA && desaparecioEn - puertaCercaEn <= PASO_PLAZO_MS) {
            armado = false;
            pasoPendienteDesde = ahoraMs;
          }
        }
        if (pasoPendienteDesde !== null && ahoraMs - pasoPendienteDesde > PASO_PENDIENTE_MS) {
          pasoPendienteDesde = null;
        }
      }

      // Estuvo cerca y al frente hace poco y ya no se ve: puede estar cruzándola; no decir "No veo".
      const posiblePaso =
        objetivo === "puerta" && armado && !objetivoVisto && desaparecioEn - puertaCercaEn <= PASO_PLAZO_MS;

      let frase: string | null = null;
      let esNoVeo = false;
      if (urgente) {
        frase = fraseObjeto(mejor(peligros).clase, "al frente", "cerca");
      } else if (dirObjetivo && cercObjetivo) {
        frase = fraseObjeto(objetivo, dirObjetivo, cercObjetivo);
      } else if (pasoPendienteDesde !== null) {
        frase = FRASE_PASASTE;
      } else if (
        !objetivoVisto &&
        !posiblePaso &&
        ahoraMs - ultimoNoVeo >= NO_VEO_CADA_MS &&
        ahoraMs - pasoDichoEn >= SILENCIO_NO_VEO_TRAS_PASO_MS
      ) {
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
        if (frase === FRASE_PASASTE) {
          pasoPendienteDesde = null;
          pasoDichoEn = ahoraMs;
        }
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
  frases.push(FRASE_PASASTE);
  return frases;
}
