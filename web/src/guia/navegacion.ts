// web/src/guia/navegacion.ts
// Qué dice la guía durante un trayecto. Función pura como orientacion.ts: describe, nunca ordena.
// Dice el inicio, los giros, la llegada, "te alejaste" y la señal del GPS, por ranuras de `ORDEN`.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §5
import type { Coordenada } from "../cerca/textos";
import type { TrayectoGuardado } from "../trayecto/almacen";
import { crearLinea, diferencia, distanciaM, girosDe, proyectar, rumboEntre, unirTramos } from "./trayecto";

/** Lecturas con precisión peor que esto se ignoran. */
export const PRECISION_MAX_M = 25;
/** Sin una lectura buena por este tiempo: "Perdí la señal de ubicación." (o "Buscando tu ubicación." si nunca hubo una). */
export const SIN_SENAL_MS = 15_000;
/** Faltando esto o menos para un giro (y más que EN_GIRO_M): "En 30 metros, la ruta dobla…". */
export const AVISO_GIRO_M = 30;
/** Faltando esto o menos: "La ruta dobla…". */
export const EN_GIRO_M = 12;
/** A esto o menos del destino (sobre la ruta o en línea recta): "Llegaste a …". */
export const LLEGADA_M = 15;
/** Más lejos que esto de la ruta ya no se está sobre ella (no se avanza ni se avisan giros); en LECTURAS_ALEJADO lecturas seguidas: "Te alejaste de la ruta.". */
export const ALEJADO_M = 25;
export const LECTURAS_ALEJADO = 2;
/** Estando alejada, a esto o menos de la ruta: "Volviste a la ruta.". */
export const VUELTA_M = 15;
/** Mientras sigue alejada, la frase se repite cada tanto. */
export const REPETIR_ALEJADO_MS = 20_000;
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

export const FRASE_VOLVISTE = "Volviste a la ruta.";
export const FRASE_SIN_SENAL = "Perdí la señal de ubicación.";
export const FRASE_CON_SENAL = "Ubicación de nuevo.";
export const FRASE_BUSCANDO = "Buscando tu ubicación.";

/** Dónde queda `rumboHacia` visto desde quien mira hacia `rumboPersona`. */
export function ladoRelativo(rumboPersona: number, rumboHacia: number): string {
  const d = diferencia(rumboPersona, rumboHacia);
  if (Math.abs(d) <= 45) return "al frente";
  if (d > 45 && d <= 135) return "a tu derecha";
  if (d < -45 && d >= -135) return "a tu izquierda";
  return "atrás";
}

export const fraseInicio = (largoM: number, destino: string, nueva = false) =>
  nueva ? `Ruta nueva de ${redondearMetros(largoM)} metros.` : `Ruta de ${redondearMetros(largoM)} metros hasta ${destino}.`;

/** El origen más lejos que esto del primer punto de la ruta se agrega al comienzo de la línea. */
const ORIGEN_APARTE_M = 1;

/**
 * Los puntos de la línea que se sigue. La ruta del backend empieza en el nodo de la red más cercano, a veces a 30–45 m
 * de la persona: la línea empieza en el origen, para no decir "te alejaste" al empezar. Sin puntos queda vacía (no hay
 * recorrido, ya se está ahí).
 */
export function puntosDelTrayecto(t: TrayectoGuardado): Coordenada[] {
  const puntos = unirTramos(t.tramos, t.origen);
  if (puntos.length && distanciaM(t.origen, puntos[0]) > ORIGEN_APARTE_M) puntos.unshift(t.origen);
  return puntos;
}

/** El largo de la línea que se sigue (no el `largoM` de la RPC, que puede no coincidir): lo usan el resumen y el inicio. */
export const largoDelTrayecto = (t: TrayectoGuardado): number => crearLinea(puntosDelTrayecto(t)).largoM;

