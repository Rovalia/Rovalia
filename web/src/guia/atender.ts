// web/src/guia/atender.ts
// Qué hace la guía con cada pedido hablado. Puro: la pantalla le pasa el estado y ejecuta la acción.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §4
import { fraseLlegada, redondearMetros } from "./navegacion";
import type { LugarPedido, Pedido } from "./pedidos";

export type Accion = "pausar" | "seguir" | { buscar: LugarPedido } | null;
export type EstadoPedido = {
  activo: boolean;
  /** Metros que faltan del trayecto; 0 si ya llegó; null sin trayecto en curso. */
  restanteM: number | null;
  destino: string | null;
  ultimaFrase: string | null;
  enLinea: boolean;
};
export type Respuesta = { decir: string | null; accion: Accion };

export const LUGAR_CON_ARTICULO: Record<LugarPedido, string> = {
  pausa: "un lugar de pausa",
  bano: "un baño",
  ascensor: "un ascensor",
  banca: "una banca",
  parada: "una parada",
};
export const FRASE_SIN_TRAYECTO = "No hay un trayecto en curso.";
export const FRASE_NADA_DICHO = "Todavía no dije nada.";
export const FRASE_EN_PAUSA = "Guía en pausa.";
export const FRASE_YA_EN_PAUSA = "La guía ya está en pausa.";
export const FRASE_YA_FUNCIONANDO = "La guía ya está funcionando.";
export const FRASE_SIN_RED_LUGARES = "Sin conexión no puedo buscar lugares todavía.";
/** Describe lo que se puede pedir; no es una orden. */
export const FRASE_NO_ENTENDI = "No entendí. Puedes pedir un lugar de pausa, un baño, cuánto falta, repetir, pausa o seguir.";
export const fraseFalta = (m: number, destino: string) => `Faltan ${redondearMetros(m)} metros hasta ${destino}.`;
export const fraseBuscando = (lugar: LugarPedido) => `Buscando ${LUGAR_CON_ARTICULO[lugar]}.`;

export function atenderPedido(pedido: Pedido, e: EstadoPedido): Respuesta {
  const solo = (decir: string): Respuesta => ({ decir, accion: null });
  switch (pedido.tipo) {
    case "cuanto_falta":
      if (e.restanteM === null || e.destino === null) return solo(FRASE_SIN_TRAYECTO);
      return solo(e.restanteM === 0 ? fraseLlegada(e.destino) : fraseFalta(e.restanteM, e.destino));
    case "repite":
      return solo(e.ultimaFrase ?? FRASE_NADA_DICHO);
    case "pausa":
      return e.activo ? { decir: FRASE_EN_PAUSA, accion: "pausar" } : solo(FRASE_YA_EN_PAUSA);
    case "sigue":
      return e.activo ? solo(FRASE_YA_FUNCIONANDO) : { decir: null, accion: "seguir" };
    case "ir":
      return e.enLinea ? { decir: fraseBuscando(pedido.lugar), accion: { buscar: pedido.lugar } } : solo(FRASE_SIN_RED_LUGARES);
    case "no_entendi":
      return solo(FRASE_NO_ENTENDI);
  }
}

/** Todas las frases de este módulo, para la prueba de que ninguna da órdenes. */
export function todasLasFrasesAtender(): string[] {
  const lugares = Object.keys(LUGAR_CON_ARTICULO) as LugarPedido[];
  return [
    FRASE_SIN_TRAYECTO, FRASE_NADA_DICHO, FRASE_EN_PAUSA, FRASE_YA_EN_PAUSA, FRASE_YA_FUNCIONANDO,
    FRASE_SIN_RED_LUGARES, FRASE_NO_ENTENDI, fraseFalta(320, "Biblioteca"), ...lugares.map(fraseBuscando),
  ];
}
