// Qué decir y cuándo. Funciones puras: Rovalia describe, nunca ordena.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md
import { CONF_MINIMA, OBJETIVOS, OBSTACULOS, confMinima, type Deteccion, type Mensaje, type Tono } from "./tipos";

export { CONF_MINIMA };
/** Una clave con confianza bajo `CONF_MINIMA` cuenta como vista si aparece en `CONFIRMAR_EN` de los últimos `VENTANA` cuadros. */
export const VENTANA = 3;
export const CONFIRMAR_EN = 2;
/** Una clave que no se veía hace al menos esto vuelve a ser "nueva". */
export const OLVIDO_MS = 2000;
/** Un obstáculo urgente se repite cada tanto mientras siga cerca y al frente. */
export const NO_REPETIR_MS = 3000;
/** Hueco mínimo entre dos frases que no son urgentes. */
export const HUECO_MINIMO_MS = 1500;
/** Frase al cruzar una puerta. */
export const FRASE_PASASTE = "Pasaste la puerta.";
/** Cuadros seguidos sin ver la puerta para considerar que se dejó de verla. */
export const CUADROS_SIN_PUERTA = 4;
/** Máximo entre la última vez cerca y al frente y el primer cuadro sin verla. */
export const PASO_PLAZO_MS = 2000;
/** Cuánto puede quedar pendiente la frase si el hueco mínimo u otra frase la bloquea. */
export const PASO_PENDIENTE_MS = 3000;

/** Claves que, cerca y al frente, se dicen de inmediato y cortan la voz. */
export const URGENTES: readonly string[] = [...OBSTACULOS, "escalera", "banca"];
/** Franja central de la imagen (x) que cuenta como camino: basta que la caja la toque. */
export const CAMINO_X: readonly [number, number] = [0.35, 0.65];
/** Alto mínimo de la caja ("a unos pasos") para que un obstáculo del camino pite y se diga. */
export const ALTO_CAMINO = 0.2;
/** Sobre este alto el pitido es continuo. */
export const ALTO_CONTINUO = 0.75;
/** Intervalo entre pitidos con alto `ALTO_CAMINO` y con alto `ALTO_CONTINUO`; entre medio, lineal. */
export const INTERVALO_LEJOS_MS = 900;
export const INTERVALO_CERCA_MS = 100;
/** Paneo: del centro x de la caja, de −0,6 (borde izquierdo) a 0,6 (borde derecho). */
const PANEO = 1.2;

export type Direccion = "a la izquierda" | "al frente" | "a la derecha";
export type Cercania = "cerca" | "a unos pasos" | "lejos";

const DIRECCIONES: Direccion[] = ["a la izquierda", "al frente", "a la derecha"];
const CERCANIAS: Cercania[] = ["cerca", "a unos pasos", "lejos"];
/** Menor es más cerca. */
const RANGO: Record<Cercania, number> = { cerca: 0, "a unos pasos": 1, lejos: 2 };

const centroX = (caja: Deteccion["caja"]) => (caja[0] + caja[2]) / 2;
const alto = (caja: Deteccion["caja"]) => caja[3] - caja[1];

export function direccion(caja: Deteccion["caja"]): Direccion {
  const cx = centroX(caja);
  if (cx < 1 / 3) return "a la izquierda";
  if (cx > 2 / 3) return "a la derecha";
  return "al frente";
}

