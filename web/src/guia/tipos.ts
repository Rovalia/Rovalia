/** Contrato entre las dos mitades: coordenadas normalizadas a 0..1 respecto de la imagen original. */
export type Deteccion = { clase: string; conf: number; caja: [number, number, number, number] };

/** Lugares que la guía reconoce (ya no se eligen: la guía describe todo lo que ve). */
export type Objetivo = "puerta" | "escalera" | "ascensor" | "banca" | "salida";

export const OBJETIVOS: readonly Objetivo[] = ["puerta", "escalera", "ascensor", "banca", "salida"];

export const OBSTACULOS: readonly string[] = [
  "persona",
  "bicicleta",
  "silla",
  "auto",
  "basurero",
  "poste",
  "mesa",
  "mostrador",
  "macetero",
  "columna",
];

/** Superficies: no se anuncian por sí solas; sirven para saber si algo tapa la cámara. */
export const SUPERFICIES: readonly string[] = ["pared"];

/** Un cuadro de cámara: JPEG para el detector remoto e ImageData para el local. */
export type Cuadro = { jpeg: Blob; imagen: ImageData };

export interface Detector {
  detectar(cuadro: Cuadro): Promise<Deteccion[]>;
  /** Aviso que se dice al empezar a usar este detector (p. ej. respaldo con menos clases). */
  readonly aviso?: string;
}

/** Pitido de proximidad: `pan` de −1 (izquierda) a 1 (derecha); `intervaloMs` entre pitidos, 0 = tono continuo. */
export type Tono = { pan: number; intervaloMs: number };

/**
 * `urgente`: la frase es de un obstáculo cerca en el camino y corta la que se esté diciendo.
 * `tono`: el pitido de proximidad de este cuadro (null: silencio).
 */
export type Mensaje = { frase: string | null; urgente: boolean; tono: Tono | null };

/** Confianza mínima para anunciar algo (la misma que `vision/vocabulario.py`). */
export const CONF_MINIMA = 0.35;
/**
 * Umbral propio, más bajo, para clases difíciles: la puerta de madera lejana da ~0,15–0,3.
 * Con confianza bajo `CONF_MINIMA`, la guía confirma la clave en 2 de 3 cuadros antes de anunciarla.
 */
// "pared" 0,4: la puerta pegada a la cámara da 0,45 y las paredes de madera lejanas, 0,25-0,32.
export const CONF_POR_CLASE: Readonly<Record<string, number>> = { puerta: 0.15, pared: 0.4 };

export const confMinima = (clase: string): number => CONF_POR_CLASE[clase] ?? CONF_MINIMA;
