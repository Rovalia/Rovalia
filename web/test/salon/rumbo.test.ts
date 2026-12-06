import { expect, test } from "vitest";
import { direccion, lecturaBrujula, normalizar, promedioCircular, rumboDelCelular, rumboTramo } from "../../src/salon/rumbo";

test("normalizar lleva a (−180, 180]", () => {
  expect(normalizar(540)).toBe(180);
  expect(normalizar(-180)).toBe(180);
  expect(normalizar(-190)).toBe(170);
  expect(normalizar(30)).toBe(30);
});

test("rumbo de un tramo: hacia el fondo 0°, +y (a la derecha mirando al fondo) 90°", () => {
  expect(rumboTramo({ x: 0, y: 0 }, { x: 5, y: 0 })).toBe(0);
  expect(rumboTramo({ x: 0, y: 0 }, { x: 0, y: 2 })).toBe(90);
  expect(rumboTramo({ x: 0, y: 0 }, { x: 0, y: -2 })).toBe(-90);
  expect(rumboTramo({ x: 5, y: 0 }, { x: 0, y: 0 })).toBe(180);
});

test("dirección relativa en palabras", () => {
  expect(direccion(0)).toBe("al frente");
  expect(direccion(30)).toBe("al frente");
  expect(direccion(31)).toBe("a tu derecha");
  expect(direccion(-90)).toBe("a tu izquierda");
  expect(direccion(151)).toBe("detrás de ti");
  expect(direccion(-180)).toBe("detrás de ti");
  expect(direccion(270)).toBe("a tu izquierda");
});

test("promedio circular: 359° y 1° dan 0°; sin lecturas, null", () => {
  expect(promedioCircular([359, 1])).toBeCloseTo(0);
  expect(promedioCircular([80, 100])).toBeCloseTo(90);
  expect(promedioCircular([])).toBeNull();
});

test("rumbo del celular parado (cámara al frente): alpha crece girando a la izquierda", () => {
  expect(rumboDelCelular({ alpha: 0, beta: 90, gamma: 0 })).toBeCloseTo(0);
  expect(rumboDelCelular({ alpha: 270, beta: 90, gamma: 0 })).toBeCloseTo(90); // giró a la derecha
  expect(rumboDelCelular({ alpha: 90, beta: 90, gamma: 0 })).toBeCloseTo(-90);
});

test("rumbo del celular plano: manda el borde de arriba", () => {
  expect(rumboDelCelular({ alpha: 0, beta: 0, gamma: 0 })).toBeCloseTo(0);
  expect(rumboDelCelular({ alpha: 270, beta: 0, gamma: 0 })).toBeCloseTo(90);
});

test("rumbo del celular inclinado 45°: sigue la cámara", () => {
  expect(rumboDelCelular({ alpha: 270, beta: 45, gamma: 0 })).toBeCloseTo(90);
});

test("rumbo del celular sin alpha, beta o gamma (o no finitos): null", () => {
  expect(rumboDelCelular({ beta: 90, gamma: 0 })).toBeNull();
  expect(rumboDelCelular({ alpha: null, beta: 90, gamma: 0 })).toBeNull();
  expect(rumboDelCelular({ alpha: NaN, beta: 90, gamma: 0 })).toBeNull();
  expect(rumboDelCelular({ alpha: 0, beta: 90 })).toBeNull();
});

test("lectura de brújula: iOS (webkitCompassHeading), absoluta (360 − alpha) o nada", () => {
  expect(lecturaBrujula({ webkitCompassHeading: 45, alpha: 10 })).toBe(45);
  expect(lecturaBrujula({ alpha: 90, absolute: true })).toBe(270);
  expect(lecturaBrujula({ alpha: 90, absolute: false })).toBeNull();
  expect(lecturaBrujula({ alpha: NaN, absolute: true })).toBeNull();
  expect(lecturaBrujula({})).toBeNull();
});
