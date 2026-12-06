import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ESTACIONES } from "./parsear.ts";
import { URL_ESTADO, URL_FICHA, manejar, type Deps } from "./manejar.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf-8");
const ESTADO = fx("estadoRedDetalle.json");
const FICHAS: Record<string, string> = { AL: fx("ficha_AL.html"), TB: fx("ficha_TB.html"), TOB: fx("ficha_TB.html") };
const SB = "https://sb.test";
const AHORA = new Date("2026-12-06T12:00:00Z");

type Llamada = { url: string; init?: RequestInit };

// fetch falso: Supabase (token y upserts) + metro.cl (estado y fichas). Cada opción reemplaza una parte.
function crearDeps(op: {
  token?: () => Response | Promise<Response>;
  estado?: () => Response;
  ficha?: (codigo: string) => Response;
  upsert?: (url: string, filas: Record<string, unknown>[]) => Response;
} = {}) {
  const llamadas: Llamada[] = [];
  const upserts: { url: string; filas: Record<string, unknown>[] }[] = [];
  const f = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entrada);
    llamadas.push({ url, init });
    if (url === `${SB}/rest/v1/rpc/cron_token_valido`) {
      if (op.token) return op.token();
      const { token } = JSON.parse(String(init?.body));
      return Response.json(token === "bueno");
    }
    if (url.startsWith(`${SB}/rest/v1/estado_metro?`)) {
      const filas = JSON.parse(String(init?.body));
      upserts.push({ url, filas });
      return op.upsert ? op.upsert(url, filas) : new Response(null, { status: 201 });
    }
    if (url === URL_ESTADO) return op.estado ? op.estado() : new Response(ESTADO);
    if (url.startsWith(URL_FICHA)) {
      const c = decodeURIComponent(url.slice(URL_FICHA.length));
      if (op.ficha) return op.ficha(c);
      return FICHAS[c] ? new Response(FICHAS[c]) : new Response("no", { status: 404 });
    }
    throw new Error(`fetch inesperado: ${url}`);
  };
  const deps: Deps = {
    fetch: f as typeof fetch,
    env: { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: "service" },
    ahora: () => AHORA,
  };
  return { deps, llamadas, upserts };
}

const peticion = (token?: string) =>
  new Request("https://fn.test/estado-metro", { method: "POST", headers: token ? { "x-cron-token": token } : {} });

test("sin x-cron-token o con token inválido → 401 y no se lee metro.cl", async () => {
  for (const token of [undefined, "malo"]) {
    const { deps, llamadas } = crearDeps();
    const r = await manejar(peticion(token), deps);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: "no_autorizado" });
    assert.equal(llamadas.length, 1);
    const init = llamadas[0].init!;
    assert.deepEqual(JSON.parse(String(init.body)), { token: token ?? null });
    assert.equal((init.headers as Record<string, string>).Authorization, "Bearer service");
  }
});

test("validación del token caída (HTTP 500, cuerpo no JSON o red) → 401, no excepción", async () => {
  const casos = [
    () => new Response("error", { status: 500 }),
    () => new Response("<html>no json</html>"),
    () => Promise.reject(new Error("red")),
  ];
  for (const token of casos) {
    const { deps, llamadas } = crearDeps({ token });
    const r = await manejar(peticion("bueno"), deps);
    assert.equal(r.status, 401);
    assert.equal(llamadas.length, 1);
  }
});

test("estado ilegible (HTTP error, JSON roto o red) → 502 estado_ilegible y no se escribe", async () => {
  const casos = [
    () => new Response("caído", { status: 503 }),
    () => new Response("<html>mantención</html>"),
    () => { throw new Error("red"); },
  ];
  for (const estado of casos) {
    const { deps, upserts } = crearDeps({ estado });
    const r = await manejar(peticion("bueno"), deps);
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { actualizadas: 0, error: "estado_ilegible" });
    assert.equal(upserts.length, 0);
  }
});

test("upsert agrupado por columnas: las filas sin ficha no llevan `ascensores`", async () => {
  const { deps, upserts, llamadas } = crearDeps();
  const r = await manejar(peticion("bueno"), deps);
  assert.equal(r.status, 200);
  const cuerpo = await r.json();

  // Una sola petición por código, aunque un código aparezca en varias estaciones.
  const fichasPedidas = llamadas.filter((l) => l.url.startsWith(URL_FICHA)).map((l) => l.url);
  assert.equal(fichasPedidas.length, new Set(fichasPedidas).size);

  const conAsc = upserts.find((u) => u.url.includes("ascensores"))!;
  const sinAsc = upserts.find((u) => !u.url.includes("ascensores"))!;
  assert.ok(conAsc && sinAsc);
  assert.equal(upserts.length, 2);

  // Cada grupo declara exactamente sus columnas y todas sus filas tienen esas claves.
  for (const u of upserts) {
    const cols = new URL(u.url).searchParams.get("columns")!.split(",");
    assert.equal(new URL(u.url).searchParams.get("on_conflict"), "estacion");
    for (const f of u.filas) assert.deepEqual(Object.keys(f).sort(), cols);
  }
  assert.deepEqual(new URL(sinAsc.url).searchParams.get("columns"), "abierta,actualizado_en,estacion");
  assert.deepEqual(conAsc.filas.map((f) => f.estacion).sort(), ["AL", "TB-TOB"]);
  for (const f of conAsc.filas) assert.equal(f.ascensores_actualizado_en, AHORA.toISOString());
  for (const f of sinAsc.filas) {
    assert.equal(f.ascensores, undefined);
    assert.equal(f.actualizado_en, AHORA.toISOString());
  }
  for (const l of llamadas.filter((l) => l.url.includes("/estado_metro?"))) {
    const h = l.init!.headers as Record<string, string>;
    assert.equal(h.Prefer, "resolution=merge-duplicates,return=minimal");
    assert.equal(h.apikey, "service");
  }

  assert.equal(cuerpo.actualizadas, conAsc.filas.length + sinAsc.filas.length);
  // sin_ficha: todas las estaciones salvo las que tienen ficha legible (TB-TOB necesita ambas).
  assert.deepEqual(cuerpo.sin_ficha, ESTACIONES.filter((e) => e !== "AL" && e !== "TB-TOB"));
});

test("combinación con una ficha ilegible queda sin ficha (no se escribe media lista)", async () => {
  const { deps, upserts } = crearDeps({
    ficha: (c) => (c === "TB" ? new Response(FICHAS.TB) : new Response("no", { status: 404 })),
  });
  const cuerpo = await (await manejar(peticion("bueno"), deps)).json();
  assert.ok(cuerpo.sin_ficha.includes("TB-TOB"));
  assert.equal(upserts.length, 1);
  assert.ok(!upserts[0].url.includes("ascensores"));
});

test("fallo de escritura → 500 con el detalle y se corta en el primer grupo", async () => {
  const { deps, upserts } = crearDeps({ upsert: () => new Response("permiso denegado", { status: 403 }) });
  const r = await manejar(peticion("bueno"), deps);
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "escritura", detalle: "permiso denegado" });
  assert.equal(upserts.length, 1);
});
