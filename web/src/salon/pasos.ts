// Pasos con el celular pegado al pecho: cada paso es un máximo de la aceleración vertical (sin gravedad). Con el
// celular parado es el eje y; en otra posición, quien llama la proyecta sobre la gravedad y la pasa como `vertical`. Umbrales con la grabación real (test/guia/datos/golpes-iphone-20261206.json).

/** Un paso es un máximo de la aceleración vertical filtrada sobre esto (m/s²). */
export const PASO_MIN = 0.3;
/** Entre dos pasos, al menos esto. */
export const ENTRE_PASOS_MIN_MS = 350;
/** Corte del filtro paso bajo: deja el ritmo de los pasos (~2 por segundo) y saca vibraciones. */
export const FILTRO_HZ = 3;
/** Un salto de aceleración así entre dos lecturas es un golpe (golpecitos), no un paso... */
export const SALTO_GOLPE = 3;
/** ...y durante esto después de él no se cuentan pasos. */
export const TRAS_GOLPE_MS = 700;
/** Un paso se confirma si en esto no llega un golpe: la mano que va a golpear también mueve el celular. */
export const CONFIRMAR_MS = 800;

export function crearDetectorPasos() {
  let filtrada: number | null = null;
  let anteriorFiltrada = 0;
  let tAnterior = 0;
  let subiendo = false;
  let ultimoPaso = -Infinity;
  let ultimoGolpe = -Infinity;
  let anterior: [number, number, number] | null = null;
  const pendientes: number[] = [];
  return {
    /**
     * Una lectura (ms y m/s², sin gravedad). `vertical`: la aceleración vertical (por defecto el eje y, vertical con
     * el celular parado); los golpes se miran en x, y, z. Devuelve true si cierra un paso.
     */
    leer(t: number, x: number, y: number, z: number, vertical = y): boolean {
      if (anterior && Math.hypot(x - anterior[0], y - anterior[1], z - anterior[2]) >= SALTO_GOLPE) {
        ultimoGolpe = t;
        pendientes.length = 0; // lo que parecía un paso era la mano acercándose a golpear
      }
      anterior = [x, y, z];
      let confirmado = false;
      if (pendientes.length && t - pendientes[0] >= CONFIRMAR_MS) {
        pendientes.shift();
        confirmado = true;
      }
      if (filtrada === null) {
        filtrada = anteriorFiltrada = vertical;
        tAnterior = t;
        return false;
      }
      const dt = Math.max(1, t - tAnterior) / 1000;
      tAnterior = t;
      filtrada += (1 - Math.exp(-2 * Math.PI * FILTRO_HZ * dt)) * (vertical - filtrada);
      if (filtrada > anteriorFiltrada) subiendo = true;
      else if (subiendo && filtrada < anteriorFiltrada) {
        subiendo = false; // el máximo fue la lectura anterior
        if (anteriorFiltrada >= PASO_MIN && t - ultimoPaso >= ENTRE_PASOS_MIN_MS && t - ultimoGolpe > TRAS_GOLPE_MS) {
          ultimoPaso = t;
          pendientes.push(t);
        }
      }
      anteriorFiltrada = filtrada;
      return confirmado;
    },
  };
}
