import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ErrorRovalia, ZONA_ROVALIA } from "../../src/cerca/textos";

// Un cliente de Supabase falso: cada `rpc` devuelve lo que diga `respuestaRpc` (o lanza si es una función que lanza).
type RespuestaRpc = { data?: unknown; error?: { message: string } | null; status?: number };
let respuestaRpc: () => Promise<RespuestaRpc>;
const rpc = vi.fn();
const abortSignal = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    rpc: (...args: unknown[]) => {
      rpc(...args);
      const consulta = {
        abortSignal: (s: AbortSignal) => (abortSignal(s), consulta),
        then: (ok: (r: RespuestaRpc) => unknown, mal: (e: unknown) => unknown) => respuestaRpc().then(ok, mal),
      };
      return consulta;
    },
  })),
}));

// backend.ts recuerda la hora de la última búsqueda de direcciones: cada test importa una copia nueva.
async function cargarBackend() {
  vi.resetModules();
  return import("../../src/cerca/backend");
}

const fetchFalso = vi.fn<typeof fetch>();

beforeEach(() => {
  rpc.mockReset();
  abortSignal.mockReset();
  fetchFalso.mockReset();
  vi.stubGlobal("fetch", fetchFalso);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function codigoDe(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (error) {
    // Con vi.resetModules, textos.ts también se recarga: la clase es otra, pero se llama igual.
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).constructor.name).toBe(ErrorRovalia.name);
    return (error as ErrorRovalia).codigo;
  }
  throw new Error("no lanzó");
}

// ---- rpc: cómo llegan los errores del backend ----

test("Un `raise exception 'codigo'` del backend llega como ErrorRovalia(codigo)", async () => {
  const { estadoMetro } = await cargarBackend();
  respuestaRpc = async () => ({ data: null, error: { message: "fuera_de_zona" }, status: 400 });
  expect(await codigoDe(estadoMetro("Baquedano"))).toBe("fuera_de_zona");
  expect(rpc).toHaveBeenCalledWith("estado_metro_estacion", { estacion: "Baquedano" });
});

test("Un error que no es un código queda como «otro»; con status 0, como «sin_conexion»", async () => {
  const { estadoMetro } = await cargarBackend();
  respuestaRpc = async () => ({ error: { message: "duplicate key value violates unique constraint" }, status: 409 });
  expect(await codigoDe(estadoMetro("Baquedano"))).toBe("otro");
  respuestaRpc = async () => ({ error: { message: "TypeError: Failed to fetch" }, status: 0 });
  expect(await codigoDe(estadoMetro("Baquedano"))).toBe("sin_conexion");
});

test("Si la consulta lanza, es «sin_conexion»; si además se canceló, es «cancelada»", async () => {
  const { estadoMetro } = await cargarBackend();
  respuestaRpc = async () => { throw new TypeError("Failed to fetch"); };
  expect(await codigoDe(estadoMetro("Baquedano"))).toBe("sin_conexion");

  const cancelar = new AbortController();
  respuestaRpc = async () => {
    cancelar.abort();
    throw new DOMException("cancelada", "AbortError");
  };
  expect(await codigoDe(estadoMetro("Baquedano", cancelar.signal))).toBe("cancelada");
  expect(abortSignal).toHaveBeenCalledWith(cancelar.signal);
});

test("Un error que llega después de cancelar es «cancelada», aunque parezca un código", async () => {
  const { estadoMetro } = await cargarBackend();
  const cancelar = new AbortController();
  respuestaRpc = async () => {
    cancelar.abort();
    return { error: { message: "fuera_de_zona" }, status: 400 };
  };
  expect(await codigoDe(estadoMetro("Baquedano", cancelar.signal))).toBe("cancelada");
});

test("Sin señal no se llama a abortSignal y se devuelven los datos tal cual", async () => {
  const { estadoMetro } = await cargarBackend();
  respuestaRpc = async () => ({ data: { estacion: "Baquedano" }, error: null, status: 200 });
  await expect(estadoMetro("Baquedano")).resolves.toEqual({ estacion: "Baquedano" });
  expect(abortSignal).not.toHaveBeenCalled();
});

// ---- safepointCercano ----

test("safepointCercano: un {error} del backend llega como ErrorRovalia", async () => {
  const { safepointCercano } = await cargarBackend();
  respuestaRpc = async () => ({ data: { error: "sin_safepoint" }, error: null, status: 200 });
  expect(await codigoDe(safepointCercano([-70.6, -33.4]))).toBe("sin_safepoint");
  expect(rpc).toHaveBeenCalledWith("safepoint_cercano", { lat: -33.4, lon: -70.6 });
});

test("safepointCercano: sin safepoint en la respuesta es «respuesta_invalida»", async () => {
  const { safepointCercano } = await cargarBackend();
  respuestaRpc = async () => ({ data: { ruta: {} }, error: null, status: 200 });
  expect(await codigoDe(safepointCercano([-70.6, -33.4]))).toBe("respuesta_invalida");
  respuestaRpc = async () => ({ data: null, error: null, status: 200 });
  expect(await codigoDe(safepointCercano([-70.6, -33.4]))).toBe("respuesta_invalida");
});

// ---- buscarDireccion (Nominatim) ----

const nominatimVacio = () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });

test("buscarDireccion arma la URL de Nominatim acotada a la zona de Rovalia", async () => {
  const { buscarDireccion } = await cargarBackend();
  fetchFalso.mockResolvedValueOnce(nominatimVacio());
  await expect(buscarDireccion("Plaza Ñuñoa")).resolves.toEqual([]);
  const url = new URL(String(fetchFalso.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe("https://nominatim.openstreetmap.org/search");
  const { oeste, norte, este, sur } = ZONA_ROVALIA;
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: "Plaza Ñuñoa", format: "jsonv2", limit: "6", countrycodes: "cl", bounded: "1", "accept-language": "es",
    viewbox: `${oeste},${norte},${este},${sur}`,
  });
});

test("buscarDireccion espera para no pasar de una consulta por segundo", async () => {
  vi.useFakeTimers();
  const { buscarDireccion } = await cargarBackend();
  fetchFalso.mockImplementation(async () => nominatimVacio());
  await buscarDireccion("uno");
  expect(fetchFalso).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(300);
  const segunda = buscarDireccion("dos");
  await vi.advanceTimersByTimeAsync(600);
  expect(fetchFalso).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(100);
  await segunda;
  expect(fetchFalso).toHaveBeenCalledTimes(2);

  // Pasado el segundo, la siguiente sale de inmediato.
  await vi.advanceTimersByTimeAsync(1000);
  await buscarDireccion("tres");
  expect(fetchFalso).toHaveBeenCalledTimes(3);
});

test("buscarDireccion cancelada durante la espera no llega a consultar", async () => {
  vi.useFakeTimers();
  const { buscarDireccion } = await cargarBackend();
  fetchFalso.mockImplementation(async () => nominatimVacio());
  await buscarDireccion("uno");
  const cancelar = new AbortController();
  const segunda = codigoDe(buscarDireccion("dos", cancelar.signal));
  cancelar.abort();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await segunda).toBe("cancelada");
  expect(fetchFalso).toHaveBeenCalledTimes(1);
});

test("buscarDireccion: sin red o con un error HTTP es «sin_conexion»", async () => {
  const { buscarDireccion } = await cargarBackend();
  fetchFalso.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  expect(await codigoDe(buscarDireccion("uno"))).toBe("sin_conexion");

  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(1000);
  fetchFalso.mockResolvedValueOnce(new Response("", { status: 429 }));
  expect(await codigoDe(buscarDireccion("dos"))).toBe("sin_conexion");
});
