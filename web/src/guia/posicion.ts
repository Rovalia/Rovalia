// web/src/guia/posicion.ts
// GPS del celular → Lectura para la navegación. El rumbo de la marcha y la brújula llegan con la cámara (ticket 03).
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §6
import type { Coordenada } from "../cerca/textos";
import type { Lectura } from "./navegacion";

export type FuentePosicion = {
  /** Empieza a entregar lecturas. `alFallar`: sin permiso o sin GPS. Devuelve cómo detenerla. */
  vigilar(alLeer: (l: Lectura) => void, alFallar: (e: unknown) => void, brujulaActiva: () => boolean): () => void;
};

/** El error de geolocalización es "sin permiso" (code 1). */
export const sinPermiso = (e: unknown): boolean => (e as { code?: number } | null)?.code === 1;

export function fuentePosicionNavegador(): FuentePosicion {
  return {
    vigilar(alLeer, alFallar) {
      const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
      if (!geo) {
        alFallar({ code: 2 });
        return () => {};
      }
      const id = geo.watchPosition(
        (pos) => {
          const c = pos.coords;
          const punto: Coordenada = [c.longitude, c.latitude];
          alLeer({ punto, precisionM: c.accuracy, rumboMarcha: null, rumboBrujula: null });
        },
        alFallar,
        { enableHighAccuracy: true, maximumAge: 2000 },
      );
      return () => geo.clearWatch(id);
    },
  };
}
