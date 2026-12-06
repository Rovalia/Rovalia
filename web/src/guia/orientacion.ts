// Qué decir y cuándo, y el pitido de proximidad. Funciones puras: Rovalia describe, nunca ordena.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md
import { CONF_MINIMA, OBJETIVOS, OBSTACULOS, SUPERFICIES, confMinima, type Deteccion, type Mensaje, type Tono } from "./tipos";

export { CONF_MINIMA };
/** Una clave con confianza bajo `CONF_MINIMA` cuenta como vista si aparece en `CONFIRMAR_EN` de los últimos `VENTANA` cuadros. */
export const VENTANA = 3;
export const CONFIRMAR_EN = 2;
/**
 * Una clave que no se veía hace al menos esto vuelve a ser "nueva"; un obstáculo que estuvo
 * fuera del camino al menos esto se vuelve a decir "en el camino".
 */
export const OLVIDO_MS = 2000;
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

/** Frase cuando algo tapa la cámara (p. ej. una puerta casi cerrada a centímetros). */
export const FRASE_TAPA = "Algo muy cerca al frente.";
/** Una superficie con ancho y alto de al menos esto (fracción de la imagen) puede estar tapando la cámara. */
export const TAPA_MIN = 0.8;

/** Claves con las que se puede chocar: pitan y se dicen "en el camino". La puerta, el ascensor y la salida no. */
export const OBSTACULOS_DEL_CAMINO: readonly string[] = [...OBSTACULOS, "escalera", "banca"];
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
/** Las cajas del detector pueden salirse un poco de [0, 1]: el paneo no pasa de ±`PAN_MAX`. */
const PAN_MAX = 0.6;
/** Cuadros seguidos sin obstáculo en el camino para apagar el pitido (uno solo es un parpadeo). */
export const CUADROS_SIN_CAMINO = 2;

export type Direccion = "a la izquierda" | "al frente" | "a la derecha";
export type Cercania = "cerca" | "a unos pasos" | "lejos";

const DIRECCIONES: Direccion[] = ["a la izquierda", "al frente", "a la derecha"];
const CERCANIAS: Cercania[] = ["cerca", "a unos pasos", "lejos"];
/** Menor es más cerca. */
const RANGO: Record<Cercania, number> = { cerca: 0, "a unos pasos": 1, lejos: 2 };

const centroX = (caja: Deteccion["caja"]) => (caja[0] + caja[2]) / 2;
const alto = (caja: Deteccion["caja"]) => caja[3] - caja[1];
const ancho = (caja: Deteccion["caja"]) => caja[2] - caja[0];

/**
 * Algo tapa la cámara: una superficie (pared) cubre casi toda la imagen y no se ve nada más
 * (salvo la puerta). Las detecciones bajo su umbral no cuentan. Es el cuadro suelto: la guía lo confirma en 2 de 3.
 */
export function tapaLaCamara(dets: Deteccion[]): boolean {
  let cubre = false;
  for (const d of dets) {
    if (d.conf < confMinima(d.clase)) continue;
    if (SUPERFICIES.includes(d.clase)) {
      if (ancho(d.caja) >= TAPA_MIN && alto(d.caja) >= TAPA_MIN) cubre = true;
    } else if (d.clase !== "puerta") {
      return false;
    }
  }
  return cubre;
}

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
  const pan = Math.max(-PAN_MAX, Math.min(PAN_MAX, (centroX(caja) - 0.5) * PANEO));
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
  /** Última vez que estuvo en el camino (solo obstáculos). */
  ultimoEnCamino: number;
  /** "En el camino" ya se dijo en esta entrada al camino (una entrada nueva exige ≥ `OLVIDO_MS` fuera). */
  caminoAnunciado: boolean;
};

