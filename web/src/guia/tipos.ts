/** Contrato entre las dos mitades: coordenadas normalizadas a 0..1 respecto de la imagen original. */
export type Deteccion = { clase: string; conf: number; caja: [number, number, number, number] };

export type Objetivo = "puerta" | "escalera" | "ascensor" | "banca" | "salida";

export const OBJETIVOS: readonly Objetivo[] = ["puerta", "escalera", "ascensor", "banca", "salida"];

export const OBSTACULOS: readonly string[] = ["persona", "bicicleta", "silla", "auto", "basurero", "poste"];

/** Un cuadro de cámara: JPEG para el detector remoto e ImageData para el local. */
export type Cuadro = { jpeg: Blob; imagen: ImageData };

export interface Detector {
  detectar(cuadro: Cuadro): Promise<Deteccion[]>;
  /** Aviso que se dice al empezar a usar este detector (p. ej. respaldo con menos clases). */
  readonly aviso?: string;
}

export type Tono = { pan: number; intervaloMs: number };

/** `urgente`: la frase es de un obstáculo y corta la que se esté diciendo. */
export type Mensaje = { frase: string | null; tono: Tono | null; urgente?: boolean };
