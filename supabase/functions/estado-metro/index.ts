// Job estado-metro (cada 5 min, pg_cron + pg_net): lee el estado de la red y las fichas de las
// estaciones del área en metro.cl y hace upsert en estado_metro. Lo que no se pudo leer no se escribe.
import { ESTACIONES, type Fila, ascensoresDeFicha, ascensoresEstacion, codigos, planificar } from "./parsear.ts";

const URL_ESTADO = "https://www.metro.cl/api/estadoRedDetalle.php";
const URL_FICHA = "https://www.metro.cl/el-viaje/estaciones/?estacion=";
const UA = "Mozilla/5.0 (compatible; RovaliaBot/0.1)";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function leer(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const token = req.headers.get("x-cron-token");
  const v = await rest("rpc/cron_token_valido", { method: "POST", body: JSON.stringify({ token }) });
  if (!v.ok || (await v.json()) !== true) return json({ error: "no_autorizado" }, 401);

  const textoEstado = await leer(URL_ESTADO);
  let estadoJson: unknown = null;
  try {
    estadoJson = textoEstado ? JSON.parse(textoEstado) : null;
  } catch {
    estadoJson = null;
  }

  // Una petición por código (URL) por ciclo.
  const todos = [...new Set(ESTACIONES.flatMap(codigos))];
  const fichas = new Map<string, ReturnType<typeof ascensoresDeFicha>>();
  await Promise.all(todos.map(async (c) => {
    const html = await leer(URL_FICHA + encodeURIComponent(c));
    fichas.set(c, html ? ascensoresDeFicha(html) : null);
  }));
  const porEstacion = new Map(ESTACIONES.map((e) => [e, ascensoresEstacion(codigos(e).map((c) => fichas.get(c) ?? null))]));

  const filas = planificar(estadoJson, porEstacion, new Date().toISOString());
  if (filas === null) return json({ actualizadas: 0, error: "estado_ilegible" }, 502);

  // Upsert por grupo de columnas: una fila sin `ascensores` no debe pisar la lista guardada.
  const grupos = new Map<string, Fila[]>();
  for (const f of filas) {
    const k = Object.keys(f).sort().join(",");
    grupos.set(k, [...(grupos.get(k) ?? []), f]);
  }
  for (const [cols, g] of grupos) {
    const r = await rest(`estado_metro?on_conflict=estacion&columns=${cols}`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(g),
    });
    if (!r.ok) return json({ error: "escritura", detalle: await r.text() }, 500);
  }
  const sinFicha = [...porEstacion].filter(([, a]) => a === null).map(([e]) => e);
  return json({ actualizadas: filas.length, sin_ficha: sinFicha });
});