export function crearGuia(): { decidir(dets: Deteccion[], ahoraMs: number): Mensaje; silenciarTono(): void } {
  const claves = new Map<string, EstadoClave>();
  /** Clave → momento en que entró a la cola de lo nuevo (a lo más una entrada por clave). */
  const cola = new Map<string, number>();
  let ultimaFraseEn = -Infinity;
  // Última frase urgente de "en el camino": otra urgente solo la corta si es de un obstáculo más cercano.
  let ultimaUrgenteEn = -Infinity;
  let altoUltimaUrgente = 0;
  let claveUltimaUrgente = "";
  // Pitido.
  let tono: Tono | null = null;
  let sinCamino = 0; // cuadros seguidos sin obstáculo en el camino
  // Paso por cualquier puerta.
  let puertaCercaEn = -Infinity; // última vez confirmada cerca y al frente
  let armado = false; // estuvo cerca y al frente y todavía no se dijo "Pasaste"
  let sinPuerta = 0; // cuadros seguidos sin verla
  let desaparecioEn = -Infinity; // primer cuadro de la racha sin verla
  let pasoPendienteDesde: number | null = null;
  // Algo tapa la cámara.
  const tapas: boolean[] = []; // si tapaba la cámara en cada uno de los últimos cuadros
  let tapaAnunciada = false; // la frase ya se dijo en este episodio
  let ultimaTapaEn = -Infinity; // última vez confirmada

  const estado = (clave: string): EstadoClave => {
    let e = claves.get(clave);
    if (!e) {
      e = {
        vistos: [],
        ultimaVista: -Infinity,
        dir: conHisteresis(),
        cerc: conHisteresis(),
        dicho: null,
        ultimoEnCamino: -Infinity,
        caminoAnunciado: false,
      };
      claves.set(clave, e);
    }
    return e;
  };

  return {
    /** Tras un cuadro sin detección: apaga el pitido y pide un obstáculo nuevo en el camino para volver a sonar. No toca la voz. */
    silenciarTono() {
      tono = null;
      sinCamino = CUADROS_SIN_CAMINO;
    },
    decidir(dets, ahoraMs) {
      // Por clave, la detección más cercana sobre el umbral de su clave.
      const mejores = new Map<string, Deteccion>();
      for (const d of dets) {
        if (d.conf < confMinima(d.clase)) continue;
        if (SUPERFICIES.includes(d.clase)) continue; // una superficie no se anuncia ni es obstáculo
        const otra = mejores.get(d.clase);
        mejores.set(d.clase, otra ? masCercana(otra, d) : d);
      }
      for (const clave of mejores.keys()) estado(clave);

      // Confirmación, posición estable, camino y qué es nuevo.
      const vistas = new Map<string, { det: Deteccion; pos: Posicion }>();
      /** Obstáculos en el camino en este cuadro. */
      const enElCamino = new Map<string, Deteccion>();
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

        if (OBSTACULOS_DEL_CAMINO.includes(clave) && enCamino(det.caja) && alto(det.caja) >= ALTO_CAMINO) {
          // En el camino: "<Clave> en el camino." se dice una vez al entrar; no pasa por la cola de lo nuevo.
          if (ahoraMs - e.ultimoEnCamino >= OLVIDO_MS) e.caminoAnunciado = false; // entrada nueva
          e.ultimoEnCamino = ahoraMs;
          enElCamino.set(clave, det);
          cola.delete(clave);
          // Ya dicho: lo dicho sigue su posición, para que al salir del camino no parezca que "se acercó".
          if (e.caminoAnunciado) e.dicho = pos;
          continue;
        }

        const nuevo = e.dicho === null || pos.dir !== e.dicho.dir || RANGO[pos.cerc] < RANGO[e.dicho.cerc];
        if (nuevo) cola.set(clave, ahoraMs); // reemplaza la entrada anterior de la clave
      }

      // Algo tapa la cámara: confirmado en `CONFIRMAR_EN` de los últimos `VENTANA` cuadros.
      tapas.push(tapaLaCamara(dets));
      if (tapas.length > VENTANA) tapas.shift();
      const tapa = tapas.filter(Boolean).length >= CONFIRMAR_EN;
      if (tapa) {
        if (ahoraMs - ultimaTapaEn >= OLVIDO_MS) tapaAnunciada = false; // episodio nuevo
        ultimaTapaEn = ahoraMs;
      }

      // Pitido: el obstáculo del camino más cercano. Un cuadro sin ninguno mantiene el último tono.
      let cercano: Deteccion | null = null;
      for (const d of enElCamino.values()) cercano = cercano ? masCercana(cercano, d) : d;
      if (tapa) {
        sinCamino = 0;
        tono = { pan: 0, intervaloMs: 0 };
      } else if (cercano) {
        sinCamino = 0;
        tono = tonoPara(cercano.caja);
      } else if (++sinCamino >= CUADROS_SIN_CAMINO) {
        tono = null;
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
      if (tapa) {
        // La puerta desapareció porque tapa la cámara, no porque se cruzó.
        armado = false;
        pasoPendienteDesde = null;
      }

      const responder = (frase: string | null, urgente = false): Mensaje => ({ frase, urgente, tono });
      /** Dice algo de una clave a la vista: pasa a ser lo último dicho de ella. */
      const decir = (clave: string, frase: string, urgente: boolean): Mensaje => {
        estado(clave).dicho = vistas.get(clave)!.pos;
        cola.delete(clave);
        ultimaFraseEn = ahoraMs;
        return responder(frase, urgente);
      };
      /** "<Clave> en el camino.": solo esta frase marca la entrada al camino como anunciada. */
      const decirCamino = (clave: string, det: Deteccion): Mensaje => {
        estado(clave).caminoAnunciado = true;
        const urgente = cercania(det.caja) === "cerca";
        if (urgente) {
          ultimaUrgenteEn = ahoraMs;
          altoUltimaUrgente = alto(det.caja);
          claveUltimaUrgente = clave;
        }
        return decir(clave, fraseCamino(clave), urgente);
      };

      // "En el camino" pendiente: el más cercano de los que están en el camino ahora y aún no se anunciaron.
      // Un cuadro sin verlo (o un vaivén en el borde) no lo descarta: sigue pendiente hasta decirlo.
      let camino: { clave: string; det: Deteccion } | null = null;
      for (const [clave, det] of enElCamino) {
        if (estado(clave).caminoAnunciado) continue;
        if (!camino || masCercana(camino.det, det) === det) camino = { clave, det };
      }
      const caminoCerca = camino !== null && cercania(camino.det.caja) === "cerca";

      // Algo tapa la cámara: máxima prioridad, se dice una vez por episodio y se salta el hueco.
      if (tapa && !tapaAnunciada) {
        tapaAnunciada = true;
        ultimaFraseEn = ahoraMs;
        ultimaUrgenteEn = ahoraMs;
        altoUltimaUrgente = 1; // ninguna urgente la corta antes del hueco
        claveUltimaUrgente = "";
        return responder(FRASE_TAPA, true);
      }

      // Prioridad: "algo tapa la cámara" > "en el camino" urgente (cerca) > "Pasaste la puerta." > "en el camino" > cola.
      // Urgente corta la voz y se salta el hueco, salvo que corte a otra urgente reciente de un obstáculo igual o más lejano.
      // La altura de la última urgente es la de ahora si sigue en el camino (puede haberse acercado desde que se dijo).
      const ultimaUrgenteAhora = enElCamino.get(claveUltimaUrgente);
      const altoPrevio = Math.max(altoUltimaUrgente, ultimaUrgenteAhora ? alto(ultimaUrgenteAhora.caja) : 0);
      if (camino && caminoCerca && (ahoraMs - ultimaUrgenteEn >= HUECO_MINIMO_MS || alto(camino.det.caja) > altoPrevio)) {
        return decirCamino(camino.clave, camino.det);
      }

      if (ahoraMs - ultimaFraseEn < HUECO_MINIMO_MS) return responder(null);

      if (camino && caminoCerca) return decirCamino(camino.clave, camino.det);

      if (pasoPendienteDesde !== null) {
        pasoPendienteDesde = null;
        ultimaFraseEn = ahoraMs;
        return responder(FRASE_PASASTE);
      }

      if (camino) return decirCamino(camino.clave, camino.det);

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
      if (elegida) return decir(elegida.clave, fraseObjeto(elegida.clave, elegida.pos.dir, elegida.pos.cerc), false);
      return responder(null);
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
  for (const c of OBSTACULOS_DEL_CAMINO) frases.push(fraseCamino(c));
  frases.push(FRASE_PASASTE, FRASE_TAPA);
  return frases;
}
