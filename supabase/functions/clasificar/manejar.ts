// Handler de `clasificar` con dependencias inyectadas (fetch, entorno, reloj), para testearlo con
// node --test sin Deno ni red. index.ts lo conecta con las reales.
import { MODELO, cuerpoPeticion, entradaDeRespuesta, parsearSalida, textoCurado, textoPlano, type Texto } from "./clasificador.ts";

const USER_AGENT = "Mozilla/5.0 (compatible; RovaliaBot/0.1)";
export const PRESUPUESTO_MS = 120_000;
export const URL_ANTHROPIC = "https://api.anthropic.com/v1/messages";

export type Lugar = { clave: string; nombre: string | null; textos: Texto[]; fuente_url: string | null; detalle: string | null };

export type Deps = {
  fetch: typeof fetch;
  /** Lee una variable de entorno (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY). */
  env: (nombre: string) => string | undefined;
  /** Milisegundos desde epoch (Date.now en producción). */
  ahora: () => number;
};

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

export async function manejar(req: Request, deps: Deps): Promise<Response> {
  const URL_SB = deps.env("SUPABASE_URL")!;
  const SERVICE = deps.env("SUPABASE_SERVICE_ROLE_KEY")!;

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const r = await deps.fetch(`${URL_SB}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
    const texto = await r.text();
    return texto ? JSON.parse(texto) : null;
  };

  const textoDeUrl = async (url: string): Promise<string | null> => {
    try {
      const r = await deps.fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) return null;
      return textoPlano((await r.text()).slice(0, 500_000)) || null;
    } catch {
      return null;
    }
  };

  const clasificar = async (clave_api: string, textos: Texto[], nombre: string | null) => {
    const r = await deps.fetch(URL_ANTHROPIC, {
      method: "POST",
      headers: { "x-api-key": clave_api, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(cuerpoPeticion(textos, nombre)),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`anthropic: HTTP ${r.status}`);
    return parsearSalida(entradaDeRespuesta(await r.json()), textos);
  };

  if (await rpc("cron_token_valido", { token: req.headers.get("x-cron-token") }).catch(() => false) !== true) {
    return json({ error: "no_autorizado" }, 401);
  }
  const claveApi = deps.env("ANTHROPIC_API_KEY");
  if (!claveApi) return json({ omitido: "sin_clave" });

  const cuerpo = await req.json().catch(() => ({}));
  const completo = new URL(req.url).searchParams.get("completo") === "1" || cuerpo?.completo === true;
  const t0 = deps.ahora();
  const inicio = new Date(t0).toISOString();
  const lugares: Lugar[] = await rpc("textos_a_clasificar", { completo });

  let procesados = 0, etiquetas = 0, errores = 0;
  for (const l of lugares) {
    if (deps.ahora() - t0 > PRESUPUESTO_MS) break;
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
}
