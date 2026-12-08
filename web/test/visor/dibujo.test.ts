import { expect, test } from "vitest";
import { aLienzo, ajusteContain, comoDecir, etiqueta, tipoDeteccion } from "../../src/visor/dibujo";
import type { Deteccion } from "../../src/guia/tipos";

const det = (clase: string, caja: Deteccion["caja"], conf = 0.8): Deteccion => ({ clase, conf, caja });

test("un video más ancho que el lienzo queda con franjas arriba y abajo", () => {
  const a = ajusteContain(1280, 720, 400, 400);
  expect(a.escala).toBeCloseTo(400 / 1280);
  expect(a.ancho).toBeCloseTo(400);
  expect(a.alto).toBeCloseTo(225);
  expect(a.x0).toBeCloseTo(0);
  expect(a.y0).toBeCloseTo(87.5);
});

test("un video más alto que el lienzo queda con franjas a los lados", () => {
  const a = ajusteContain(720, 1280, 400, 400);
  expect(a.alto).toBeCloseTo(400);
  expect(a.ancho).toBeCloseTo(225);
  expect(a.x0).toBeCloseTo(87.5);
  expect(a.y0).toBeCloseTo(0);
});

test("sin tamaño de video (todavía no carga) no dibuja nada", () => {
  expect(ajusteContain(0, 0, 400, 400)).toEqual({ escala: 0, x0: 0, y0: 0, ancho: 0, alto: 0 });
});

test("la caja normalizada se lleva a píxeles del lienzo, sumando el margen", () => {
  const a = ajusteContain(1280, 720, 400, 400);
  const [x, y, w, h] = aLienzo([0.25, 0, 0.75, 1], a);
  expect(x).toBeCloseTo(100);
  expect(y).toBeCloseTo(87.5);
  expect(w).toBeCloseTo(200);
  expect(h).toBeCloseTo(225);
});

test("un obstáculo grande al centro es del camino; al costado o chico, no", () => {
  expect(tipoDeteccion(det("silla", [0.4, 0.3, 0.6, 0.9]))).toBe("camino");
  expect(tipoDeteccion(det("silla", [0.0, 0.3, 0.2, 0.9]))).toBe("otro");
  expect(tipoDeteccion(det("silla", [0.4, 0.5, 0.6, 0.55]))).toBe("otro");
});

test("puertas, escaleras y demás lugares son «lugar» si no están en el camino", () => {
  expect(tipoDeteccion(det("puerta", [0.4, 0.1, 0.6, 0.9]))).toBe("lugar");
  expect(tipoDeteccion(det("ascensor", [0.0, 0.1, 0.2, 0.9]))).toBe("lugar");
  // La escalera también es obstáculo del camino: al centro y cerca, pita.
  expect(tipoDeteccion(det("escalera", [0.4, 0.3, 0.6, 0.9]))).toBe("camino");
});

test("la etiqueta lleva la clase y la confianza en porcentaje", () => {
  expect(etiqueta(det("persona", [0, 0, 1, 1], 0.634))).toBe("persona 63%");
});

test("lo urgente se dice siempre; lo demás solo con la voz libre", () => {
  const tono = null;
  expect(comoDecir({ frase: null, urgente: false, tono }, false)).toBeNull();
  expect(comoDecir({ frase: "Silla en el camino.", urgente: true, tono }, true)).toBe("urgente");
  expect(comoDecir({ frase: "Puerta a la derecha, lejos.", urgente: false, tono }, false)).toBe("ahora");
  expect(comoDecir({ frase: "Puerta a la derecha, lejos.", urgente: false, tono }, true)).toBeNull();
});
