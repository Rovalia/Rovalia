// Detector del relevamiento: el modelo relevar.onnx (vision/exportar_relevar.py) corre en el teléfono.
// Usa las mismas funciones de entrada y salida que la guía; el modelo y el vocabulario son otros.
import { aTensor, calcularLetterbox, LADO, parsearSalida } from "../guia/detectorLocal";
import type { Deteccion } from "../guia/tipos";

type Sesion = {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown; dims: readonly number[] }>>;
};

export class DetectorRelevamiento {
  private constructor(
    private readonly sesion: Sesion,
    private readonly TensorCtor: new (tipo: "float32", datos: Float32Array, forma: number[]) => unknown,
    private readonly clases: string[],
  ) {}

  static async crear(base: string): Promise<DetectorRelevamiento> {
    const ort = await import("onnxruntime-web/wasm");
    const info = (await (await fetch(`${base}modelos/relevar.json`)).json()) as { clases: string[] };
    const sesion: Sesion = await ort.InferenceSession.create(`${base}modelos/relevar.onnx`, { executionProviders: ["wasm"] });
    return new DetectorRelevamiento(sesion, ort.Tensor as never, info.clases);
  }

  /** Todo lo que supera 0,1: el umbral de cada clase lo aplica el Estabilizador. */
  async detectar(imagen: ImageData): Promise<Deteccion[]> {
    const lb = calcularLetterbox(imagen.width, imagen.height);
    const entrada = new this.TensorCtor("float32", aTensor(imagen, lb), [1, 3, LADO, LADO]);
    const r = await this.sesion.run({ [this.sesion.inputNames[0]]: entrada });
    const salida = r[this.sesion.outputNames[0]];
    return parsearSalida(salida.data as Float32Array, lb, this.clases, 0.1, salida.dims[salida.dims.length - 1] ?? 6);
  }
}
