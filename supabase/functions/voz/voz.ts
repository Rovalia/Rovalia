// Lógica de la función `voz` (texto → audio con ElevenLabs), sin Deno: se prueba con node:test.

export const LARGO_MAXIMO = 400;
export const MODELO = "eleven_flash_v2_5";
export const POR_MINUTO = 20;
/** Tope de toda la instancia (todas las IPs juntas): el Origin se falsifica fácil fuera del navegador. */
export const POR_MINUTO_GLOBAL = 200;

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

/**
 * Orígenes que pueden pedir voz: los de VOZ_ORIGENES (separados por coma; "*.dominio" acepta subdominios https).
 * localhost/127.0.0.1 solo si se listan ahí o si `localhost` es true (VOZ_PERMITIR_LOCALHOST=1, para desarrollo).
 */
export function origenPermitido(origen: string | null, permitidos: string, localhost = false): boolean {
  if (!origen) return false;
  let url: URL;
  try {
    url = new URL(origen);
  } catch {
    return false;
  }
  if (localhost && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return true;
  return permitidos.split(",").map(o => o.trim()).filter(Boolean).some(permitido =>
    permitido.startsWith("*.")
      ? url.protocol === "https:" && url.hostname.endsWith(permitido.slice(1))
      : origen === permitido);
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:.]{2,45}$/i;

/**
 * IP del cliente para el límite. Solo se confía en `cf-connecting-ip`: el proxy de Cloudflare delante de
 * Supabase la reescribe con la IP de la conexión real. `x-forwarded-for` no sirve: el cliente puede mandar la
 * suya y el proxy solo agrega al final. Si falta o no parece una IP, todos esos pedidos comparten un mismo
 * casillero ("desconocida"), así que falsificarla no da pedidos extra.
 */
export function ipDelCliente(cabeceras: { get(nombre: string): string | null }): string {
  const ip = cabeceras.get("cf-connecting-ip")?.trim() ?? "";
  if (IPV4.test(ip) || (ip.includes(":") && IPV6.test(ip))) return ip.toLowerCase();
  return "desconocida";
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

/** Límite por IP más un tope global de la instancia: un pedido pasa solo si cabe en los dos. */
export function limitadorConTope(porIp = POR_MINUTO, global = POR_MINUTO_GLOBAL) {
  const porCliente = limitador(porIp);
  const total = limitador(global);
  return (ip: string, ahora = Date.now()): boolean => porCliente(ip, ahora) && total("*", ahora);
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
