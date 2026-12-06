// Detector de respaldo en el celular: el mismo vocabulario exportado a ONNX (onnxruntime-web).
import { OBJETIVOS, confMinima, type Cuadro, type Deteccion, type Detector } from "./tipos";

export const LADO = 320;
const GRIS = 114;

export type Letterbox = { escala: number; padX: number; padY: number; ancho: number; alto: number };

/** Escala y relleno para llevar una imagen `ancho`×`alto` a un cuadrado de `lado` sin deformarla. */
export function calcularLetterbox(ancho: number, alto: number, lado = LADO): Letterbox {
  const escala = Math.min(lado / ancho, lado / alto);
  const padX = (lado - Math.round(ancho * escala)) / 2;
  const padY = (lado - Math.round(alto * escala)) / 2;
  return { escala, padX, padY, ancho, alto };
}

const recortar = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Lee la salida de extremo a extremo (1, N, columnas): x1, y1, x2, y2 en píxeles de la entrada, score,
 * clase y, en YOLOE-seg, 32 coeficientes de máscara que se ignoran (columnas = 38).
 * Deshace el letterbox y normaliza a 0..1 respecto de la imagen original.
 * `clases[i]` vacío o nulo: índice que la guía no usa (respaldo COCO).
 * `conf`: un umbral para todas las clases, o por defecto el de cada clase (`confMinima`).
 */
export function parsearSalida(
  datos: Float32Array,
  lb: Letterbox,
  clases: readonly (string | null | undefined)[],
  conf: number | ((clase: string) => number) = confMinima,
  columnas = 6,
): Deteccion[] {
  const dets: Deteccion[] = [];
  for (let i = 0; i + 6 <= datos.length; i += columnas) {
    const score = datos[i + 4];
    const clase = clases[Math.round(datos[i + 5])];
    if (!clase) continue;
    if (!(score >= (typeof conf === "number" ? conf : conf(clase)))) continue;
    const x = (v: number) => recortar((v - lb.padX) / lb.escala / lb.ancho);
    const y = (v: number) => recortar((v - lb.padY) / lb.escala / lb.alto);
    dets.push({ clase, conf: score, caja: [x(datos[i]), y(datos[i + 1]), x(datos[i + 2]), y(datos[i + 3])] });
  }
  return dets;
}

/** ImageData → tensor NCHW RGB/255 de LADO×LADO, con relleno gris 114. */
export function aTensor(imagen: ImageData, lb: Letterbox): Float32Array {
  const area = LADO * LADO;
  const salida = new Float32Array(3 * area).fill(GRIS / 255);
  const anchoEsc = Math.round(lb.ancho * lb.escala);
  const altoEsc = Math.round(lb.alto * lb.escala);
  const ox = Math.floor(lb.padX);
  const oy = Math.floor(lb.padY);
  for (let yy = 0; yy < altoEsc; yy++) {
    const sy = Math.min(imagen.height - 1, Math.floor(yy / lb.escala));
    for (let xx = 0; xx < anchoEsc; xx++) {
      const sx = Math.min(imagen.width - 1, Math.floor(xx / lb.escala));
      const o = (sy * imagen.width + sx) * 4;
      const d = (yy + oy) * LADO + (xx + ox);
      salida[d] = imagen.data[o] / 255;
      salida[area + d] = imagen.data[o + 1] / 255;
      salida[2 * area + d] = imagen.data[o + 2] / 255;
    }
  }
  return salida;
}

export type InfoModelo = {
  modelo: string;
  /** En el respaldo COCO, `clases` es un objeto índice → clave. */
  clases: string[] | Record<string, string>;
  objetivos_disponibles: string[];
};

/** Si el modelo local no reconoce todos los objetivos (respaldo COCO), lo que hay que avisar. */
export function avisoDeRespaldo(info: InfoModelo): string | undefined {
  if (info.objetivos_disponibles.length >= OBJETIVOS.length) return undefined;
  return "En modo sin conexión solo reconozco bancas y obstáculos.";
}

export function clasesComoLista(info: InfoModelo): (string | null)[] {
  if (Array.isArray(info.clases)) return info.clases;
  const lista: (string | null)[] = [];
  for (const [i, c] of Object.entries(info.clases)) lista[Number(i)] = c;
  return lista;
}

type Sesion = {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown; dims: readonly number[] }>>;
};

export class DetectorLocal implements Detector {
  get aviso(): string | undefined {
    return avisoDeRespaldo(this.info);
  }

  private constructor(
    private readonly sesion: Sesion,
    private readonly TensorCtor: new (tipo: "float32", datos: Float32Array, forma: number[]) => unknown,
    private readonly clases: (string | null)[],
    readonly info: InfoModelo,
  ) {}

  static async crear(urlModelo = "/modelos/guia.onnx", urlClases = "/modelos/clases.json"): Promise<DetectorLocal> {
    const ort = await import("onnxruntime-web");
    const info = (await (await fetch(urlClases)).json()) as InfoModelo;
    let sesion: Sesion;
    try {
      sesion = await ort.InferenceSession.create(urlModelo, { executionProviders: ["webgpu", "wasm"] });
    } catch {
      sesion = await ort.InferenceSession.create(urlModelo, { executionProviders: ["wasm"] });
    }
    return new DetectorLocal(sesion, ort.Tensor as never, clasesComoLista(info), info);
  }

  async detectar(cuadro: Cuadro): Promise<Deteccion[]> {
    const lb = calcularLetterbox(cuadro.imagen.width, cuadro.imagen.height);
    const entrada = new this.TensorCtor("float32", aTensor(cuadro.imagen, lb), [1, 3, LADO, LADO]);
    const r = await this.sesion.run({ [this.sesion.inputNames[0]]: entrada });
    const salida = r[this.sesion.outputNames[0]];
    const columnas = salida.dims[salida.dims.length - 1] ?? 6;
    return parsearSalida(salida.data as Float32Array, lb, this.clases, confMinima, columnas);
  }
}
