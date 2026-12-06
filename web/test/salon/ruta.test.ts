import { expect, test, vi } from "vitest";
import { pedirRuta, RECINTO } from "../../src/salon/ruta";

const responde = (cuerpo: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => cuerpo }));

test("pide ruta_recinto con el recinto, origen, destino y perfil, y devuelve la ruta", async () => {
  const ruta = { largo_m: 3, puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 3, y: 0, baliza: null }], avisos: [] };
  const f = responde(ruta);
  expect(await pedirRuta("R1", "A47", "neuro", f)).toEqual({ ruta });
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/rest\/v1\/rpc\/ruta_recinto$/);
  expect(JSON.parse(init.body as string)).toEqual({ recinto: RECINTO, origen: "R1", destino: "A47", perfil: "neuro" });
});

test("cuerpo nulo o JSON ilegible → otro", async () => {
  expect(await pedirRuta("R1", "A47", "normal", responde(null))).toEqual({ error: "otro" });
  const ilegible = vi.fn(async () => ({
    ok: true,
    json: async () => {
      throw new SyntaxError("Unexpected token");
    },
  }));
  expect(await pedirRuta("R1", "A47", "normal", ilegible)).toEqual({ error: "otro" });
});

test("errores del backend, HTTP y de red", async () => {
  expect(await pedirRuta("R1", "A47", "normal", responde({ error: "sin_ruta" }))).toEqual({ error: "sin_ruta" });
  expect(await pedirRuta("R1", "Z9", "normal", responde({ error: "punto_desconocido", codigo: "Z9" }))).toEqual({ error: "punto_desconocido" });
  expect(await pedirRuta("R1", "A47", "normal", responde({ error: "recinto_desconocido" }))).toEqual({ error: "otro" });
  expect(await pedirRuta("R1", "A47", "normal", responde({}, false))).toEqual({ error: "otro" });
  const caida = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  expect(await pedirRuta("R1", "A47", "normal", caida)).toEqual({ error: "red" });
});

test("avisos nulo (Postgres) se normaliza a []", async () => {
  const puntos = [{ x: 0, y: 0, baliza: "R1" }, { x: 3, y: 0, baliza: null }];
  expect(await pedirRuta("R1", "A47", "normal", responde({ largo_m: 3, puntos, avisos: null }))).toEqual({
    ruta: { largo_m: 3, puntos, avisos: [] },
  });
});
