// Golpecitos del visor del campus: el mismo detector que guia/golpecitos.ts (un golpe claro y otro a 120–500 ms), pero
// afuera se camina más rápido y con el celular en la mano, y dos pisadas fuertes pueden parecer un golpecito doble.
// Por eso (con los mismos umbrales, que la grabación real confirma) un doble no cuenta si hubo un paso justo antes del primer golpe
// (quien golpea el celular se detiene o va muy despacio). guia/golpecitos.ts no cambia: lo usan el salón y la guía.
import { crearRelojLecturas, intervaloMs } from "../guia/golpecitos";

export const SALTO_MIN = 3;
export const PRIMER_GOLPE_MIN = 4.5;
export const SEGUNDO_GOLPE_MIN = 3.5;
export const ENTRE_GOLPES_MIN_MS = 120;
export const ENTRE_GOLPES_MAX_MS = 500;
export const GOLPE_MAX_MS = 150;
const JUNTAR_MS = 60;
export const PAUSA_TRAS_DOBLE_MS = 800;
/**
 * Caminando hay un paso cada ~0,5 s: con `PASOS_CAMINANDO` o más pasos en este lapso antes del primer golpe, era
 * caminar, no golpear. Uno solo no basta: quieto, el detector de pasos a veces marca uno al levantar la mano para golpear.
 */
export const SIN_PASOS_ANTES_MS = 1200;
export const PASOS_CAMINANDO = 2;

type Golpe = { t: number; fin: number; max: number };
export type Doble = { primero: Golpe; segundo: Golpe };

export function crearDetectorGolpesCampus() {
  let anterior: [number, number, number] | null = null;
  let golpe: Golpe | null = null;
  let primero: Golpe | null = null;
  let bloqueadoHasta = -Infinity;

  function cerrar(g: Golpe): Doble | null {
    if (g.fin - g.t > GOLPE_MAX_MS) {
      primero = null;
      return null;
    }
    if (primero && g.t - primero.t >= ENTRE_GOLPES_MIN_MS && g.t - primero.t <= ENTRE_GOLPES_MAX_MS && g.max >= SEGUNDO_GOLPE_MIN) {
      const doble = { primero, segundo: g };
      primero = null;
      bloqueadoHasta = g.t + PAUSA_TRAS_DOBLE_MS;
      return doble;
    }
    if (g.max >= PRIMER_GOLPE_MIN && g.t > bloqueadoHasta) primero = g;
    return null;
  }

  return {
    /** Una lectura (ms y m/s²). Devuelve el doble en la lectura en que se completa, o null. */
    leer(t: number, x: number, y: number, z: number): Doble | null {
      let doble: Doble | null = null;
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

type Eje = { x: number | null; y: number | null; z: number | null };

/**
 * Vigila `devicemotion` (el permiso lo pide el visor, junto con el de los pasos). `pasosEntre(desde, hasta)`: cuántos
 * pasos marcó el detector en ese lapso (misma hora que las lecturas: `timeStamp` del evento).
 */
export function vigilarGolpesCampus(o: {
  alDoble: () => void;
  pasosEntre: (desde: number, hasta: number) => number;
  registrar: (texto: string) => void;
}): () => void {
  const detector = crearDetectorGolpesCampus();
  const reloj = crearRelojLecturas();
  const oyente = (e: Event) => {
    const m = e as DeviceMotionEvent;
    const a: Eje | null = m.acceleration?.x != null ? m.acceleration : m.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const t = reloj(m.timeStamp, intervaloMs(m.interval));
    const doble = detector.leer(t, a.x, a.y, a.z);
    if (!doble) return;
    const fuerza = `${doble.primero.max.toFixed(1)}/${doble.segundo.max.toFixed(1)} m/s², ${Math.round(doble.segundo.t - doble.primero.t)} ms`;
    // El primer golpe puede contarse también como paso: se mira hasta un poco antes de él.
    if (o.pasosEntre(doble.primero.t - SIN_PASOS_ANTES_MS, doble.primero.t - 40) >= PASOS_CAMINANDO) {
      o.registrar(`golpes: doble ignorado, caminando (${fuerza})`);
      return;
    }
    o.registrar(`golpes: doble (${fuerza})`);
    o.alDoble();
  };
  addEventListener("devicemotion", oyente);
  return () => removeEventListener("devicemotion", oyente);
}
