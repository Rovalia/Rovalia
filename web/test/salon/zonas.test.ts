import { expect, test } from "vitest";
import type { RutaSalon } from "../../src/salon/recorrido";
import { encendidas, huella, mismoCamino, pedirZonas, tramoComun, type Zona } from "../../src/salon/zonas";

const z = (codigo: string, activa: boolean, mensaje: string | null = null): Zona => ({ codigo, activa, mensaje });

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

const P = (x: number, y: number, baliza: string | null = null) => ({ x, y, baliza });
const R = (...puntos: ReturnType<typeof P>[]): RutaSalon => ({ largo_m: 0, avisos: [], puntos });
// R1 (0,0) → (4,0) → R2 (8,0) → (8,6) → R6 (14,6): casi todos los puntos sin código, como las rutas reales.
const vieja = R(P(0, 0, "R1"), P(4, 0), P(8, 0, "R2"), P(8, 6), P(14, 6, "R6"));

test("mismoCamino: compara los puntos de lo que quedaba (no solo las balizas)", () => {
  expect(mismoCamino(vieja, 8, R(P(8, 0, "R2"), P(8, 6), P(14, 6, "R6")))).toBe(true);
  expect(mismoCamino(vieja, 0, vieja)).toBe(true);
  // Mismas balizas, otro pasillo entre ellas: es otro camino.
  expect(mismoCamino(vieja, 8, R(P(8, 0, "R2"), P(14, 0), P(14, 6, "R6")))).toBe(false);
  expect(mismoCamino(vieja, 3, vieja)).toBe(false); // a 3 m no hay un punto de la ruta
});

test("tramos de menos de 1 cm no cuentan (como en el recorrido): el punto a `en` metros se encuentra igual", () => {
  const conRepetidos = R(P(0, 0, "R1"), P(0.004, 0), P(0.008, 0), P(8, 0, "R2"), P(8, 6));
  expect(mismoCamino(conRepetidos, 7.992, R(P(8, 0, "R2"), P(8, 6)))).toBe(true);
});

test("tramoComun: cuánto del comienzo de la nueva coincide con la vieja", () => {
  expect(tramoComun(vieja, 0, R(P(0, 0, "R1"), P(4, 0), P(4, 5), P(14, 6, "R6")))).toBe(4);
  expect(tramoComun(vieja, 0, R(P(0, 0, "R1"), P(2, 0), P(2, 5)))).toBe(2); // se separa a mitad del primer tramo
  expect(tramoComun(vieja, 0, R(P(0, 0, "R1"), P(0, 5)))).toBe(0);
  expect(tramoComun(vieja, 8, R(P(8, 0, "R2"), P(8, 6), P(8, 12)))).toBe(6);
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
