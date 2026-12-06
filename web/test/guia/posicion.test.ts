// web/test/guia/posicion.test.ts
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import { crearRumboMarcha, escucharBrujula, sinPermiso } from "../../src/guia/posicion";
import { desplazar } from "../../src/guia/trayecto";

const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);

test("rumbo de marcha: el del GPS si va a más de 0,5 m/s", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), 120, 1.2, 5, 0)).toBe(120);
});

test("rumbo de marcha: sin rumbo del GPS, sale de dos lecturas a más de 5 m", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), null, null, 5, 0)).toBeNull();
  expect(rumbo(p(0, 3), null, null, 5, 1000)).toBeNull(); // 3 m: muy poco
  expect(rumbo(p(0, 6), null, 0.2, 5, 2000)).toBeCloseTo(0, 3);
  expect(rumbo(p(0, 7), null, null, 5, 3000)).toBeCloseTo(0, 3); // sigue vigente
  expect(rumbo(p(0, 7), null, null, 5, 12_500)).toBeNull(); // más de 10 s sin moverse
});

test("rumbo de marcha: una lectura imprecisa no da rumbo", () => {
  const rumbo = crearRumboMarcha();
  expect(rumbo(p(0, 0), 90, 1.5, 40, 0)).toBeNull();
});

test("brújula: Android (absoluta) e iOS; una lectura no absoluta se ignora", () => {
  const objetivo = new EventTarget();
  const brujula = escucharBrujula(objetivo);
  expect(brujula.leer()).toBeNull();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { absolute: false, alpha: 30 }));
  expect(brujula.leer()).toBeNull();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"), { absolute: true, alpha: 90 }));
  expect(brujula.leer()).toBe(270);
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { webkitCompassHeading: 45 }));
  expect(brujula.leer()).toBe(45);
  brujula.detener();
  objetivo.dispatchEvent(Object.assign(new Event("deviceorientation"), { webkitCompassHeading: 10 }));
  expect(brujula.leer()).toBe(45);
});

test("sinPermiso: solo el código 1 de la geolocalización", () => {
  expect(sinPermiso({ code: 1 })).toBe(true);
  expect(sinPermiso({ code: 2 })).toBe(false);
  expect(sinPermiso(null)).toBe(false);
});
