// Qué hacer cuando la detección de la cámara falla varias veces seguidas.
// Sin ruta, la cámara es la guía: se avisa que no funciona. Con ruta, la guía sigue por GPS: se apaga la cámara.

export const AVISO_FALLA = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
export const AVISO_CAMARA_SIN_FUNCIONAR = "La cámara no está funcionando. Sigo con el GPS.";
export const FALLOS_PARA_AVISAR = 3;
export const AVISO_FALLA_CADA_MS = 10_000;

export function queHacerAnteFalla(e: {
  conRuta: boolean;
  fallosSeguidos: number;
  ahora: number;
  ultimoAviso: number;
}): "nada" | "avisar" | "apagar" {
  if (e.fallosSeguidos < FALLOS_PARA_AVISAR) return "nada";
  if (e.conRuta) return "apagar";
  return e.ahora - e.ultimoAviso >= AVISO_FALLA_CADA_MS ? "avisar" : "nada";
}
