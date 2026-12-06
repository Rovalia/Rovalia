// web/src/guia/navegacion.ts
// Qué dice la guía durante un trayecto. Función pura como orientacion.ts: describe, nunca ordena.
// Por ahora solo el inicio; los giros, la llegada, "te alejaste" y la señal del GPS se suman en las ranuras de `ORDEN`.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §5
import type { Coordenada } from "../cerca/textos";
import type { TrayectoGuardado } from "../trayecto/almacen";
import { crearLinea, unirTramos } from "./trayecto";

/** Lecturas con precisión peor que esto se ignoran. */
export const PRECISION_MAX_M = 25;
/** Mínimo entre dos frases de navegación. */
export const HUECO_NAV_MS = 1500;

export type Lectura = {
  punto: Coordenada;
  precisionM: number;
  /** Hacia dónde camina (GPS), en grados; null si no se sabe. */
  rumboMarcha: number | null;
  /** Hacia dónde apunta el celular (solo con la cámara encendida); null si no se sabe. */
  rumboBrujula: number | null;
};
export type MensajeNav = {
  frase: string | null;
  /** Desde cuándo está alejada de la ruta (para recalcular); null si no lo está. */
  alejadaDesde: number | null;
  llegada: boolean;
};

export function redondearMetros(m: number): number {
  return m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10;
}

export const fraseInicio = (largoM: number, destino: string, nueva = false) =>
  nueva ? `Ruta nueva de ${redondearMetros(largoM)} metros.` : `Ruta de ${redondearMetros(largoM)} metros hasta ${destino}.`;

/** Para la prueba de "no da órdenes". */
export function todasLasFrasesNav(): string[] {
  return [fraseInicio(850, "Biblioteca"), fraseInicio(420, "Biblioteca", true)];
}

/** Ranuras de la cola, en orden de prioridad (el inicio va primero tras la llegada). */
const ORDEN = ["llegada", "inicio", "ruta", "giro", "aviso", "senal"] as const;
type Ranura = (typeof ORDEN)[number];

export function crearNavegacion(t: TrayectoGuardado, opciones: { nueva?: boolean } = {}) {
  const linea = crearLinea(unirTramos(t.tramos, t.origen));
  const cola = new Map<Ranura, string>();
  let iniciado = false;
  let ultimaFraseEn = -Infinity;

  function sacar(ahoraMs: number): string | null {
    if (ahoraMs - ultimaFraseEn < HUECO_NAV_MS) return null;
    for (const r of ORDEN) {
      const frase = cola.get(r);
      if (!frase) continue;
      cola.delete(r);
      ultimaFraseEn = ahoraMs;
      return frase;
    }
    return null;
  }
  const responder = (ahoraMs: number): MensajeNav => ({ frase: sacar(ahoraMs), alejadaDesde: null, llegada: false });

  return {
    /** `lectura` null: no llegó una lectura (se llama igual cada ~250 ms, para la señal y el ritmo). */
    decidir(lectura: Lectura | null, ahoraMs: number): MensajeNav {
      if (!lectura || lectura.precisionM > PRECISION_MAX_M) return responder(ahoraMs);
      if (!iniciado) {
        iniciado = true;
        cola.set("inicio", fraseInicio(linea.largoM, t.destinoNombre, opciones.nueva));
      }
      return responder(ahoraMs);
    },
  };
}