/** El resumen en pantalla: "Hacia Biblioteca · 850 m", con el mismo número que dice la frase de inicio. */
export const textoResumen = (t: TrayectoGuardado) => `Hacia ${t.destinoNombre} · ${redondearMetros(largoDelTrayecto(t))} m`;

export const fraseAviso = (faltaM: number, lado: Lado) => `En ${redondearMetros(faltaM)} metros, la ruta dobla a la ${lado}.`;
export const fraseGiro = (lado: Lado) => `La ruta dobla a la ${lado}.`;
export const fraseLlegada = (destino: string) => `Llegaste a ${destino}.`;

export const fraseAlejada = (m: number, lado: string | null) =>
  `Te alejaste de la ruta. La ruta está a ${redondearMetros(m)} metros${lado ? `, ${lado}` : ""}.`;

/** Para la prueba de "no da órdenes". */
export function todasLasFrasesNav(): string[] {
  const lados: Lado[] = ["derecha", "izquierda"];
  return [
    fraseInicio(850, "Biblioteca"),
    fraseInicio(420, "Biblioteca", true),
    ...lados.flatMap((l) => [fraseAviso(30, l), fraseGiro(l)]),
    fraseLlegada("Biblioteca"),
    ...[null, "al frente", "a tu derecha", "a tu izquierda", "atrás"].map((l) => fraseAlejada(30, l)),
    FRASE_VOLVISTE,
    FRASE_SIN_SENAL,
    FRASE_CON_SENAL,
    FRASE_BUSCANDO,
  ];
}

/** Ranuras de la cola, en orden de prioridad (el inicio va primero tras la llegada). */
const ORDEN = ["llegada", "inicio", "ruta", "giro", "aviso", "senal"] as const;
type Ranura = (typeof ORDEN)[number];
/** Qué espera en cada ranura. El texto se arma recién al decirlo, con el estado de ese momento. */
type Pendiente =
  | { r: "llegada" }
  | { r: "inicio" }
  | { r: "ruta"; que: "alejada" | "volviste" }
  | { r: "giro"; k: number }
  | { r: "aviso"; k: number }
  | { r: "senal"; que: "sin" | "con" | "buscando" };

/**
 * `nueva`: ruta recalculada ("Ruta nueva de …"). `sinInicio`: no dice la frase de inicio (un trayecto pedido por
 * voz ya se anunció con "Te llevo a …").
 */
