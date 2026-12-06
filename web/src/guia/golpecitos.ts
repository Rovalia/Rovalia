// Dos golpecitos en la parte de atrás del celular piden escuchar: la persona lo lleva pegado al pecho, con la cámara
// hacia adelante, y no mira la pantalla. Se detectan con el acelerómetro (`devicemotion`).
// Umbrales medidos con una grabación real (test/guia/datos/golpes-iphone-20261206.json, captura-golpes.html):
// caminando, el salto mayor entre dos lecturas fue 3,3 m/s²; cada golpecito, 4,5 a 12,5 m/s²; los dos golpes de un
// doble, a 200–300 ms. Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §2.2

/** Un salto de aceleración entre dos lecturas seguidas desde el que algo puede ser un golpe (m/s²). */
export const SALTO_MIN = 3;
/** El primer golpe tiene que ser claro: por encima de lo que dan los pasos. */
export const PRIMER_GOLPE_MIN = 4.5;
/** El segundo puede ser algo más suave (a menudo lo es). */
export const SEGUNDO_GOLPE_MIN = 3.5;
/** Entre el inicio de un golpe y el del otro. Más juntos es el rebote del mismo golpe. */
export const ENTRE_GOLPES_MIN_MS = 120;
export const ENTRE_GOLPES_MAX_MS = 500;
/** Un golpe es breve; un movimiento más largo (acomodar el celular) no cuenta. */
export const GOLPE_MAX_MS = 150;
/** Saltos a menos de esto son parte del mismo golpe. */
const JUNTAR_MS = 60;
/** Tras un golpecito doble, otro golpe no arma un segundo doble hasta pasado esto. */
export const PAUSA_TRAS_DOBLE_MS = 800;

type Golpe = { t: number; fin: number; max: number };

export function crearDetectorGolpes() {
  let anterior: [number, number, number] | null = null;
  let golpe: Golpe | null = null;
  let primero: Golpe | null = null;
  let bloqueadoHasta = -Infinity;

  /** Un golpe terminó. Devuelve true si cierra un golpecito doble. */
  function cerrar(g: Golpe): boolean {
    if (g.fin - g.t > GOLPE_MAX_MS) {
      primero = null; // un movimiento largo, no un golpe
      return false;
    }
    if (primero && g.t - primero.t >= ENTRE_GOLPES_MIN_MS && g.t - primero.t <= ENTRE_GOLPES_MAX_MS && g.max >= SEGUNDO_GOLPE_MIN) {
      primero = null;
      bloqueadoHasta = g.t + PAUSA_TRAS_DOBLE_MS;
      return true;
    }
    if (g.max >= PRIMER_GOLPE_MIN && g.t > bloqueadoHasta) primero = g;
    return false;
  }

  return {
    /** Una lectura (ms y m/s²). Devuelve true en la lectura en que se completa un golpecito doble. */
    leer(t: number, x: number, y: number, z: number): boolean {
      let doble = false;
      if (anterior) {
        const salto = Math.hypot(x - anterior[0], y - anterior[1], z - anterior[2]);
        if (salto >= SALTO_MIN) {
          if (golpe && t - golpe.fin <= JUNTAR_MS) {
            golpe.fin = t;
            golpe.max = Math.max(golpe.max, salto);
          } else {
            if (golpe) doble = cerrar(golpe);
            golpe = { t, fin: t, max: salto };
          }
        } else if (golpe && t - golpe.fin > JUNTAR_MS) {
          doble = cerrar(golpe);
          golpe = null;
        }
        if (primero && t - primero.t > ENTRE_GOLPES_MAX_MS) primero = null;
      }
      anterior = [x, y, z];
      return doble;
    },
  };
}

type Oyente = (e: unknown) => void;
type Movimiento = {
  acceleration?: Eje | null;
  accelerationIncludingGravity?: Eje | null;
  /** Entre lecturas: ms según el estándar; Safari lo da en segundos. */
  interval?: number | null;
  timeStamp?: number;
};
type Eje = { x: number | null; y: number | null; z: number | null };
export type EntornoGolpes = {
  ventana: { addEventListener(tipo: "devicemotion", f: Oyente): void; removeEventListener(tipo: "devicemotion", f: Oyente): void };
  ahora: () => number;
  /** iOS: `DeviceMotionEvent.requestPermission` (solo dentro de un toque). Sin él no hace falta permiso. */
  permiso: (() => Promise<string>) | undefined;
};
export type SensorGolpes = {
  /** Avisa cada golpecito doble. Devuelve cómo dejar de escuchar. */
  vigilar(alDoble: () => void): () => void;
  /** Llamar dentro de un toque (iOS). Si se concede, empieza a escuchar lo que se esté vigilando. Devuelve si hay permiso. */
  pedirPermiso(): Promise<boolean>;
};

/** El intervalo entre lecturas en ms (Safari lo da en segundos); 60 por segundo si no viene. */
export function intervaloMs(interval: number | null | undefined): number {
  if (!interval || !Number.isFinite(interval) || interval <= 0) return 1000 / 60;
  return interval < 1 ? interval * 1000 : interval;
}

/**
 * La hora de cada lectura. Con la cámara encendida, el modelo ocupa el hilo principal y las lecturas se atienden en
 * ráfagas, casi en el mismo instante: con la hora de atención, dos golpes a 250 ms parecerían simultáneos. Cada lectura
 * va al menos un intervalo después de la anterior; tras una pausa real, la hora vuelve a ser la del evento.
 */
export function crearRelojLecturas() {
  let ultima = -Infinity;
  return (marcaMs: number, intervalo: number) => (ultima = Math.max(marcaMs, ultima + intervalo));
}

export function entornoNavegador(): EntornoGolpes {
  const DM = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  return {
    ventana: window as unknown as EntornoGolpes["ventana"],
    ahora: () => performance.now(),
    permiso: DM?.requestPermission ? () => DM.requestPermission!() : undefined,
  };
}

export function sensorGolpes(entorno: EntornoGolpes = entornoNavegador()): SensorGolpes {
  let permitido = entorno.permiso === undefined;
  let alDoble: (() => void) | null = null;
  let escuchando = false;
  const detector = crearDetectorGolpes();
  const reloj = crearRelojLecturas();

  const oyente: Oyente = (e) => {
    const m = e as Movimiento;
    // Sin gravedad si el celular la da; si no, con gravedad (los saltos entre lecturas son los mismos).
    const a = m.acceleration?.x != null ? m.acceleration : m.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const t = reloj(m.timeStamp ?? entorno.ahora(), intervaloMs(m.interval));
    if (detector.leer(t, a.x, a.y, a.z)) alDoble?.();
  };
  const empezar = () => {
    if (escuchando || !permitido || !alDoble) return;
    escuchando = true;
    entorno.ventana.addEventListener("devicemotion", oyente);
  };

  return {
    vigilar(f) {
      alDoble = f;
      empezar();
      return () => {
        alDoble = null;
        if (escuchando) entorno.ventana.removeEventListener("devicemotion", oyente);
        escuchando = false;
      };
    },
    async pedirPermiso() {
      if (permitido || !entorno.permiso) return permitido;
      try {
        permitido = (await entorno.permiso()) === "granted";
      } catch {
        permitido = false;
      }
      empezar();
      return permitido;
    },
  };
}
