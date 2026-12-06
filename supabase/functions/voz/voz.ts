// Lógica de la función `voz` (texto → audio con ElevenLabs), sin Deno: se prueba con node:test.

export const LARGO_MAXIMO = 400;
export const MODELO = "eleven_flash_v2_5";
export const POR_MINUTO = 20;

export type Pedido = { texto: string };

/** Valida el cuerpo del pedido. Devuelve el texto limpio o un código de error. */
export function leerPedido(cuerpo: unknown): Pedido | { error: string } {
  const texto = (cuerpo as { texto?: unknown } | null)?.texto;
  if (typeof texto !== "string") return { error: "texto_invalido" };
  const limpio = texto.replace(/\s+/g, " ").trim();
  if (!limpio) return { error: "texto_vacio" };
  if (limpio.length > LARGO_MAXIMO) return { error: "texto_muy_largo" };
  return { texto: limpio };
}

/** Orígenes que pueden pedir voz: los de VOZ_ORIGENES (separados por coma) y localhost para desarrollo. */
export function origenPermitido(origen: string | null, permitidos: string): boolean {
  if (!origen) return false;
  let url: URL;
  try {
    url = new URL(origen);
  } catch {
    return false;
  }
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true;
  return permitidos.split(",").map(o => o.trim()).filter(Boolean).some(permitido =>
    permitido.startsWith("*.")
      ? url.protocol === "https:" && url.hostname.endsWith(permitido.slice(1))
      : origen === permitido);
}

/** Límite simple por IP dentro de una instancia: frena el abuso de la cuota de ElevenLabs, no lo impide del todo. */
export function limitador(porMinuto = POR_MINUTO) {
  const pedidos = new Map<string, number[]>();
  return (ip: string, ahora = Date.now()): boolean => {
    const recientes = (pedidos.get(ip) ?? []).filter(t => ahora - t < 60_000);
    if (recientes.length >= porMinuto) {
      pedidos.set(ip, recientes);
      return false;
    }
    recientes.push(ahora);
    pedidos.set(ip, recientes);
    if (pedidos.size > 5000) pedidos.clear();
    return true;
  };
}

/** Petición a la API de texto a voz de ElevenLabs. */
export function peticionElevenLabs(texto: string, vozId: string, clave: string): { url: string; init: RequestInit } {
  return {
    url: `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vozId)}?output_format=mp3_44100_128`,
    init: {
      method: "POST",
      headers: { "xi-api-key": clave, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: texto, model_id: MODELO, language_code: "es" }),
    },
  };
}
