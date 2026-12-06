// Edge Function `clasificar`: la disparan pg_cron + pg_net (header x-cron-token).
// Incremental cada 15 min (lugares con comentarios nuevos); completo de noche ({"completo": true}).
import { MODELO, cuerpoPeticion, entradaDeRespuesta, parsearSalida, textoCurado, textoPlano, type Texto } from "./clasificador.ts";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const USER_AGENT = "Mozilla/5.0 (compatible; RovaliaBot/0.1)";
const PRESUPUESTO_MS = 120_000;

type Lugar = { clave: string; nombre: string | null; textos: Texto[]; fuente_url: string | null; detalle: string | null };

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${URL_SB}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
  const texto = await r.text();
  return texto ? JSON.parse(texto) : null;
}

async function textoDeUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    return textoPlano((await r.text()).slice(0, 500_000)) || null;
  } catch {
    return null;
  }
}

async function clasificar(clave_api: string, textos: Texto[], nombre: string | null) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": clave_api, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(cuerpoPeticion(textos, nombre)),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`anthropic: HTTP ${r.status}`);
  return parsearSalida(entradaDeRespuesta(await r.json()), textos);
}

Deno.serve(async (req) => {
  if (await rpc("cron_token_valido", { token: req.headers.get("x-cron-token") }).catch(() => false) !== true) {
    return json({ error: "no_autorizado" }, 401);
  }
  const claveApi = Deno.env.get("ANTHROPIC_API_KEY");
  if (!claveApi) return json({ omitido: "sin_clave" });

  const cuerpo = await req.json().catch(() => ({}));
  const completo = new URL(req.url).searchParams.get("completo") === "1" || cuerpo?.completo === true;
  const inicio = new Date().toISOString();
  const t0 = Date.now();
  const lugares: Lugar[] = await rpc("textos_a_clasificar", { completo });

  let procesados = 0, etiquetas = 0, errores = 0;
  for (const l of lugares) {
    if (Date.now() - t0 > PRESUPUESTO_MS) break;
    const textos = [...l.textos];
    if (l.fuente_url || l.detalle) {
      // Con detalle propio no se baja la página (puede describir varios lugares).
      const t = textoCurado(l.detalle, l.detalle ? null : l.fuente_url ? await textoDeUrl(l.fuente_url) : null);
      if (t) textos.push({ fuente: "curado", texto: t });
    }
    procesados++;
    if (textos.length === 0) continue;
    try {
      const resultado = await clasificar(claveApi, textos, l.nombre);
      // Se reemplazan calificacion y osm siempre (si un comentario se ocultó, su etiqueta cae);
      // curado solo si hay detalle o se pudo bajar la página (si no, quedan las de la última vez).
      const fuentes = ["calificacion", "osm", ...(textos.some((t) => t.fuente === "curado") ? ["curado"] : [])];
      await rpc("guardar_etiquetas", { clave: l.clave, fuentes, etiquetas: resultado, modelo: MODELO });
      etiquetas += resultado.length;
    } catch (e) {
      errores++;
      console.error(l.clave, String(e));
    }
  }

  // Solo se avanza la marca si se pasó por todos sin errores; si no, la próxima pasada reintenta
  // (reemplazar etiquetas es idempotente) y el job nocturno cubre lo que falte.
  const terminado = procesados === lugares.length && errores === 0;
  if (terminado) await rpc("clasificador_marcar_pasada", { hasta: inicio });
  return json({ modo: completo ? "completo" : "incremental", lugares: lugares.length, procesados, etiquetas, errores, terminado });
});
