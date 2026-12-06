// Cámara trasera, captura de cuadros y bloqueo de suspensión de pantalla.
import type { Cuadro } from "./tipos";

const ANCHO_JPEG = 640;
const CALIDAD_JPEG = 0.7;
const ANCHO_LOCAL = 320;

/**
 * Abre la cámara trasera en `video`. `vigente`: si se apagó la cámara o se pausó la guía mientras se pedía el
 * permiso, el stream que llega se cierra y no se conecta (si no, quedaría encendido sin nadie que lo cierre).
 */
export async function abrirCamara(video: HTMLVideoElement, vigente: () => boolean): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException("getUserMedia no disponible", "NotSupportedError");
  }
  cerrarCamara(video); // no dejar abierto un stream anterior

  const stream = await navigator.mediaDevices.getUserMedia({
    // `ideal`: si no hay cámara trasera, usa la que haya.
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
    audio: false,
  });
  if (!vigente()) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
}

export function cerrarCamara(video: HTMLVideoElement): void {
  const stream = video.srcObject as MediaStream | null;
  stream?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

function lienzo(ancho: number, alto: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = ancho;
  c.height = alto;
  return c;
}

/** JPEG de 640 px de ancho (para el notebook) e ImageData de 320 px de ancho (para el modelo local). */
export async function capturar(video: HTMLVideoElement): Promise<Cuadro> {
  const w = video.videoWidth || ANCHO_JPEG;
  const h = video.videoHeight || Math.round((ANCHO_JPEG * 3) / 4);

  const grande = lienzo(ANCHO_JPEG, Math.round((h * ANCHO_JPEG) / w));
  grande.getContext("2d")!.drawImage(video, 0, 0, grande.width, grande.height);
  const jpeg = await new Promise<Blob>((ok, mal) =>
    grande.toBlob((b) => (b ? ok(b) : mal(new Error("sin_imagen"))), "image/jpeg", CALIDAD_JPEG),
  );

  const chico = lienzo(ANCHO_LOCAL, Math.round((h * ANCHO_LOCAL) / w));
  const ctx = chico.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, chico.width, chico.height);
  const imagen = ctx.getImageData(0, 0, chico.width, chico.height);

  return { jpeg, imagen };
}

/** Mantiene la pantalla encendida (Wake Lock). Devuelve la función para soltarla. Sin la API, no hace nada. */
export async function mantenerPantalla(): Promise<() => void> {
  const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } })
    .wakeLock;
  if (!wl) return () => {};
  let bloqueo: { release(): Promise<void> } | null = null;
  let activo = true;
  const pedir = async () => {
    try {
      bloqueo = await wl.request("screen");
    } catch {
      bloqueo = null;
    }
  };
  // El navegador suelta el bloqueo al ocultar la página: se pide de nuevo al volver.
  const alVolver = () => {
    if (activo && document.visibilityState === "visible") void pedir();
  };
  document.addEventListener("visibilitychange", alVolver);
  await pedir();
  return () => {
    activo = false;
    document.removeEventListener("visibilitychange", alVolver);
    void bloqueo?.release();
  };
}
