import { expect, test } from "vitest";
import { cercania, crearGuia, direccion, todasLasFrasesPosibles } from "../../src/guia/orientacion";
import type { Deteccion } from "../../src/guia/tipos";

// Caja de 0,2 de alto descrita por su borde inferior (dónde toca el suelo): > 0,85 cerca, 0,65–0,85 a unos pasos.
const caja = (cx: number, abajo: number): Deteccion["caja"] => [cx - 0.05, abajo - 0.2, cx + 0.05, abajo];

test("direccion y cercania", () => {
  expect(direccion(caja(0.2, 0.75))).toBe("a la izquierda");
  expect(direccion(caja(0.5, 0.75))).toBe("al frente");
  expect(direccion(caja(0.8, 0.75))).toBe("a la derecha");
  expect(cercania(caja(0.5, 0.9))).toBe("cerca");
  expect(cercania(caja(0.5, 0.75))).toBe("a unos pasos");
  expect(cercania(caja(0.5, 0.5))).toBe("lejos");
});

test("orienta al objetivo con tono paneado", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: caja(0.8, 0.75) }], 0);
  expect(m.frase).toBe("Ascensor a la derecha, a unos pasos.");
  expect(m.tono!.pan).toBeCloseTo(0.6);
  expect(m.tono!.intervaloMs).toBe(600);
});

test("toma la detección del objetivo con mayor confianza", () => {
  const m = crearGuia("puerta").decidir(
    [
      { clase: "puerta", conf: 0.5, caja: caja(0.2, 0.5) },
      { clase: "puerta", conf: 0.9, caja: caja(0.5, 0.9) },
    ],
    0,
  );
  expect(m.frase).toBe("Puerta al frente, cerca.");
  expect(m.tono!.intervaloMs).toBe(300);
});

test("obstáculo cerca al frente gana", () => {
  const m = crearGuia("ascensor").decidir(
    [
      { clase: "ascensor", conf: 0.9, caja: caja(0.5, 0.75) },
      { clase: "persona", conf: 0.7, caja: caja(0.5, 0.9) },
    ],
    0,
  );
  expect(m.frase).toBe("Persona al frente, cerca.");
  expect(m.urgente).toBe(true);
});

test("la frase del objetivo no es urgente", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: caja(0.8, 0.75) }], 0);
  expect(m.urgente).toBe(false);
});

test("muchas personas: una sola frase y la regla de 3 s", () => {
  const g = crearGuia("ascensor");
  const gente: Deteccion[] = [
    { clase: "persona", conf: 0.6, caja: caja(0.45, 0.9) },
    { clase: "persona", conf: 0.9, caja: caja(0.55, 0.95) },
    { clase: "bicicleta", conf: 0.8, caja: caja(0.15, 0.9) },
    { clase: "persona", conf: 0.8, caja: caja(0.85, 0.5) },
  ];
  expect(g.decidir(gente, 0).frase).toBe("Persona al frente, cerca.");
  expect(g.decidir(gente, 1000).frase).toBeNull();
  expect(g.decidir(gente, 2500).frase).toBeNull();
});

test("una banca que no es el objetivo, cerca y al frente, es obstáculo", () => {
  const m = crearGuia("puerta").decidir([{ clase: "banca", conf: 0.8, caja: caja(0.5, 0.9) }], 0);
  expect(m.frase).toBe("Banca al frente, cerca.");
});

test("obstáculo lejos o al costado no gana al objetivo", () => {
  const m = crearGuia("puerta").decidir(
    [
      { clase: "persona", conf: 0.9, caja: caja(0.1, 0.95) },
      { clase: "puerta", conf: 0.6, caja: caja(0.5, 0.75) },
    ],
    0,
  );
  expect(m.frase).toBe("Puerta al frente, a unos pasos.");
});

test("no repite antes de 3 s", () => {
  const g = crearGuia("puerta");
  const d: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.75) }];
  expect(g.decidir(d, 0).frase).not.toBeNull();
  expect(g.decidir(d, 2000).frase).toBeNull();
  expect(g.decidir(d, 3100).frase).not.toBeNull();
});

