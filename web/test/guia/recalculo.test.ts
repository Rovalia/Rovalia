import { expect, test } from "vitest";
import { aplicarRutaNueva, debeRecalcular } from "../../src/guia/recalculo";

const base = { alejadaDesde: 0, ahora: 10_000, ultimoIntento: -Infinity, enCurso: false, enLinea: true, senalPerdida: false };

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

test("no recalcula con la señal del GPS perdida (la última posición puede ser vieja)", () => {
  expect(debeRecalcular({ ...base, senalPerdida: true })).toBe(false);
});

// La ruta nueva llega hasta 10 s después de pedirla: solo se usa si nada cambió mientras tanto.
const nav = {};
const aplicar = { navAntes: nav, navAhora: nav, alejadaDesde: 0, llegada: false };

test("la ruta nueva se usa si la navegación es la misma y sigue alejada", () => {
  expect(aplicarRutaNueva(aplicar)).toBe(true);
});

test("la ruta nueva se ignora si volvió a la ruta, si llegó, o si la navegación cambió (pausa, otra ruta)", () => {
  expect(aplicarRutaNueva({ ...aplicar, alejadaDesde: null })).toBe(false);
  expect(aplicarRutaNueva({ ...aplicar, llegada: true })).toBe(false);
  expect(aplicarRutaNueva({ ...aplicar, navAhora: {} })).toBe(false);
  expect(aplicarRutaNueva({ ...aplicar, navAhora: null })).toBe(false);
});
