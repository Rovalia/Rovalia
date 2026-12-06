// web/test/guia/dobleToque.test.ts
import { expect, test } from "vitest";
import { crearDobleToque, DOBLE_TOQUE_MS, DOBLE_TOQUE_PX, SIN_DEDO_MS } from "../../src/guia/dobleToque";

/** Un toque con el dedo: pointerdown y pointerup en el mismo lugar. Devuelve si fue toque doble. */
function toque(d: ReturnType<typeof crearDobleToque>, t: number, x = 100, y = 100) {
  d.abajo(t);
  return d.arriba(t + 50, x, y);
}

test("dos toques rápidos y cercanos son un toque doble; uno solo no", () => {
  const d = crearDobleToque();
  expect(toque(d, 0)).toBe(false);
  expect(toque(d, 250, 110, 105)).toBe(true);
});

test("lentos o lejos no cuentan", () => {
  const lento = crearDobleToque();
  toque(lento, 0);
  expect(toque(lento, DOBLE_TOQUE_MS + 50)).toBe(false);
  const lejos = crearDobleToque();
  toque(lejos, 0, 100, 100);
  expect(toque(lejos, 200, 100 + DOBLE_TOQUE_PX + 1, 100)).toBe(false);
});

test("el segundo toque de un par lento o lejano puede empezar otro par", () => {
  const d = crearDobleToque();
  toque(d, 0);
  expect(toque(d, 1000)).toBe(false);
  expect(toque(d, 1200)).toBe(true);
});

test("un tercer toque no arma otro toque doble con el segundo", () => {
  const d = crearDobleToque();
  toque(d, 0);
  expect(toque(d, 200)).toBe(true);
  expect(toque(d, 400)).toBe(false);
  expect(toque(d, 600)).toBe(true);
});

test("un click sin pointerdown reciente (lector de pantalla o teclado) cuenta al tiro", () => {
  const d = crearDobleToque();
  expect(d.click(1000)).toBe(true);
  d.abajo(5000);
  expect(d.click(5000 + SIN_DEDO_MS + 1)).toBe(true);
});

test("el click que sigue a un toque con el dedo no cuenta", () => {
  const d = crearDobleToque();
  d.abajo(0);
  d.arriba(50, 100, 100);
  expect(d.click(60)).toBe(false);
});

test("un click con detail 0 (teclado o tecnología de asistencia) cuenta aunque haya un pointerdown reciente", () => {
  const d = crearDobleToque();
  d.abajo(0); // VoiceOver en iOS puede sintetizar eventos de puntero antes del click
  expect(d.click(60, 0)).toBe(true);
});

test("un click de dedo (detail 1) tras un pointerdown reciente no cuenta solo", () => {
  const d = crearDobleToque();
  d.abajo(0);
  expect(d.click(60, 1)).toBe(false);
});
