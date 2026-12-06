// web/test/guia/posicion.test.ts
import { expect, test } from "vitest";
import { sinPermiso } from "../../src/guia/posicion";

test("sinPermiso: solo el código 1 de la geolocalización", () => {
  expect(sinPermiso({ code: 1 })).toBe(true);
  expect(sinPermiso({ code: 2 })).toBe(false);
  expect(sinPermiso(null)).toBe(false);
});