export function crearNavegacion(t: TrayectoGuardado, opciones: { nueva?: boolean; sinInicio?: boolean } = {}) {
  const linea = crearLinea(puntosDelTrayecto(t));
  const fin = linea.puntos[linea.puntos.length - 1] ?? t.destino;
  /** Origen y destino caen en el mismo punto de la red: no hay recorrido, ya se está ahí. */
  const sinRecorrido = linea.puntos.length < 2;
  const giros = girosDe(linea);
  const dichoEnGiro = giros.map(() => false);
  const avisado = giros.map(() => false);
  const cola = new Map<Ranura, Pendiente>();
  let avanceM = 0;
  let iniciado = false;
  let llego = false;
  let llegadaDicha = false;
  let ultimaBuenaEn = -Infinity;
  let empezoEn: number | null = null;
  let buscandoDicho = false;
  let senalPerdida = false;
  let lejosSeguidas = 0;
  let alejadaDesde: number | null = null;
  let ultimaAlejadaEn = -Infinity;
  let ultimaFraseEn = -Infinity;
  /** La última lectura buena y dónde quedó respecto de la ruta: con ella se arma "te alejaste". */
  let ultima: { lectura: Lectura; cercano: Coordenada; alejamientoM: number } | null = null;

  /** El texto de lo que espera en la ranura, o null si ya no vale (describe algo que pasó). */
  function texto(x: Pendiente): string | null {
    switch (x.r) {
      case "llegada":
        return fraseLlegada(t.destinoNombre);
      case "inicio":
        return fraseInicio(linea.largoM, t.destinoNombre, opciones.nueva);
      case "ruta": {
        if (x.que === "volviste") return alejadaDesde === null ? FRASE_VOLVISTE : null;
        if (alejadaDesde === null || !ultima) return null;
        const { lectura, cercano, alejamientoM } = ultima;
        const rumbo = lectura.rumboMarcha ?? lectura.rumboBrujula;
        return fraseAlejada(alejamientoM, rumbo === null ? null : ladoRelativo(rumbo, rumboEntre(lectura.punto, cercano)));
      }
      case "giro": {
        const falta = giros[x.k].distanciaM - avanceM;
        return alejadaDesde === null && falta > -PASADO_M ? fraseGiro(giros[x.k].lado) : null;
      }
      case "aviso": {
        const falta = giros[x.k].distanciaM - avanceM;
        return alejadaDesde === null && !dichoEnGiro[x.k] && falta > EN_GIRO_M ? fraseAviso(falta, giros[x.k].lado) : null;
      }
      case "senal":
        if (x.que === "buscando") return Number.isFinite(ultimaBuenaEn) ? null : FRASE_BUSCANDO;
        return x.que === "sin" ? (senalPerdida ? FRASE_SIN_SENAL : null) : senalPerdida ? null : FRASE_CON_SENAL;
    }
  }

  /** Quita lo que ya no vale y devuelve la primera frase por decir, por prioridad. */
  function primera(): { r: Ranura; frase: string } | null {
    for (const r of ORDEN) {
      const x = cola.get(r);
      if (!x) continue;
      const frase = texto(x);
      if (frase) return { r, frase };
      cola.delete(r);
    }
    return null;
  }

  function sacar(ahoraMs: number, puedeHablar: boolean): string | null {
    if (!puedeHablar || ahoraMs - ultimaFraseEn < HUECO_NAV_MS) return null;
    const p = primera();
    if (!p) return null;
    cola.delete(p.r);
    if (p.r === "ruta" && alejadaDesde !== null) ultimaAlejadaEn = ahoraMs;
    if (p.r === "llegada") llegadaDicha = true;
    ultimaFraseEn = ahoraMs;
    return p.frase;
  }
  const responder = (ahoraMs: number, puedeHablar: boolean): MensajeNav => ({
    frase: sacar(ahoraMs, puedeHablar),
    alejadaDesde,
    llegada: llego,
  });

  return {
    /**
     * `lectura` null: no llegó una lectura (se llama igual cada ~250 ms, para la señal y el ritmo).
     * `puedeHablar`: la voz puede tomar una frase ahora (libre y con el hueco). Si no, lo por decir espera aquí.
     */
    decidir(lectura: Lectura | null, ahoraMs: number, puedeHablar = true): MensajeNav {
      if (llego) return responder(ahoraMs, puedeHablar);
      empezoEn ??= ahoraMs;
      if (!lectura || lectura.precisionM > PRECISION_MAX_M) {
        if (!Number.isFinite(ultimaBuenaEn) && !buscandoDicho && ahoraMs - empezoEn >= SIN_SENAL_MS) {
          buscandoDicho = true;
          cola.set("senal", { r: "senal", que: "buscando" });
        }
        if (Number.isFinite(ultimaBuenaEn) && !senalPerdida && ahoraMs - ultimaBuenaEn >= SIN_SENAL_MS) {
          senalPerdida = true;
          cola.set("senal", { r: "senal", que: "sin" });
        }
        return responder(ahoraMs, puedeHablar);
      }
      if (senalPerdida) {
        senalPerdida = false;
        // Si "perdí la señal" no se alcanzó a decir, no hay nada que decir.
        const senalEsperando = cola.get("senal");
        if (senalEsperando?.r === "senal" && senalEsperando.que === "sin") cola.delete("senal");
        else cola.set("senal", { r: "senal", que: "con" });
      }
      ultimaBuenaEn = ahoraMs;
      // Fuera de la ventana alrededor del avance solo se busca si todavía no se ubicó o si estaba alejada (vuelve en
      // otra parte). Si no, un salto del GPS movería el avance lejos y daría por dichos los giros del medio.
      const reubicable = !iniciado || alejadaDesde !== null;
      if (sinRecorrido) {
        llego = true;
        cola.clear();
        cola.set("llegada", { r: "llegada" });
        return responder(ahoraMs, puedeHablar);
      }
      if (!iniciado) {
        iniciado = true;
        if (!opciones.sinInicio) cola.set("inicio", { r: "inicio" });
      }

      const p = proyectar(linea, lectura.punto, avanceM, reubicable);
      const enRuta = p.alejamientoM <= ALEJADO_M;
      if (enRuta) avanceM = p.distanciaM;
      ultima = { lectura, cercano: p.puntoMasCercano, alejamientoM: p.alejamientoM };

      // Llegada: manda sobre todo y después no se dice nada más.
      if ((enRuta && linea.largoM - avanceM <= LLEGADA_M) || distanciaM(lectura.punto, fin) <= LLEGADA_M) {
        llego = true;
        alejadaDesde = null;
        cola.clear();
        cola.set("llegada", { r: "llegada" });
        return responder(ahoraMs, puedeHablar);
      }

      // Alejada de la ruta.
      lejosSeguidas = enRuta ? 0 : lejosSeguidas + 1;
      const rutaEsperando = cola.get("ruta");
      if (alejadaDesde === null && lejosSeguidas >= LECTURAS_ALEJADO) {
        alejadaDesde = ultimaAlejadaEn = ahoraMs;
        cola.set("ruta", { r: "ruta", que: "alejada" });
      } else if (alejadaDesde !== null && p.alejamientoM <= VUELTA_M) {
        alejadaDesde = null;
        // Si "te alejaste" no se alcanzó a decir, tampoco "volviste".
        if (rutaEsperando?.r === "ruta" && rutaEsperando.que === "alejada") cola.delete("ruta");
        else cola.set("ruta", { r: "ruta", que: "volviste" });
      } else if (alejadaDesde !== null && !cola.has("ruta") && ahoraMs - ultimaAlejadaEn >= REPETIR_ALEJADO_MS) {
        cola.set("ruta", { r: "ruta", que: "alejada" });
      }

      // Giros: solo sobre la ruta, de a uno (el aviso del siguiente espera a que se diga el anterior).
      if (alejadaDesde === null && enRuta) {
        const k = dichoEnGiro.findIndex((dicho, i) => !dicho && giros[i].distanciaM - avanceM > -PASADO_M);
        for (let i = 0; i < (k === -1 ? giros.length : k); i++) dichoEnGiro[i] = avisado[i] = true;
        if (k !== -1) {
          const falta = giros[k].distanciaM - avanceM;
          if (falta <= EN_GIRO_M) {
            dichoEnGiro[k] = avisado[k] = true;
            cola.set("giro", { r: "giro", k });
          } else if (falta <= AVISO_GIRO_M && !avisado[k]) {
            avisado[k] = true;
            cola.set("aviso", { r: "aviso", k });
          }
        }
      }
      return responder(ahoraMs, puedeHablar);
    },
    /** Para la pantalla (recalcular): desde cuándo está alejada, si llegó y si la señal del GPS está perdida. */
    estado: () => ({ alejadaDesde, llegada: llego, senalPerdida }),
    /** "Llegaste…" ya salió hacia la voz: el trayecto terminó (la pantalla apaga el GPS cuando la voz termine). */
    llegadaDicha: () => llegadaDicha,
    /** Metros que faltan por la ruta (el largo antes de la primera lectura; 0 después de llegar). */
    restanteM: () => (llego ? 0 : Math.max(0, linea.largoM - avanceM)),
    /** Hay una frase de navegación esperando a la voz (la no urgente de la cámara le cede el paso). */
    pendiente(): boolean {
      return primera() !== null;
    },
  };
}
