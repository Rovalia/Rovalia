// web/src/guia/navegacion.ts
// Qué dice la guía durante un trayecto. Función pura como orientacion.ts: describe, nunca ordena.
// Por ahora el inicio, los giros y la llegada; "te alejaste" y la señal del GPS se suman en las ranuras de `ORDEN`.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §5
import type { Coordenada } from "../cerca/textos";
import type { TrayectoGuardado } from "../trayecto/almacen";
import { crearLinea, distanciaM, girosDe, proyectar, unirTramos } from "./trayecto";

/** Lecturas con precisión peor que esto se ignoran. */
export const PRECISION_MAX_M = 25;
/** Faltando esto o menos para un giro (y más que EN_GIRO_M): "En 30 metros, la ruta dobla…". */
export const AVISO_GIRO_M = 30;
/** Faltando esto o menos: "La ruta dobla…". */
export const EN_GIRO_M = 12;
/** A esto o menos del destino (sobre la ruta o en línea recta): "Llegaste a …". */
export const LLEGADA_M = 15;
/** Más lejos que esto de la ruta ya no se está sobre ella (no se avanza ni se avisan giros). */
export const ALEJADO_M = 25;
/** Un giro que quedó más de esto atrás sin decirse se da por pasado (p. ej. un salto del GPS). */
const PASADO_M = 10;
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
type Lado = "derecha" | "izquierda";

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

export const fraseAviso = (faltaM: number, lado: Lado) => `En ${redondearMetros(faltaM)} metros, la ruta dobla a la ${lado}.`;
export const fraseGiro = (lado: Lado) => `La ruta dobla a la ${lado}.`;
export const fraseLlegada = (destino: string) => `Llegaste a ${destino}.`;

/** Para la prueba de "no da órdenes". */
export function todasLasFrasesNav(): string[] {
  const lados: Lado[] = ["derecha", "izquierda"];
  return [
    fraseInicio(850, "Biblioteca"),
    fraseInicio(420, "Biblioteca", true),
    ...lados.flatMap((l) => [fraseAviso(30, l), fraseGiro(l)]),
    fraseLlegada("Biblioteca"),
  ];
}

/** Ranuras de la cola, en orden de prioridad (el inicio va primero tras la llegada). */
const ORDEN = ["llegada", "inicio", "ruta", "giro", "aviso", "senal"] as const;
type Ranura = (typeof ORDEN)[number];

export function crearNavegacion(t: TrayectoGuardado, opciones: { nueva?: boolean } = {}) {
  const linea = crearLinea(unirTramos(t.tramos, t.origen));
  const fin = linea.puntos[linea.puntos.length - 1];
  const giros = girosDe(linea);
  const dichoEnGiro = giros.map(() => false);
  const avisado = giros.map(() => false);
  const cola = new Map<Ranura, string>();
  let avisoDe = -1; // giro cuyo aviso espera en la cola
  let avanceM = 0;
  let iniciado = false;
  let llego = false;
  let ultimaFraseEn = -Infinity;

  function sacar(ahoraMs: number): string | null {
    if (ahoraMs - ultimaFraseEn < HUECO_NAV_MS) return null;
    for (const r of ORDEN) {
      const frase = cola.get(r);
      if (!frase) continue;
      cola.delete(r);
      if (r === "aviso") avisoDe = -1;
      ultimaFraseEn = ahoraMs;
      return frase;
    }
    return null;
  }
  const responder = (ahoraMs: number): MensajeNav => ({ frase: sacar(ahoraMs), alejadaDesde: null, llegada: llego });

  return {
    /** `lectura` null: no llegó una lectura (se llama igual cada ~250 ms, para la señal y el ritmo). */
    decidir(lectura: Lectura | null, ahoraMs: number): MensajeNav {
      if (llego) return responder(ahoraMs);
      if (!lectura || lectura.precisionM > PRECISION_MAX_M) return responder(ahoraMs);
      if (!iniciado) {
        iniciado = true;
        cola.set("inicio", fraseInicio(linea.largoM, t.destinoNombre, opciones.nueva));
      }

      const p = proyectar(linea, lectura.punto, avanceM);
      const enRuta = p.alejamientoM <= ALEJADO_M;
      if (enRuta) avanceM = p.distanciaM;

      // Llegada: manda sobre todo y después no se dice nada más.
      if ((enRuta && linea.largoM - avanceM <= LLEGADA_M) || distanciaM(lectura.punto, fin) <= LLEGADA_M) {
        llego = true;
        cola.clear();
        cola.set("llegada", fraseLlegada(t.destinoNombre));
        return responder(ahoraMs);
      }

      // Giros: solo sobre la ruta, de a uno (el aviso del siguiente espera a que se diga el anterior).
      if (enRuta) {
        const k = dichoEnGiro.findIndex((dicho, i) => !dicho && giros[i].distanciaM - avanceM > -PASADO_M);
        for (let i = 0; i < (k === -1 ? giros.length : k); i++) dichoEnGiro[i] = avisado[i] = true;
        if (k !== -1) {
          const falta = giros[k].distanciaM - avanceM;
          if (falta <= EN_GIRO_M) {
            dichoEnGiro[k] = avisado[k] = true;
            if (avisoDe === k) {
              cola.delete("aviso");
              avisoDe = -1;
            }
            cola.set("giro", fraseGiro(giros[k].lado));
          } else if (falta <= AVISO_GIRO_M && !avisado[k]) {
            avisado[k] = true;
            avisoDe = k;
            cola.set("aviso", fraseAviso(falta, giros[k].lado));
          }
        }
      }
      return responder(ahoraMs);
    },
  };
}
