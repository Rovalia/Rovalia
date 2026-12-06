// Cuándo un obstáculo del camino pasa de aviso a bloqueo (spec §5 nonies). Puro: entra, cuadro a cuadro, si la cámara
// ve un obstáculo del camino cerca; sale qué hacer.

/** Sin verlo cerca más de esto, el acercamiento terminó (menos es un parpadeo de la detección). */
export const ALTO_OLVIDO_MS = 1000;
/** Cerca todo este tiempo con una ruta en curso: el camino está bloqueado. */
export const BLOQUEO_MS = 2500;
/** Tras un bloqueo no hay otro en este tiempo (la persona se está dando vuelta y la cámara todavía lo ve). */
export const BLOQUEO_PAUSA_MS = 8000;

export function crearVigia() {
  let cercaDesde: number | null = null;
  let ultimaCerca = -Infinity;
  let ultimoBloqueo = -Infinity;
  return {
    /**
     * Un cuadro de la cámara a la hora `ahora` (ms). "alto": el obstáculo acaba de quedar cerca (una vez por
     * acercamiento). "bloqueado": sigue cerca hace `BLOQUEO_MS` y hay una ruta que cambiar.
     */
    ver(cerca: boolean, ahora: number, conRuta: boolean): "alto" | "bloqueado" | null {
      if (ahora - ultimaCerca > ALTO_OLVIDO_MS) cercaDesde = null;
      if (!cerca) return null;
      ultimaCerca = ahora;
      if (cercaDesde === null) {
        cercaDesde = ahora;
        return "alto";
      }
      if (conRuta && ahora - cercaDesde >= BLOQUEO_MS && ahora - ultimoBloqueo >= BLOQUEO_PAUSA_MS) {
        ultimoBloqueo = ahora;
        cercaDesde = ahora;
        return "bloqueado";
      }
      return null;
    },
    /** Dentro de la pausa tras un bloqueo: la persona se aleja del obstáculo, no lo está rodeando. */
    enPausa: (ahora: number) => ahora - ultimoBloqueo < BLOQUEO_PAUSA_MS,
  };
}

type P = { x: number; y: number };
/** La cámara ve «cerca» a un metro o más: con el próximo punto de la ruta a esto o menos, el obstáculo está pasado él. */
export const SALIDA_ADELANTE_M = 0.75;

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
