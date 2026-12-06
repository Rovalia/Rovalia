// "Identificar objetos" de Cerca: el mismo modelo del celular que usa la guía por cámara
// (web/public/modelos/guia.onnx), con la posición de cada objeto (izquierda, centro, derecha).
import { DetectorLocal } from "../guia/detectorLocal";
import { describirDetecciones } from "./textos";

const LADO_MAX = 960;
let cargando: Promise<DetectorLocal> | undefined;

function detector(): Promise<DetectorLocal> {
  cargando ??= DetectorLocal.crear(
    new URL("modelos/guia.onnx", document.baseURI).href,
    new URL("modelos/clases.json", document.baseURI).href,
  ).catch(error => {
    cargando = undefined;
    throw error;
  });
  return cargando;
}

async function aImageData(imagen: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(imagen);
  try {
    const escala = Math.min(1, LADO_MAX / Math.max(bitmap.width, bitmap.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(bitmap.width * escala));
    lienzo.height = Math.max(1, Math.round(bitmap.height * escala));
    const ctx = lienzo.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    return ctx.getImageData(0, 0, lienzo.width, lienzo.height);
  } finally {
    bitmap.close();
  }
}

/** Adaptador que espera asistencia.js: detectObjects({ image, signal }) → texto. */
export async function detectObjects({ image, signal }: { image: Blob; signal: AbortSignal }): Promise<string> {
  const d = await detector();
  signal.throwIfAborted();
  const imagen = await aImageData(image);
  signal.throwIfAborted();
  const detecciones = await d.detectar({ jpeg: image, imagen });
  signal.throwIfAborted();
  const texto = describirDetecciones(detecciones);
  return d.aviso ? `${texto} ${d.aviso}` : texto;
}
