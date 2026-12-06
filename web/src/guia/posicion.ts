// web/src/guia/posicion.ts
// GPS y brújula del celular → Lectura para la navegación.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §6
import type { Coordenada } from "../cerca/textos";
import { PRECISION_MAX_M, type Lectura } from "./navegacion";
import { distanciaM, rumboEntre } from "./trayecto";

/** Sobre esta velocidad (m/s) se usa el rumbo que da el GPS. */
const VELOCIDAD_MIN = 0.5;
/** Para calcular el rumbo con dos lecturas, tienen que estar al menos a esto. */
const MOVIMIENTO_MIN_M = 5;
/** Un rumbo calculado vale por este tiempo. */
const RUMBO_VIGENTE_MS = 10_000;

export type FuentePosicion = {
  /** Empieza a entregar lecturas. `alFallar`: sin permiso o sin GPS. Devuelve cómo detenerla. */
  vigilar(alLeer: (l: Lectura) => void, alFallar: (e: unknown) => void, brujulaActiva: () => boolean): () => void;
};

/** El error de geolocalización es "sin permiso" (code 1). */
export const sinPermiso = (e: unknown): boolean => (e as { code?: number } | null)?.code === 1;

/** Hacia dónde camina la persona: el rumbo del GPS si se mueve, o el de dos lecturas a más de 5 m. */
export function crearRumboMarcha() {
  let ancla: Coordenada | null = null;
  let ultimo: { rumbo: number; en: number } | null = null;
  return (punto: Coordenada, heading: number | null, speed: number | null, precisionM: number, ahoraMs: number) => {
    if (precisionM > PRECISION_MAX_M) return null;
    if (heading !== null && Number.isFinite(heading) && (speed ?? 0) >= VELOCIDAD_MIN) {
      ultimo = { rumbo: heading, en: ahoraMs };
      ancla = punto;
      return heading;
    }
    if (!ancla) ancla = punto;
    else if (distanciaM(ancla, punto) > MOVIMIENTO_MIN_M) {
      ultimo = { rumbo: rumboEntre(ancla, punto), en: ahoraMs };
      ancla = punto;
    }
    return ultimo && ahoraMs - ultimo.en < RUMBO_VIGENTE_MS ? ultimo.rumbo : null;
  };
}

type EventoBrujula = Event & { absolute?: boolean; alpha?: number | null; webkitCompassHeading?: number };

/** La brújula: `deviceorientationabsolute` en Android, `webkitCompassHeading` en iOS. */
export function escucharBrujula(objetivo: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window) {
  let rumbo: number | null = null;
  const alGirar = (e: Event) => {
    const ev = e as EventoBrujula;
    if (typeof ev.webkitCompassHeading === "number") rumbo = ev.webkitCompassHeading;
    else if (ev.absolute && typeof ev.alpha === "number") rumbo = (360 - ev.alpha) % 360;
  };
  objetivo.addEventListener("deviceorientationabsolute", alGirar);
  objetivo.addEventListener("deviceorientation", alGirar);
  return {
    leer: () => rumbo,
    detener() {
      objetivo.removeEventListener("deviceorientationabsolute", alGirar);
      objetivo.removeEventListener("deviceorientation", alGirar);
    },
  };
}

/** iOS pide permiso para la brújula, y solo dentro de un gesto. En otros navegadores no hace nada. */
export async function pedirPermisoBrujula(): Promise<void> {
  const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceOrientationEvent;
  try {
    await D?.requestPermission?.();
  } catch {
    // Sin brújula: se usa el rumbo de la marcha.
  }
}

export function fuentePosicionNavegador(): FuentePosicion {
  return {
    vigilar(alLeer, alFallar, brujulaActiva) {
      const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
      if (!geo) {
        alFallar({ code: 2 });
        return () => {};
      }
      const rumbo = crearRumboMarcha();
      const brujula = escucharBrujula();
      const id = geo.watchPosition(
        (pos) => {
          const c = pos.coords;
          const punto: Coordenada = [c.longitude, c.latitude];
          alLeer({
            punto,
            precisionM: c.accuracy,
            rumboMarcha: rumbo(punto, c.heading, c.speed, c.accuracy, performance.now()),
            rumboBrujula: brujulaActiva() ? brujula.leer() : null,
          });
        },
        alFallar,
        { enableHighAccuracy: true, maximumAge: 2000 },
      );
      return () => {
        geo.clearWatch(id);
        brujula.detener();
      };
    },
  };
}
