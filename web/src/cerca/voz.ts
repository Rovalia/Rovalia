// Voz de ElevenLabs para Aúna, a través de la función `voz` de Supabase (la clave de ElevenLabs no llega al navegador).
// Si la función no está desplegada o configurada, se desactiva por esta sesión y Aúna usa la voz del navegador.
// El texto (un mensaje para decir o lo que identificó la cámara) pasa por ElevenLabs; las imágenes nunca salen del teléfono.

import { CLAVE_PUBLICABLE, URL_SUPABASE } from "./config";

// VITE_VOZ_PROXY=si (solo `vite dev`): la voz se pide al mismo servidor de desarrollo, que la pasa a Supabase como
// localhost (vite.config.ts). Así se prueba en el celular por un túnel sin agregar su dominio a VOZ_ORIGENES.
const URL_VOZ =
  import.meta.env.DEV && import.meta.env.VITE_VOZ_PROXY === "si" ? "/voz-dev" : URL_SUPABASE + "/functions/v1/voz";
const ESPERA_MS = 6000;

// VITE_VOZ=navegador apaga ElevenLabs (por ejemplo en la app Android sin conexión).
let disponible = import.meta.env.VITE_VOZ !== "navegador";

let despierta = false;
/** Despierta la función antes de que haga falta (sin texto: responde 405 sin llamar a ElevenLabs). */
export function precalentarVoz(): void {
  if (!disponible || despierta) return;
  despierta = true;
  fetch(URL_VOZ, { method: "GET", headers: { apikey: CLAVE_PUBLICABLE } }).catch(() => undefined);
}

export async function sintetizarVoz({ text, signal }: { text: string; language?: string; signal?: AbortSignal }): Promise<Blob> {
  if (!disponible) throw new Error("voz_no_disponible");
  const senales = [AbortSignal.timeout(ESPERA_MS), ...(signal ? [signal] : [])];
  let respuesta: Response;
  try {
    respuesta = await fetch(URL_VOZ, {
      method: "POST",
      headers: { apikey: CLAVE_PUBLICABLE, "Content-Type": "application/json" },
      body: JSON.stringify({ texto: text }),
      signal: AbortSignal.any(senales),
    });
  } catch (error) {
    // Lenta (la función recién despierta tarda ~8 s): este mensaje va con la voz del navegador, el siguiente reintenta.
    // Sin red o sin CORS: no se vuelve a intentar en esta sesión.
    if (!signal?.aborted && (error as Error)?.name !== "TimeoutError") disponible = false;
    throw error;
  }
  // Sin función (404), sin configurar (503) u origen no permitido (403): no se vuelve a intentar en esta sesión.
  if ([403, 404, 503].includes(respuesta.status)) disponible = false;
  if (!respuesta.ok) throw new Error("voz_fallo");
  const audio = await respuesta.blob();
  return audio.type.startsWith("audio/") ? audio : new Blob([audio], { type: "audio/mpeg" });
}
