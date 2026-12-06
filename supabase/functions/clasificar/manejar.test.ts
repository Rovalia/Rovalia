import { test } from "node:test";
import assert from "node:assert/strict";
import { MODELO } from "./clasificador.ts";
import { PRESUPUESTO_MS, URL_ANTHROPIC, manejar, type Deps, type Lugar } from "./manejar.ts";

const SB = "https://sb.test";
const T0 = Date.parse("2026-12-06T04:00:00Z");

type Rpc = { fn: string; args: Record<string, unknown> };

// fetch falso: RPC de Supabase, API de Anthropic y páginas curadas. `alAnthropic` puede avanzar el reloj.
function crearDeps(op: {
  lugares?: Lugar[];
  clave?: string | undefined;
  tokenOk?: boolean;
  paginas?: Record<string, string>;
  anthropic?: (cuerpo: { messages: { content: string }[] }) => Response;
  guardar?: (args: Record<string, unknown>) => Response;
  alAnthropic?: () => void;
} = {}) {
  let reloj = T0;
  const rpcs: Rpc[] = [];
  const paginasPedidas: string[] = [];
  const prompts: string[] = [];
  const f = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entrada);
    if (url.startsWith(`${SB}/rest/v1/rpc/`)) {
      const fn = url.slice(`${SB}/rest/v1/rpc/`.length);
      const args = JSON.parse(String(init?.body));
      rpcs.push({ fn, args });
      if (fn === "cron_token_valido") return Response.json(op.tokenOk ?? args.token === "bueno");
      if (fn === "textos_a_clasificar") return Response.json(op.lugares ?? []);
      if (fn === "guardar_etiquetas") return op.guardar ? op.guardar(args) : new Response(null, { status: 204 });
      if (fn === "clasificador_marcar_pasada") return new Response(null, { status: 204 });
    }
    if (url === URL_ANTHROPIC) {
      op.alAnthropic?.();
      const cuerpo = JSON.parse(String(init?.body));
      prompts.push(cuerpo.messages[0].content);
      if (op.anthropic) return op.anthropic(cuerpo);
      return Response.json({ content: [{ type: "tool_use", name: "registrar_etiquetas", input: { etiquetas: [] } }] });
    }
    if (op.paginas && url in op.paginas) {
      paginasPedidas.push(url);
      return new Response(op.paginas[url]);
    }
    throw new Error(`fetch inesperado: ${url}`);
  };
  const env: Record<string, string | undefined> = {
    SUPABASE_URL: SB,
    SUPABASE_SERVICE_ROLE_KEY: "service",
    ANTHROPIC_API_KEY: "clave" in op ? op.clave : "sk-test",
  };
  const deps: Deps = { fetch: f as typeof fetch, env: (n) => env[n], ahora: () => reloj };
  return { deps, rpcs, paginasPedidas, prompts, avanzar: (ms: number) => { reloj += ms; } };
}

const peticion = (token = "bueno", cuerpo: unknown = {}, query = "") =>
  new Request(`https://fn.test/clasificar${query}`, {
    method: "POST",
    headers: { "x-cron-token": token, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });

const lugar = (clave: string, extra: Partial<Lugar> = {}): Lugar => ({
  clave, nombre: null, textos: [{ fuente: "osm", texto: "Acceso por rampa lateral" }], fuente_url: null, detalle: null, ...extra,
});

const fns = (rpcs: Rpc[]) => rpcs.map((r) => r.fn);

test("token inválido → 401 sin leer lugares", async () => {
  const { deps, rpcs } = crearDeps();
  const r = await manejar(peticion("malo"), deps);
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: "no_autorizado" });
  assert.deepEqual(fns(rpcs), ["cron_token_valido"]);
});

test("sin ANTHROPIC_API_KEY → {omitido: sin_clave} sin leer lugares", async () => {
  const { deps, rpcs } = crearDeps({ clave: undefined });
  const r = await manejar(peticion(), deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { omitido: "sin_clave" });
  assert.deepEqual(fns(rpcs), ["cron_token_valido"]);
});

test("modo completo por body o por ?completo=1; incremental por defecto", async () => {
  for (const [p, modo] of [
    [peticion("bueno", { completo: true }), "completo"],
    [peticion("bueno", {}, "?completo=1"), "completo"],
    [peticion("bueno", {}), "incremental"],
  ] as const) {
    const { deps, rpcs } = crearDeps();
    const cuerpo = await (await manejar(p, deps)).json();
    assert.equal(cuerpo.modo, modo);
    assert.deepEqual(rpcs.find((r) => r.fn === "textos_a_clasificar")!.args, { completo: modo === "completo" });
  }
});

test("todo procesado sin errores → guarda etiquetas y marca la pasada con la hora de inicio", async () => {
  const { deps, rpcs } = crearDeps({
    lugares: [lugar("a"), lugar("b")],
    anthropic: () => Response.json({ content: [{ type: "tool_use", name: "registrar_etiquetas", input: {
      etiquetas: [{ etiqueta: "rampa", valor: "si", evidencia: "rampa lateral", confianza: 0.9 }],
    } }] }),
  });
  const cuerpo = await (await manejar(peticion(), deps)).json();
  assert.deepEqual(cuerpo, { modo: "incremental", lugares: 2, procesados: 2, etiquetas: 2, errores: 0, terminado: true });
  const guardar = rpcs.filter((r) => r.fn === "guardar_etiquetas");
  assert.equal(guardar.length, 2);
  assert.deepEqual(guardar[0].args.fuentes, ["calificacion", "osm"]);
  assert.equal(guardar[0].args.modelo, MODELO);
  assert.deepEqual(rpcs.at(-1), { fn: "clasificador_marcar_pasada", args: { hasta: new Date(T0).toISOString() } });
});

