// Lógica pura del visor de video: dónde dibujar cada caja sobre el video, de qué color y qué decir. Sin DOM.
import { ALTO_CAMINO, enCamino, OBSTACULOS_DEL_CAMINO } from "../guia/orientacion";
import { OBJETIVOS, type Deteccion, type Mensaje } from "../guia/tipos";

/** Cómo cabe el cuadro del video (`object-fit: contain`) en el lienzo: escala y margen. */
export type Ajuste = { escala: number; x0: number; y0: number; ancho: number; alto: number };

/** El video de `vw`×`vh` dentro de un lienzo de `cw`×`ch`, sin recortar ni deformar (como `object-fit: contain`). */
export function ajusteContain(vw: number, vh: number, cw: number, ch: number): Ajuste {
  if (!(vw > 0 && vh > 0 && cw > 0 && ch > 0)) return { escala: 0, x0: 0, y0: 0, ancho: 0, alto: 0 };
  const escala = Math.min(cw / vw, ch / vh);
  const ancho = vw * escala;
  const alto = vh * escala;
  return { escala, x0: (cw - ancho) / 2, y0: (ch - alto) / 2, ancho, alto };
}

/** Una caja normalizada (0..1 del cuadro) en píxeles del lienzo: x, y, ancho, alto. */
export function aLienzo(caja: Deteccion["caja"], a: Ajuste): [number, number, number, number] {
  const [x1, y1, x2, y2] = caja;
  return [a.x0 + x1 * a.ancho, a.y0 + y1 * a.alto, (x2 - x1) * a.ancho, (y2 - y1) * a.alto];
}

/**
 * `camino`: un obstáculo en la franja central y a unos pasos o menos (lo que hace pitar). `lugar`: lo que la guía
 * describe como destino (puerta, escalera, ascensor, banca, salida). `otro`: el resto.
 */
export type Tipo = "camino" | "lugar" | "otro";

export function tipoDeteccion(d: Deteccion): Tipo {
  const alto = d.caja[3] - d.caja[1];
  if (OBSTACULOS_DEL_CAMINO.includes(d.clase) && enCamino(d.caja) && alto >= ALTO_CAMINO) return "camino";
  if ((OBJETIVOS as readonly string[]).includes(d.clase)) return "lugar";
  return "otro";
}

export const COLORES: Readonly<Record<Tipo, string>> = { camino: "#ff3b30", lugar: "#34c759", otro: "#ffd400" };

export const etiqueta = (d: Deteccion) => `${d.clase} ${Math.round(d.conf * 100)}%`;

/**
 * Qué hacer con la frase de un cuadro. Lo urgente corta lo que suena. Lo demás se dice solo si la voz está libre: sin
 * ruta no hay nada que repetir, y encolar descripciones haría que la guía hable de cosas que ya pasaron.
 */
export function comoDecir(m: Mensaje, vozOcupada: boolean): "urgente" | "ahora" | null {
  if (!m.frase) return null;
  if (m.urgente) return "urgente";
  return vozOcupada ? null : "ahora";
}
