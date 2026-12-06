// Edge Function `voz`: Cerca le manda un texto corto y recibe el audio (mp3) hablado por ElevenLabs.
// La clave de ElevenLabs vive solo aquí (secreto ELEVENLABS_API_KEY); el navegador nunca la ve.
// Secretos: ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID y VOZ_ORIGENES (p. ej. "https://rovalia.pages.dev,*.rovalia.pages.dev").
// VOZ_PERMITIR_LOCALHOST=1 acepta además localhost/127.0.0.1 (solo para desarrollo; no ponerlo en producción).
// Se despliega con verify_jwt: false (Cerca llama con la clave publicable); la función valida el origen,
// limita por IP (cf-connecting-ip) y además tiene un tope global por instancia.
// No guarda los textos ni los escribe en los logs.
import { ipDelCliente, leerPedido, limitadorConTope, origenPermitido, peticionElevenLabs } from "./voz.ts";

const CLAVE = Deno.env.get("ELEVENLABS_API_KEY") ?? "";
const VOZ = Deno.env.get("ELEVENLABS_VOICE_ID") ?? "";
const ORIGENES = Deno.env.get("VOZ_ORIGENES") ?? "";
const LOCALHOST = Deno.env.get("VOZ_PERMITIR_LOCALHOST") === "1";
const permitir = limitadorConTope();

function cors(origen: string) {
  return {
    "Access-Control-Allow-Origin": origen,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
    Vary: "Origin",
  };
}

const json = (cuerpo: unknown, status: number, cabeceras: Record<string, string>) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cabeceras, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const origen = req.headers.get("origin");
  if (!origenPermitido(origen, ORIGENES, LOCALHOST)) return json({ error: "origen_no_permitido" }, 403, {});
  const cabeceras = cors(origen!);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cabeceras });
  if (req.method !== "POST") return json({ error: "metodo_invalido" }, 405, cabeceras);
  if (!CLAVE || !VOZ) return json({ error: "voz_no_configurada" }, 503, cabeceras);

  if (!permitir(ipDelCliente(req.headers))) return json({ error: "demasiados_pedidos" }, 429, cabeceras);

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: "texto_invalido" }, 400, cabeceras);
  }
  const pedido = leerPedido(cuerpo);
  if ("error" in pedido) return json(pedido, 400, cabeceras);

  const { url, init } = peticionElevenLabs(pedido.texto, VOZ, CLAVE);
  let respuesta: Response;
  try {
    respuesta = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    return json({ error: "voz_sin_conexion" }, 502, cabeceras);
  }
  if (!respuesta.ok || !respuesta.body) {
    // Solo el código: el detalle de ElevenLabs puede traer el texto pedido.
    console.error("ElevenLabs respondió", respuesta.status);
    return json({ error: "voz_fallo" }, 502, cabeceras);
  }
  return new Response(respuesta.body, {
    headers: { ...cabeceras, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
  });
});
