// Cuándo un obstáculo del camino pasa de aviso a bloqueo (spec §5 nonies y undecies). Puro: entra, cuadro a cuadro, si
// la cámara ve un obstáculo del camino cerca (caja de más de medio cuadro) o al frente (caja de 0,3 o más); sale qué
// hacer. Una silla nunca llega a «cerca»: con el celular en el pecho, al acercarse se sale del cuadro por abajo.

/** Sin verlo cerca más de esto, el acercamiento terminó (menos es un parpadeo de la detección). */
export const ALTO_OLVIDO_MS = 1000;
/** Al frente todo este tiempo con una ruta en curso: el camino está bloqueado (a 2,5 m, caminando, no queda más). */
export const BLOQUEO_MS = 1500;
/** Tras un bloqueo no hay otro en este tiempo (la persona se está dando vuelta y la cámara todavía lo ve). */
export const BLOQUEO_PAUSA_MS = 8000;

export function crearVigia() {
  let cercaDesde: number | null = null;
  let ultimaCerca = -Infinity;
  let frenteDesde: number | null = null;
  let ultimoFrente = -Infinity;
  let ultimoBloqueo = -Infinity;
  return {
    /**
     * Un cuadro de la cámara a la hora `ahora` (ms). "alto": el obstáculo acaba de quedar cerca (una vez por
     * acercamiento). "bloqueado": está al frente (`alFrente`; cerca también cuenta) hace `BLOQUEO_MS` y hay una ruta
     * que cambiar.
     */
    ver(cerca: boolean, ahora: number, conRuta: boolean, alFrente = cerca): "alto" | "bloqueado" | null {
      if (ahora - ultimaCerca > ALTO_OLVIDO_MS) cercaDesde = null;
      if (ahora - ultimoFrente > ALTO_OLVIDO_MS) frenteDesde = null;
      let alto = false;
      if (cerca) {
        ultimaCerca = ahora;
        if (cercaDesde === null) {
          cercaDesde = ahora;
          alto = true;
        }
      }
      if (cerca || alFrente) {
        ultimoFrente = ahora;
        frenteDesde ??= ahora;
        if (conRuta && ahora - frenteDesde >= BLOQUEO_MS && ahora - ultimoBloqueo >= BLOQUEO_PAUSA_MS) {
          ultimoBloqueo = ahora;
          frenteDesde = ahora;
          return "bloqueado";
        }
      }
      return alto ? "alto" : null;
    },
    /** Dentro de la pausa tras un bloqueo: la persona se aleja del obstáculo, no lo está rodeando. */
    enPausa: (ahora: number) => ahora - ultimoBloqueo < BLOQUEO_PAUSA_MS,
  };
}

type P = { x: number; y: number };
/** La cámara ve al frente a unos 2 m o más: con el próximo punto de la ruta a esto o menos, el obstáculo está pasado él. */
export const SALIDA_ADELANTE_M = 1.5;

/**
 * Qué tramos de la ruta cierra un obstáculo y por qué puntos puede salir la persona. `pos`: dónde va y entre qué puntos;
 * `frente`: el tramo que queda al alcance de la cámara. Si es otro tramo y el próximo punto está muy cerca, se puede
 * seguir hasta él y doblar; si no, el obstáculo puede estar antes: se cierran los dos y se sale hacia atrás.
 */
export function cierre<T extends P>(
  pos: { punto: P; desde: T; hasta: T },
  frente: { desde: T; hasta: T },
): { cerrados: [T, T][]; salidas: T[] } {
  const elMismo = frente.desde === pos.desde && frente.hasta === pos.hasta;
  if (elMismo) return { cerrados: [[pos.desde, pos.hasta]], salidas: [pos.desde] };
  if (Math.hypot(pos.hasta.x - pos.punto.x, pos.hasta.y - pos.punto.y) <= SALIDA_ADELANTE_M)
    return { cerrados: [[frente.desde, frente.hasta]], salidas: [pos.desde, pos.hasta] };
  return { cerrados: [[pos.desde, pos.hasta], [frente.desde, frente.hasta]], salidas: [pos.desde] };
}