test("objetivo ausente: 'no veo' cada 5 s, sin adivinar con baja confianza", () => {
  const g = crearGuia("ascensor");
  const baja: Deteccion[] = [{ clase: "ascensor", conf: 0.2, caja: caja(0.5, 0.75) }];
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

const puerta = (cx: number, abajo = 0.75): Deteccion[] => [{ clase: "puerta", conf: 0.8, caja: caja(cx, abajo) }];

test("al menos 1500 ms entre dos frases", () => {
  const g = crearGuia("puerta");
  expect(g.decidir(puerta(0.5), 0).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.8), 500).frase).toBeNull();
  expect(g.decidir(puerta(0.8), 700).frase).toBeNull(); // ya cambió de lado, pero es muy pronto
  expect(g.decidir(puerta(0.8), 1600).frase).toBe("Puerta a la derecha, a unos pasos.");
});

test("las frases urgentes no esperan los 1500 ms", () => {
  const g = crearGuia("puerta");
  expect(g.decidir(puerta(0.5), 0).frase).toBe("Puerta al frente, a unos pasos.");
  const m = g.decidir([...puerta(0.5), { clase: "persona", conf: 0.9, caja: caja(0.5, 0.95) }], 200);
  expect(m.frase).toBe("Persona al frente, cerca.");
  expect(m.urgente).toBe(true);
});

test("histéresis: un solo cuadro no cambia la dirección; dos seguidos sí", () => {
  const g = crearGuia("puerta");
  expect(g.decidir(puerta(0.5), 0).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.8), 2000).frase).toBeNull();
  expect(g.decidir(puerta(0.5), 2200).frase).toBeNull();
  // Un cuadro suelto a la derecha: sigue "al frente" (y ya pasaron 3 s, así que se repite).
  expect(g.decidir(puerta(0.8), 4000).frase).toBe("Puerta al frente, a unos pasos.");
  // Segundo cuadro seguido a la derecha: ahora sí cambia.
  expect(g.decidir(puerta(0.8), 5600).frase).toBe("Puerta a la derecha, a unos pasos.");
});

test("histéresis también en la cercanía", () => {
  const g = crearGuia("puerta");
  expect(g.decidir(puerta(0.5, 0.75), 0).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.5, 0.9), 3100).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.5, 0.9), 4700).frase).toBe("Puerta al frente, cerca.");
});

// Cercanía por dónde toca el suelo el objeto (borde inferior de la caja), no por su altura.
// Celular al pecho (~1,3 m), cámara vertical: una banca a ~1,5 m ocupa poco alto pero llega casi al fondo.
test("una banca baja a un paso es 'cerca' aunque su caja sea baja", () => {
  const banca: Deteccion = { clase: "banca", conf: 0.8, caja: [0.4, 0.8, 0.6, 0.95] };
  const m = crearGuia("puerta").decidir([banca], 0);
  expect(m.frase).toBe("Banca al frente, cerca.");
  expect(m.urgente).toBe(true);
});

test("un poste alto a varios metros no es 'cerca' aunque su caja ocupe casi todo el alto", () => {
  const poste: Deteccion = { clase: "poste", conf: 0.8, caja: [0.47, 0.02, 0.53, 0.6] };
  const m = crearGuia("puerta").decidir([poste], 0);
  expect(m.urgente).toBe(false);
  expect(m.frase).toBe("No veo la puerta.");
});

test("una caja que toca el borde inferior de la imagen es 'cerca', con tono rápido", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "ascensor", conf: 0.8, caja: [0.4, 0.3, 0.6, 1] }], 0);
  expect(m.frase).toBe("Ascensor al frente, cerca.");
  expect(m.tono!.intervaloMs).toBe(300);
});

test("nunca da órdenes de movimiento", () => {
  const frases = todasLasFrasesPosibles();
  expect(frases.length).toBeGreaterThan(50);
  for (const f of frases) expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue)\b/i);
});