test("un error (Anthropic o guardar) → no se marca la pasada", async () => {
  for (const op of [
    { anthropic: () => new Response("sobrecargado", { status: 529 }) },
    { guardar: () => new Response("x", { status: 500 }) },
  ]) {
    const { deps, rpcs } = crearDeps({ lugares: [lugar("a"), lugar("b")], ...op });
    const cuerpo = await (await manejar(peticion(), deps)).json();
    assert.equal(cuerpo.procesados, 2);
    assert.equal(cuerpo.errores, 2);
    assert.equal(cuerpo.terminado, false);
    assert.ok(!fns(rpcs).includes("clasificador_marcar_pasada"));
  }
});

test("presupuesto de tiempo agotado → corta el bucle y no marca la pasada", async () => {
  const ctx = crearDeps({ lugares: [lugar("a"), lugar("b"), lugar("c")] });
  // Cada clasificación tarda más de la mitad del presupuesto: tras dos lugares ya se pasó.
  ctx.deps.fetch = ((orig) => (async (u: string | URL | Request, i?: RequestInit) => {
    if (String(u) === URL_ANTHROPIC) ctx.avanzar(PRESUPUESTO_MS / 2 + 1);
    return orig(u, i);
  }) as typeof fetch)(ctx.deps.fetch);
  const cuerpo = await (await manejar(peticion(), ctx.deps)).json();
  assert.equal(cuerpo.lugares, 3);
  assert.equal(cuerpo.procesados, 2);
  assert.equal(cuerpo.errores, 0);
  assert.equal(cuerpo.terminado, false);
  assert.equal(ctx.rpcs.filter((r) => r.fn === "guardar_etiquetas").length, 2);
  assert.ok(!fns(ctx.rpcs).includes("clasificador_marcar_pasada"));
});

test("sin lugares → terminado y se marca la pasada", async () => {
  const { deps, rpcs } = crearDeps({ lugares: [] });
  const cuerpo = await (await manejar(peticion(), deps)).json();
  assert.equal(cuerpo.terminado, true);
  assert.ok(fns(rpcs).includes("clasificador_marcar_pasada"));
});

test("texto curado: con `detalle` no se baja la página; sin él, sí", async () => {
  const URL_P = "https://curados.test/providencia";
  const { deps, paginasPedidas, prompts, rpcs } = crearDeps({
    paginas: { [URL_P]: "<html><body><p>Hay rampa y baño accesible</p></body></html>" },
    lugares: [
      lugar("con-detalle", { textos: [], fuente_url: URL_P, detalle: "  Entrada con rampa.  " }),
      lugar("sin-detalle", { textos: [], fuente_url: URL_P }),
      lugar("solo-detalle", { textos: [], detalle: "Ascensor al andén." }),
    ],
  });
  const cuerpo = await (await manejar(peticion(), deps)).json();
  assert.equal(cuerpo.procesados, 3);
  assert.deepEqual(paginasPedidas, [URL_P]);  // solo para "sin-detalle"
  assert.ok(prompts[0].includes("[curado] Entrada con rampa."));
  assert.ok(!prompts[0].includes("Hay rampa y baño"));
  assert.ok(prompts[1].includes("[curado] Hay rampa y baño accesible"));
  assert.ok(prompts[2].includes("[curado] Ascensor al andén."));
  for (const g of rpcs.filter((r) => r.fn === "guardar_etiquetas")) {
    assert.deepEqual(g.args.fuentes, ["calificacion", "osm", "curado"]);
  }
});

test("página curada ilegible y sin otros textos → se cuenta como procesado pero no se llama al modelo", async () => {
  const { deps, prompts, rpcs } = crearDeps({
    lugares: [lugar("x", { textos: [], fuente_url: "https://caida.test/" })],
  });
  deps.fetch = ((orig) => (async (u: string | URL | Request, i?: RequestInit) =>
    String(u) === "https://caida.test/" ? new Response("", { status: 500 }) : orig(u, i)) as typeof fetch)(deps.fetch);
  const cuerpo = await (await manejar(peticion(), deps)).json();
  assert.deepEqual([cuerpo.procesados, cuerpo.errores, cuerpo.terminado], [1, 0, true]);
  assert.equal(prompts.length, 0);
  assert.ok(!fns(rpcs).includes("guardar_etiquetas"));
});

test("página curada ilegible con comentarios → no se reemplaza la fuente `curado`", async () => {
  const { deps, rpcs } = crearDeps({
    lugares: [lugar("x", { fuente_url: "https://caida.test/" })],
  });
  deps.fetch = ((orig) => (async (u: string | URL | Request, i?: RequestInit) =>
    String(u) === "https://caida.test/" ? Promise.reject(new Error("red")) : orig(u, i)) as typeof fetch)(deps.fetch);
  await manejar(peticion(), deps);
  assert.deepEqual(rpcs.find((r) => r.fn === "guardar_etiquetas")!.args.fuentes, ["calificacion", "osm"]);
});
