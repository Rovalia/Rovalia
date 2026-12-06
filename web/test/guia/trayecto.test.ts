// web/test/guia/trayecto.test.ts
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import {
  crearLinea,
  desplazar,
  diferencia,
  distanciaM,
  girosDe,
  proyectar,
  rumboEntre,
  unirTramos,
} from "../../src/guia/trayecto";

// Providencia. p(este, norte) en metros desde O.
const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);

test("desplazar y distanciaM son inversos", () => {
  expect(distanciaM(O, p(30, 40))).toBeCloseTo(50, 6);
});

test("rumboEntre: 0 al norte, 90 al este, 270 al oeste", () => {
  expect(rumboEntre(O, p(0, 10))).toBeCloseTo(0, 6);
  expect(rumboEntre(O, p(10, 0))).toBeCloseTo(90, 6);
  expect(rumboEntre(O, p(-10, 0))).toBeCloseTo(270, 6);
});

test("diferencia: positiva a la derecha, negativa a la izquierda, en (−180, 180]", () => {
  expect(diferencia(350, 10)).toBeCloseTo(20);
  expect(diferencia(10, 350)).toBeCloseTo(-20);
  expect(diferencia(0, 270)).toBeCloseTo(-90);
  expect(diferencia(0, 180)).toBe(180);
});

test("unirTramos da vuelta los tramos que vienen al revés y quita el punto repetido", () => {
  const tramos = [
    [p(0, 50), p(0, 0)],
    [p(0, 100), p(0, 50)],
    [p(0, 100), p(80, 100)],
  ];
  expect(unirTramos(tramos, p(0, 0))).toEqual([p(0, 0), p(0, 50), p(0, 100), p(80, 100)]);
});

test("una esquina a la derecha y una a la izquierda", () => {
  const derecha = girosDe(crearLinea([p(0, 0), p(0, 103), p(84, 103)]));
  expect(derecha).toHaveLength(1);
  expect(derecha[0].lado).toBe("derecha");
  expect(derecha[0].distanciaM).toBeCloseTo(103, 6);

  const izquierda = girosDe(crearLinea([p(0, 0), p(0, 103), p(-84, 103)]));
  expect(izquierda.map((g) => g.lado)).toEqual(["izquierda"]);
});

test("una esquina dibujada con 3 vértices es un solo giro, donde empieza el cambio", () => {
  const giros = girosDe(crearLinea([p(0, 0), p(0, 96), p(2, 99), p(4, 100), p(80, 100)]));
  expect(giros).toHaveLength(1);
  expect(giros[0].lado).toBe("derecha");
  expect(giros[0].distanciaM).toBeCloseTo(96, 6);
});

test("una curva suave de 20° no es giro", () => {
  expect(girosDe(crearLinea([p(0, 0), p(0, 100), p(34.2, 194)]))).toEqual([]);
});

test("proyectar: cuánto se avanzó y a cuántos metros está la ruta", () => {
  const linea = crearLinea([p(0, 0), p(0, 103), p(84, 103)]);
  const r = proyectar(linea, p(3, 50), 0);
  expect(r.distanciaM).toBeCloseTo(50, 3);
  expect(r.alejamientoM).toBeCloseTo(3, 3);
  expect(distanciaM(r.puntoMasCercano, p(0, 50))).toBeLessThan(0.01);
});

test("una ruta de ida y vuelta por la misma vereda no hace saltar la posición", () => {
  const linea = crearLinea([p(0, 0), p(0, 100), p(2, 0)]);
  // De ida, a 30 m: no salta a la vuelta (que pasa a 1,4 m).
  expect(proyectar(linea, p(0, 30), 0).distanciaM).toBeCloseTo(30, 3);
  // De vuelta, ya en 165 m: no salta a la ida.
  expect(Math.abs(proyectar(linea, p(1, 35), 165).distanciaM - 165)).toBeLessThan(1);
});

test("una línea vacía no rompe: sin giros, y proyectar no lanza", () => {
  const vacia = crearLinea([]);
  expect(vacia.largoM).toBe(0);
  expect(girosDe(vacia)).toEqual([]);
  expect(() => proyectar(vacia, [-70.61, -33.425])).not.toThrow();
});
