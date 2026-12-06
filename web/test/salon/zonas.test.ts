import { expect, test } from "vitest";
import type { RutaSalon } from "../../src/salon/recorrido";
import { encendidas, huella, mismoCamino, pedirZonas, type Zona } from "../../src/salon/zonas";

const z = (codigo: string, activa: boolean, mensaje: string | null = null): Zona => ({ codigo, activa, mensaje });
const ruta = (...balizas: (string | null)[]): RutaSalon => ({
  largo_m: 10,
  avisos: [],
  puntos: balizas.map((baliza, i) => ({ x: i, y: 0, baliza })),
});

test("huella: solo las activas, en orden", () => {
  expect(huella([z("congestion-a31", true), z("accidente-a10", true), z("congestion-a2", false)])).toBe(
    "accidente-a10,congestion-a31",
  );
  expect(huella([z("accidente-a10", false)])).toBe("");
});

test("encendidas: las que se prendieron desde la última lectura", () => {
  const antes = [z("accidente-a10", false), z("congestion-a31", true)];
  const ahora = [z("accidente-a10", true, "Hay un accidente en el pasillo. La ruta lo rodea."), z("congestion-a31", true)];
  expect(encendidas(antes, ahora).map((x) => x.codigo)).toEqual(["accidente-a10"]);
  expect(encendidas(ahora, antes)).toEqual([]);
});

test("mismoCamino: compara lo que quedaba de la ruta vieja con la nueva", () => {
  const vieja = ruta("R1", null, "R2", "R4", null, "R6");
  expect(mismoCamino(vieja, "R2", ruta("R2", "R4", null, "R6"))).toBe(true);
  expect(mismoCamino(vieja, "R2", ruta("R2", "R3", "R5", "R6"))).toBe(false);
  expect(mismoCamino(vieja, "R9", ruta("R9", "R6"))).toBe(false); // desde un punto que la vieja no tenía
});

test("pedirZonas: lee las dinámicas del salón; null si falla", async () => {
  let url = "";
  const ok = await pedirZonas(async (u) => {
    url = u;
    return { ok: true, json: async () => [z("accidente-a10", true), { codigo: 3 }] };
  });
  expect(url).toContain("recinto_id=eq.auditorio-demo");
  expect(url).toContain("dinamica=eq.true");
  expect(ok).toEqual([z("accidente-a10", true)]);
  expect(await pedirZonas(async () => ({ ok: false, json: async () => [] }))).toBeNull();
  expect(
    await pedirZonas(async () => {
      throw new Error("sin red");
    }),
  ).toBeNull();
});
