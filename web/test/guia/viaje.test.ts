import { expect, test } from "vitest";
import { leerViaje, rumboDeCamara, suavizar } from "../../src/guia/viaje";

test("leerViaje valida lo que dejó Cerca y descarta lo que no sirve", () => {
  const v = leerViaje(JSON.stringify({
    destino: "Biblioteca", puntoDestino: [-70.6, -33.42], largo_m: 210,
    tramos: [[[-70.6, -33.42], [-70.601, -33.421]], [[500, 1], [-70.6, -33.42]], [[-70.6, -33.42]]],
    peligros: [{ id: 1, punto: [-70.6, -33.42], texto: "Obra o desvío" }, { id: 2, punto: "x", texto: "Malo" }],
  }));
  expect(v?.tramos).toHaveLength(1);
  expect(v?.peligros.map(p => p.id)).toEqual([1]);
  expect(v?.largo_m).toBe(210);
  expect(leerViaje(null)).toBeNull();
  expect(leerViaje("{malo")).toBeNull();
  expect(leerViaje(JSON.stringify({ destino: "X", puntoDestino: [999, 0], tramos: [] }))).toBeNull();
});

test("rumboDeCamara: celular de pie al pecho, la cámara mira hacia donde apunta", () => {
  // alpha 0 y de pie (beta 90): la cámara mira al norte. alpha gira en sentido antihorario.
  expect(rumboDeCamara(0, 90, 0)).toBeCloseTo(0, 5);
  expect(rumboDeCamara(90, 90, 0)).toBeCloseTo(270, 5);
  expect(rumboDeCamara(270, 90, 0)).toBeCloseTo(90, 5);
  // Inclinado hacia adelante (beta 60) sigue apuntando igual.
  expect(rumboDeCamara(0, 60, 0)).toBeCloseTo(0, 5);
  // Acostado sobre la mesa: la cámara mira al suelo, sin rumbo.
  expect(rumboDeCamara(0, 0, 0)).toBeNull();
});

test("suavizar promedia por el camino corto del círculo", () => {
  expect(suavizar(null, 10)).toBe(10);
  expect(suavizar(350, 10, 0.5)).toBeCloseTo(0, 5);
  expect(suavizar(10, 350, 0.5)).toBeCloseTo(0, 5);
});

import { PENDIENTE_MS, turnoDePalabra } from "../../src/guia/viaje";

test("turno de palabra: el obstáculo primero; lo urgente corta; lo demás espera la voz libre y caduca", () => {
  const normal = { frase: "En unos 40 metros, el camino dobla a la derecha.", urgente: false, desde: 0 };
  const urgente = { frase: "Aquí el camino dobla a la derecha.", urgente: true, desde: 0 };
  expect(turnoDePalabra(null, false, false, 0)).toEqual({ decir: null, pendiente: null });
  expect(turnoDePalabra(normal, true, false, 100)).toEqual({ decir: null, pendiente: normal });
  expect(turnoDePalabra(urgente, true, true, 100)).toEqual({ decir: null, pendiente: urgente });
  expect(turnoDePalabra(urgente, false, true, 100)).toEqual({ decir: urgente, pendiente: null });
  expect(turnoDePalabra(normal, false, true, 100)).toEqual({ decir: null, pendiente: normal });
  expect(turnoDePalabra(normal, false, false, 100)).toEqual({ decir: normal, pendiente: null });
  expect(turnoDePalabra(normal, false, false, PENDIENTE_MS + 1)).toEqual({ decir: null, pendiente: null });
});