export function cercania(caja: Deteccion["caja"]): Cercania {
  const h = alto(caja);
  if (h > 0.5) return "cerca";
  if (h >= 0.2) return "a unos pasos";
  return "lejos";
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fraseObjeto = (clase: string, d: Direccion, c: Cercania) => `${mayuscula(clase)} ${d}, ${c}.`;

export const fraseCamino = (clase: string) => `${mayuscula(clase)} en el camino.`;

/** La caja toca la franja central (`CAMINO_X`). */
export function enCamino(caja: Deteccion["caja"]): boolean {
  return caja[2] > CAMINO_X[0] && caja[0] < CAMINO_X[1];
}

/** Pitido para un obstáculo del camino: más rápido cuanto más alta la caja; continuo sobre `ALTO_CONTINUO`. */
export function tonoPara(caja: Deteccion["caja"]): Tono {
  const h = alto(caja);
  const pan = (centroX(caja) - 0.5) * PANEO;
  if (h > ALTO_CONTINUO) return { pan, intervaloMs: 0 };
  const t = Math.max(0, (h - ALTO_CAMINO) / (ALTO_CONTINUO - ALTO_CAMINO));
  return { pan, intervaloMs: Math.round(INTERVALO_LEJOS_MS - t * (INTERVALO_LEJOS_MS - INTERVALO_CERCA_MS)) };
}

/** La detección más cercana (caja más alta); si empatan, la de mayor confianza. */
const masCercana = (a: Deteccion, b: Deteccion) =>
  alto(b.caja) > alto(a.caja) || (alto(b.caja) === alto(a.caja) && b.conf > a.conf) ? b : a;

type Posicion = { dir: Direccion; cerc: Cercania };

type EstadoClave = {
  /** Si se vio (con el umbral de su clave) en cada uno de los últimos cuadros. */
  vistos: boolean[];
  ultimaVista: number;
  dir: Histeresis<Direccion>;
  cerc: Histeresis<Cercania>;
  /** Lo último que se dijo de esta clave; null = nunca, o se olvidó al reaparecer. */
  dicho: Posicion | null;
  /** Última vez que se dijo como urgente. */
  urgenteEn: number;
};

export function crearGuia(): { decidir(dets: Deteccion[], ahoraMs: number): Mensaje } {
  const claves = new Map<string, EstadoClave>();
  /** Clave → momento en que entró a la cola (a lo más una entrada por clave). */
  const cola = new Map<string, number>();
  let ultimaFraseEn = -Infinity;
  // Paso por cualquier puerta.
  let puertaCercaEn = -Infinity; // última vez confirmada cerca y al frente
  let armado = false; // estuvo cerca y al frente y todavía no se dijo "Pasaste"
  let sinPuerta = 0; // cuadros seguidos sin verla
  let desaparecioEn = -Infinity; // primer cuadro de la racha sin verla
  let pasoPendienteDesde: number | null = null;

  const estado = (clave: string): EstadoClave => {
    let e = claves.get(clave);
    if (!e) {
      e = {
        vistos: [],
        ultimaVista: -Infinity,
        dir: conHisteresis(),
        cerc: conHisteresis(),
        dicho: null,
        urgenteEn: -Infinity,
      };
      claves.set(clave, e);
    }
    return e;
  };

  return {
    decidir(dets, ahoraMs) {
      // Por clave, la detección más cercana sobre el umbral de su clave.
      const mejores = new Map<string, Deteccion>();
      for (const d of dets) {
        if (d.conf < confMinima(d.clase)) continue;
        const otra = mejores.get(d.clase);
        mejores.set(d.clase, otra ? masCercana(otra, d) : d);
      }
      for (const clave of mejores.keys()) estado(clave);

      // Confirmación, posición estable y qué es nuevo.
      const vistas = new Map<string, { det: Deteccion; pos: Posicion }>();
      for (const [clave, e] of claves) {
        const det = mejores.get(clave) ?? null;
        e.vistos.push(det !== null);
        if (e.vistos.length > VENTANA) e.vistos.shift();
        const confirmada =
          det !== null && (det.conf >= CONF_MINIMA || e.vistos.filter(Boolean).length >= CONFIRMAR_EN);
        if (!det || !confirmada) continue;

        if (ahoraMs - e.ultimaVista >= OLVIDO_MS) {
          // Aparece (o reaparece tras un rato): se olvida lo dicho y la posición anterior.
          e.dicho = null;
          e.dir.olvidar();
          e.cerc.olvidar();
        }
        e.ultimaVista = ahoraMs;
        const pos: Posicion = { dir: e.dir.ver(direccion(det.caja)), cerc: e.cerc.ver(cercania(det.caja)) };
        vistas.set(clave, { det, pos });

        const nuevo = e.dicho === null || pos.dir !== e.dicho.dir || RANGO[pos.cerc] < RANGO[e.dicho.cerc];
        if (nuevo) cola.set(clave, ahoraMs); // reemplaza la entrada anterior de la clave
      }

      // Paso por la puerta.
      const puerta = vistas.get("puerta");
      if (puerta) {
        sinPuerta = 0;
        pasoPendienteDesde = null; // la volvió a ver: no la pasó
        if (cercania(puerta.det.caja) === "cerca" && direccion(puerta.det.caja) === "al frente") {
          puertaCercaEn = ahoraMs;
          armado = true;
        }
      } else {
        if (sinPuerta === 0) desaparecioEn = ahoraMs;
        sinPuerta++;
        if (armado && sinPuerta >= CUADROS_SIN_PUERTA && desaparecioEn - puertaCercaEn <= PASO_PLAZO_MS) {
          armado = false;
          pasoPendienteDesde = ahoraMs;
        }
      }
      if (pasoPendienteDesde !== null && ahoraMs - pasoPendienteDesde > PASO_PENDIENTE_MS) {
        pasoPendienteDesde = null;
      }

      const decir = (clave: string, pos: Posicion, urgente: boolean): Mensaje => {
        const e = estado(clave);
        e.dicho = pos;
        if (urgente) e.urgenteEn = ahoraMs;
        cola.delete(clave);
        ultimaFraseEn = ahoraMs;
        return { frase: fraseObjeto(clave, pos.dir, pos.cerc), urgente };
      };

      // Urgente: obstáculo cerca y al frente; el más cercano, cada NO_REPETIR_MS. No espera el hueco.
      // Mientras haya uno, no se dice nada más (prioridad: urgente > "Pasaste la puerta." > cola).
      let urgente: { clave: string; det: Deteccion } | null = null;
      for (const [clave, { det }] of vistas) {
        if (!URGENTES.includes(clave)) continue;
        if (cercania(det.caja) !== "cerca" || direccion(det.caja) !== "al frente") continue;
        if (!urgente || masCercana(urgente.det, det) === det) urgente = { clave, det };
      }
      if (urgente) {
        if (ahoraMs - estado(urgente.clave).urgenteEn < NO_REPETIR_MS) return { frase: null, urgente: false };
        return decir(urgente.clave, { dir: "al frente", cerc: "cerca" }, true);
      }

      if (ahoraMs - ultimaFraseEn < HUECO_MINIMO_MS) return { frase: null, urgente: false };

      if (pasoPendienteDesde !== null) {
        pasoPendienteDesde = null;
        ultimaFraseEn = ahoraMs;
        return { frase: FRASE_PASASTE, urgente: false };
      }

      // Cola: la entrada más cercana según lo que se ve ahora; si empatan, la más antigua.
      let elegida: { clave: string; pos: Posicion; desde: number } | null = null;
      for (const [clave, desde] of [...cola]) {
        const vista = vistas.get(clave);
        if (!vista) {
          cola.delete(clave); // ya no se ve: se descarta
          continue;
        }
        const { pos } = vista;
        if (
          !elegida ||
          RANGO[pos.cerc] < RANGO[elegida.pos.cerc] ||
          (RANGO[pos.cerc] === RANGO[elegida.pos.cerc] && desde < elegida.desde)
        ) {
          elegida = { clave, pos, desde };
        }
      }
      if (elegida) return decir(elegida.clave, elegida.pos, false);
      return { frase: null, urgente: false };
    },
  };
}

type Histeresis<T> = { ver(valor: T): T; olvidar(): void };

/**
 * Categoría estable: la primera vez se acepta tal cual; después solo cambia
 * cuando 2 cuadros seguidos coinciden en la nueva categoría.
 */
function conHisteresis<T>(): Histeresis<T> {
  let estable: T | null = null;
  let candidata: T | null = null;
  return {
    ver(valor) {
      if (estable === null || valor === estable) {
        estable = valor;
        candidata = null;
      } else if (candidata === valor) {
        estable = valor;
        candidata = null;
      } else {
        candidata = valor;
      }
      return estable;
    },
    olvidar() {
      estable = null;
      candidata = null;
    },
  };
}

/** Todas las frases que la guía puede decir (para verificar que ninguna da órdenes). */
export function todasLasFrasesPosibles(): string[] {
  const clases = [...OBJETIVOS, ...OBSTACULOS];
  const frases: string[] = [];
  for (const c of clases) for (const d of DIRECCIONES) for (const k of CERCANIAS) frases.push(fraseObjeto(c, d, k));
  frases.push(FRASE_PASASTE);
  return frases;
}
