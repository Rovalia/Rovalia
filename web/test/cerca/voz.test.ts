import { afterEach, beforeEach, expect, test, vi } from "vitest";

// voz.ts guarda en el módulo si ElevenLabs sigue disponible: cada test importa una copia nueva.
async function cargarVoz() {
  vi.resetModules();
  return import("../../src/cerca/voz");
}

const fetchFalso = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchFalso.mockReset();
  vi.stubGlobal("fetch", fetchFalso);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const audio = (tipo = "audio/mpeg") => new Response(new Blob(["mp3"], { type: tipo }), { status: 200 });

test("Devuelve el audio de la función voz y le manda el texto con la clave publicable", async () => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockResolvedValueOnce(audio());
  const blob = await sintetizarVoz({ text: "Hola" });
  expect(blob.type).toBe("audio/mpeg");
  const [url, init] = fetchFalso.mock.calls[0];
  expect(String(url)).toMatch(/\/functions\/v1\/voz$/);
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ texto: "Hola" });
  expect((init?.headers as Record<string, string>).apikey).toMatch(/^sb_publishable_/);
});

test("Si la respuesta no dice que es audio, la envuelve como audio/mpeg", async () => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockResolvedValueOnce(new Response(new Blob(["mp3"], { type: "application/octet-stream" })));
  const blob = await sintetizarVoz({ text: "Hola" });
  expect(blob.type).toBe("audio/mpeg");
  expect(await blob.text()).toBe("mp3");
});

test.each([403, 404, 503])("Con %i se desactiva por la sesión: no vuelve a llamar a la función", async status => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockResolvedValueOnce(new Response("", { status }));
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("voz_fallo");
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("voz_no_disponible");
  expect(fetchFalso).toHaveBeenCalledTimes(1);
});

test("Un 500 suelto falla pero deja reintentar con el mensaje siguiente", async () => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockResolvedValueOnce(new Response("", { status: 500 })).mockResolvedValueOnce(audio());
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("voz_fallo");
  await expect(sintetizarVoz({ text: "Hola" })).resolves.toBeInstanceOf(Blob);
});

test("Sin red (o sin CORS) se desactiva por la sesión", async () => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("Failed to fetch");
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("voz_no_disponible");
  expect(fetchFalso).toHaveBeenCalledTimes(1);
});

test("Si la función tarda demasiado (TimeoutError), el mensaje siguiente vuelve a intentar", async () => {
  const { sintetizarVoz } = await cargarVoz();
  fetchFalso.mockRejectedValueOnce(new DOMException("lenta", "TimeoutError")).mockResolvedValueOnce(audio());
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("lenta");
  await expect(sintetizarVoz({ text: "Hola" })).resolves.toBeInstanceOf(Blob);
});

test("Si quien llama cancela, no se desactiva", async () => {
  const { sintetizarVoz } = await cargarVoz();
  const cancelar = new AbortController();
  fetchFalso.mockImplementationOnce(async () => {
    cancelar.abort();
    throw new DOMException("cancelada", "AbortError");
  }).mockResolvedValueOnce(audio());
  await expect(sintetizarVoz({ text: "Hola", signal: cancelar.signal })).rejects.toThrow("cancelada");
  await expect(sintetizarVoz({ text: "Hola" })).resolves.toBeInstanceOf(Blob);
});

test("La señal de quien llama llega a fetch", async () => {
  const { sintetizarVoz } = await cargarVoz();
  const cancelar = new AbortController();
  fetchFalso.mockResolvedValueOnce(audio());
  await sintetizarVoz({ text: "Hola", signal: cancelar.signal });
  const senal = fetchFalso.mock.calls[0][1]?.signal;
  expect(senal?.aborted).toBe(false);
  cancelar.abort();
  expect(senal?.aborted).toBe(true);
});

test("VITE_VOZ=navegador apaga ElevenLabs: ni sintetiza ni precalienta", async () => {
  vi.stubEnv("VITE_VOZ", "navegador");
  const { sintetizarVoz, precalentarVoz } = await cargarVoz();
  await expect(sintetizarVoz({ text: "Hola" })).rejects.toThrow("voz_no_disponible");
  precalentarVoz();
  expect(fetchFalso).not.toHaveBeenCalled();
});

test("precalentarVoz despierta la función una sola vez, con GET y sin texto", async () => {
  const { precalentarVoz } = await cargarVoz();
  fetchFalso.mockResolvedValue(new Response("", { status: 405 }));
  precalentarVoz();
  precalentarVoz();
  expect(fetchFalso).toHaveBeenCalledTimes(1);
  expect(fetchFalso.mock.calls[0][1]?.method).toBe("GET");
  expect(fetchFalso.mock.calls[0][1]?.body).toBeUndefined();
});
