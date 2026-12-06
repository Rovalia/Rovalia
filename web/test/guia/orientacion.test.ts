import { expect, test } from "vitest";
import { cercania, crearGuia, direccion, todasLasFrasesPosibles } from "../../src/guia/orientacion";
import type { Deteccion } from "../../src/guia/tipos";

const caja = (cx: number, alto: number): Deteccion["caja"] => [cx - 0.05, 0.5 - alto / 2, cx + 0.05, 0.5 + alto / 2];

test("direccion y cercania", () => {
  expect(direccion(caja(0.2, 0.3))).toBe("a la izquierda");
  expect(direccion(caja(0.5, 0.3))).toBe("al frente");
  expect(direccion(caja(0.8, 0.3))).toBe("a la derecha");
  expect(cercania(caja(0.5, 0.6))).toBe("cerca");
  expect(cercania(caja(0.5, 0.3))).toBe("a unos pasos");
  expect(cercania(caja(0.5, 0.1))).toBe("lejos");
});

test("orienta al objetivo con tono paneado", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: caja(0.8, 0.3) }], 0);
  expect(m.frase).toBe("Ascensor a la derecha, a unos pasos.");
  expect(m.tono!.pan).toBeCloseTo(0.6);
  expect(m.tono!.intervaloMs).toBe(600);
});

test("toma la detección del objetivo con mayor confianza", () => {
  const m = crearGuia("puerta").decidir(
    [
      { clase: "puerta", conf: 0.5, caja: caja(0.2, 0.1) },
      { clase: "puerta", conf: 0.9, caja: caja(0.5, 0.6) },
    ],
    0,
  );
  expect(m.frase).toBe("Puerta al frente, cerca.");
  expect(m.tono!.intervaloMs).toBe(300);
});

test("obstáculo cerca al frente gana", () => {
  const m = crearGuia("ascensor").decidir(
    [
      { clase: "ascensor", conf: 0.9, caja: caja(0.5, 0.3) },
      { clase: "persona", conf: 0.7, caja: caja(0.5, 0.7) },
    ],
    0,
  );
  expect(m.frase).toBe("Persona al frente, cerca.");
  expect(m.urgente).toBe(true);
});

test("la frase del objetivo no es urgente", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: caja(0.8, 0.3) }], 0);
  expect(m.urgente).toBe(false);
});

test("muchas personas: una sola frase y la regla de 3 s", () => {
  const g = crearGuia("ascensor");
  const gente: Deteccion[] = [
    { clase: "persona", conf: 0.6, caja: caja(0.45, 0.7) },
    { clase: "persona", conf: 0.9, caja: caja(0.55, 0.8) },
    { clase: "bicicleta", conf: 0.8, caja: caja(0.15, 0.7) },
    { clase: "persona", conf: 0.8, caja: caja(0.85, 0.2) },
  ];
  expect(g.decidir(gente, 0).frase).toBe("Persona al frente, cerca.");
  expect(g.decidir(gente, 1000).frase).toBeNull();
  expect(g.decidir(gente, 2500).frase).toBeNull();
});

test("una banca que no es el objetivo, cerca y al frente, es obstáculo", () => {
  const m = crearGuia("puerta").decidir([{ clase: "banca", conf: 0.8, caja: caja(0.5, 0.6) }], 0);
  expect(m.frase).toBe("Banca al frente, cerca.");
});

test("obstáculo lejos o al costado no gana al objetivo", () => {
  const m = crearGuia("puerta").decidir(
    [
      { clase: "persona", conf: 0.9, caja: caja(0.1, 0.8) },
      { clase: "puerta", conf: 0.6, caja: caja(0.5, 0.3) },
    ],
    0,
  );
  expect(m.frase).toBe("Puerta al frente, a unos pasos.");
});

test("no repite antes de 3 s", () => {
  const g = crearGuia("puerta");
  const d: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.3) }];
  expect(g.decidir(d, 0).frase).not.toBeNull();
  expect(g.decidir(d, 2000).frase).toBeNull();
  expect(g.decidir(d, 3100).frase).not.toBeNull();
});

test("objetivo ausente: 'no veo' cada 5 s, sin adivinar con baja confianza", () => {
  const g = crearGuia("ascensor");
  const baja: Deteccion[] = [{ clase: "ascensor", conf: 0.2, caja: caja(0.5, 0.3) }];
  const m = g.decidir(baja, 0);
  expect(m.frase).toBe("No veo el ascensor.");
  expect(m.tono).toBeNull();
  expect(g.decidir([], 4000).frase).toBeNull();
  expect(g.decidir([], 5100).frase).toBe("No veo el ascensor.");
});

test("artículo según el objetivo", () => {
  expect(crearGuia("puerta").decidir([], 0).frase).toBe("No veo la puerta.");
  expect(crearGuia("escalera").decidir([], 0).frase).toBe("No veo la escalera.");
  expect(crearGuia("banca").decidir([], 0).frase).toBe("No veo la banca.");
  expect(crearGuia("salida").decidir([], 0).frase).toBe("No veo la salida.");
});

test("pan limitado a [-1, 1]", () => {
  const m = crearGuia("banca").decidir([{ clase: "banca", conf: 0.9, caja: [0.9, 0.4, 1.2, 0.5] }], 0);
  expect(m.tono!.pan).toBeLessThanOrEqual(1);
  expect(m.tono!.intervaloMs).toBe(1000);
});

test("nunca da órdenes de movimiento", () => {
  const frases = todasLasFrasesPosibles();
  expect(frases.length).toBeGreaterThan(50);
  for (const f of frases) expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue)\b/i);
});
