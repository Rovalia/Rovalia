import { expect, test, vi } from "vitest";
import { pedirPlano, pedirRuta, RECINTO } from "../../src/salon/ruta";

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

test("pedirPlano: el centro de cada puesto (para decir de qué lado queda al llegar) y el grafo (para los desvíos)", async () => {
  const cuadro = (x1: number, y1: number, x2: number, y2: number) => ({
    type: "Polygon",
    coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]],
  });
  const f = responde({
    recinto: { margen_zona_m: 0.7 },
    nodos: [{ id: 1, x: 0, y: 0, baliza: "R1" }, { id: 2, x: 3, y: 0, baliza: null }],
    tramos: [{ id: 1, source: 1, target: 2, largo_m: 3 }],
    zonas: [{ codigo: "z", tipo: "accidente", severidad: 1, activa: true, geom: cuadro(1, -1, 2, 1) }],
    puestos: [
      { codigo: "A13", geom: cuadro(18.4, 3.3, 20.2, 4.2), nodo_acceso: 7 },
      { codigo: "A99", geom: null },
      { codigo: null, geom: cuadro(0, 0, 1, 1) },
    ],
  });
  const { puestos, grafo } = await pedirPlano(f);
  expect(grafo).toEqual({
    margen: 0.7,
    nodos: [{ id: 1, x: 0, y: 0, baliza: "R1" }, { id: 2, x: 3, y: 0, baliza: null }],
    tramos: [{ source: 1, target: 2, largo_m: 3 }],
    zonas: [{ codigo: "z", tipo: "accidente", severidad: 1, activa: true, caja: [1, -1, 2, 1] }],
  });
  expect(puestos.size).toBe(1);
  expect(puestos.get("A13")!.x).toBeCloseTo(19.3);
  expect(puestos.get("A13")!.y).toBeCloseTo(3.75);
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/rest\/v1\/rpc\/plano_recinto$/);
  expect(JSON.parse(init.body as string)).toEqual({ recinto: RECINTO });
});

test("pedirPlano: sin red o con un cuerpo raro, ni puestos ni grafo", async () => {
  const caida = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  for (const f of [caida, responde(null), responde({ puestos: "x" }), responde({}, false)]) {
    const plano = await pedirPlano(f);
    expect(plano.puestos.size).toBe(0);
    expect(plano.grafo).toBeNull();
  }
});
