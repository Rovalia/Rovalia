// Handler del job estado-metro con dependencias inyectadas (fetch, entorno, reloj), para testearlo
// con node --test sin Deno ni red. index.ts lo conecta con las reales.
import { ESTACIONES, type Fila, ascensoresDeFicha, ascensoresEstacion, codigos, planificar } from "./parsear.ts";

export const URL_ESTADO = "https://www.metro.cl/api/estadoRedDetalle.php";
export const URL_FICHA = "https://www.metro.cl/el-viaje/estaciones/?estacion=";
const UA = "Mozilla/5.0 (compatible; RovaliaBot/0.1)";

export type Deps = {
  fetch: typeof fetch;
  env: { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string };
  ahora: () => Date;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function manejar(req: Request, deps: Deps): Promise<Response> {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY } = deps.env;
  const rest = (path: string, init: RequestInit = {}) =>
    deps.fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });

  const leer = async (url: string): Promise<string | null> => {
    try {
      const r = await deps.fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  };

  // Si la validación del token falla de cualquier forma (red, cuerpo no JSON) → 401, no una
  // excepción sin capturar (500 sin cuerpo), igual que en `clasificar`.
  const token = req.headers.get("x-cron-token");
  const valido = await rest("rpc/cron_token_valido", { method: "POST", body: JSON.stringify({ token }) })
    .then(async (v) => v.ok && (await v.json()) === true)
    .catch(() => false);
  if (!valido) return json({ error: "no_autorizado" }, 401);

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

  const filas = planificar(estadoJson, porEstacion, deps.ahora().toISOString());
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
}
