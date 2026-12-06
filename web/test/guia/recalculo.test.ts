import { expect, test } from "vitest";
import { debeRecalcular } from "../../src/guia/recalculo";

const base = { alejadaDesde: 0, ahora: 10_000, ultimoIntento: -Infinity, enCurso: false, enLinea: true };

test("recalcula con 10 s alejada, red, nada en curso y sin intentos previos", () => {
  expect(debeRecalcular(base)).toBe(true);
});

test("no recalcula si no está alejada", () => {
  expect(debeRecalcular({ ...base, alejadaDesde: null })).toBe(false);
});

test("no recalcula antes de los 10 s alejada", () => {
  expect(debeRecalcular({ ...base, ahora: 9_999 })).toBe(false);
});

test("no recalcula sin red", () => {
  expect(debeRecalcular({ ...base, enLinea: false })).toBe(false);
});

test("no recalcula con un pedido en curso", () => {
  expect(debeRecalcular({ ...base, enCurso: true })).toBe(false);
});

test("no reintenta antes de 30 s desde el último intento", () => {
  expect(debeRecalcular({ ...base, ahora: 40_000, ultimoIntento: 10_001 })).toBe(false);
  expect(debeRecalcular({ ...base, ahora: 40_000, ultimoIntento: 10_000 })).toBe(true);
});
