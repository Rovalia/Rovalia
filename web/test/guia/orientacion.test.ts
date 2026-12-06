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

const puerta = (cx: number, alto = 0.3): Deteccion[] => [{ clase: "puerta", conf: 0.8, caja: caja(cx, alto) }];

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
  const m = g.decidir([...puerta(0.5), { clase: "persona", conf: 0.9, caja: caja(0.5, 0.8) }], 200);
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
  expect(g.decidir(puerta(0.5, 0.3), 0).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.5, 0.6), 3100).frase).toBe("Puerta al frente, a unos pasos.");
  expect(g.decidir(puerta(0.5, 0.6), 4700).frase).toBe("Puerta al frente, cerca.");
});

test("nunca da órdenes de movimiento", () => {
  const frases = todasLasFrasesPosibles();
  expect(frases.length).toBeGreaterThan(50);
  for (const f of frases) expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue)\b/i);
});

test("puerta con confianza baja: se anuncia solo si se ve en 2 de 3 cuadros", () => {
  const g = crearGuia("puerta");
  const debil: Deteccion[] = [{ clase: "puerta", conf: 0.2, caja: caja(0.2, 0.3) }];
  const m1 = g.decidir(debil, 0);
  expect(m1.frase).toBe("No veo la puerta.");
  expect(m1.tono).toBeNull();
  const m2 = g.decidir(debil, 2000);
  expect(m2.frase).toBe("Puerta a la izquierda, a unos pasos.");
  expect(m2.tono).not.toBeNull();
});

test("puerta con confianza alta se anuncia al primer cuadro", () => {
  const m = crearGuia("puerta").decidir([{ clase: "puerta", conf: 0.5, caja: caja(0.2, 0.3) }], 0);
  expect(m.frase).toBe("Puerta a la izquierda, a unos pasos.");
});

test("puerta bajo su umbral propio (0,15) se ignora", () => {
  const g = crearGuia("puerta");
  const muyDebil: Deteccion[] = [{ clase: "puerta", conf: 0.1, caja: caja(0.2, 0.3) }];
  g.decidir(muyDebil, 0);
  expect(g.decidir(muyDebil, 6000).frase).toBe("No veo la puerta.");
});

test("el umbral bajo es solo de la puerta: una silla con 0,2 no es obstáculo", () => {
  const m = crearGuia("ascensor").decidir([{ clase: "silla", conf: 0.2, caja: caja(0.5, 0.7) }], 0);
  expect(m.urgente).toBe(false);
  expect(m.frase).toBe("No veo el ascensor.");
});

test("obstáculos nuevos: mesa, mostrador, macetero y columna cerca al frente", () => {
  for (const clase of ["mesa", "mostrador", "macetero", "columna"]) {
    const m = crearGuia("puerta").decidir([{ clase, conf: 0.8, caja: caja(0.5, 0.7) }], 0);
    expect(m.urgente).toBe(true);
    expect(m.frase).toBe(`${clase[0].toUpperCase()}${clase.slice(1)} al frente, cerca.`);
  }
});

/** Corre la guía cuadro a cuadro (cada 250 ms desde `desde`) y devuelve las frases dichas con su tiempo. */
function correr(g: ReturnType<typeof crearGuia>, cuadros: Deteccion[][], desde = 0) {
  return cuadros
    .map((dets, i) => ({ t: desde + i * 250, frase: g.decidir(dets, desde + i * 250).frase }))
    .filter((x) => x.frase !== null);
}
const puertaCercaFrente: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.7) }];
const nada: Deteccion[] = [];

test("dice 'Pasaste la puerta.' una vez tras tenerla cerca al frente y dejar de verla", () => {
  const g = crearGuia("puerta");
  const dichas = correr(g, [puertaCercaFrente, ...Array(12).fill(nada)]);
  expect(dichas[0]).toEqual({ t: 0, frase: "Puerta al frente, cerca." });
  const pasos = dichas.filter((x) => x.frase === "Pasaste la puerta.");
  expect(pasos).toHaveLength(1);
  // 4 cuadros sin puerta (hasta t=1000) y el hueco de 1,5 s desde la última frase: se dice a los 1500 ms.
  expect(pasos[0].t).toBe(1500);
});

test("después de 'Pasaste la puerta.' no dice 'No veo la puerta.' por 5 s", () => {
  const g = crearGuia("puerta");
  const dichas = correr(g, [puertaCercaFrente, ...Array(30).fill(nada)]);
  const noVeo = dichas.filter((x) => x.frase === "No veo la puerta.");
  expect(noVeo.length).toBeGreaterThan(0);
  expect(noVeo[0].t).toBeGreaterThanOrEqual(1500 + 5000);
});

test("no dice 'Pasaste' si la puerta nunca estuvo cerca al frente", () => {
  const g = crearGuia("puerta");
  const aUnosPasos: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.3) }];
  const dichas = correr(g, [aUnosPasos, aUnosPasos, ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("no dice 'Pasaste' si deja de verla más de 2 s después de tenerla cerca", () => {
  const g = crearGuia("puerta");
  const lejos: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: caja(0.5, 0.1) }];
  // cerca al frente en t=0; después se ve lejos 2,25 s (9 cuadros); recién ahí desaparece.
  const dichas = correr(g, [puertaCercaFrente, ...Array(9).fill(lejos), ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("solo buscando la puerta", () => {
  const g = crearGuia("ascensor");
  const dichas = correr(g, [puertaCercaFrente, ...Array(12).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("'Pasaste la puerta.' está entre las frases posibles", () => {
  expect(todasLasFrasesPosibles()).toContain("Pasaste la puerta.");
});

test("si vuelve a ver la puerta mientras 'Pasaste' está pendiente, lo cancela", () => {
  const g = crearGuia("puerta");
  const cuadros = [puertaCercaFrente, nada, nada, nada, nada, puertaCercaFrente, puertaCercaFrente, puertaCercaFrente, nada];
  const dichas = correr(g, cuadros);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("un obstáculo urgente no pierde el 'Pasaste' pendiente: se dice después, dentro de 3 s", () => {
  const g = crearGuia("puerta");
  const silla: Deteccion[] = [{ clase: "silla", conf: 0.8, caja: caja(0.5, 0.7) }];
  const dichas = correr(g, [puertaCercaFrente, nada, nada, nada, silla, silla, ...Array(8).fill(nada)]);
  expect(dichas).toContainEqual({ t: 1000, frase: "Silla al frente, cerca." });
  expect(dichas).toContainEqual({ t: 2500, frase: "Pasaste la puerta." });
});

test("'Pasaste' pendiente vence a los 3 s si no se pudo decir", () => {
  const g = crearGuia("puerta");
  const silla: Deteccion[] = [{ clase: "silla", conf: 0.8, caja: caja(0.5, 0.7) }];
  // pendiente desde t=1000; la silla sigue al frente más de 3 s, así que "Pasaste" vence.
  const dichas = correr(g, [puertaCercaFrente, nada, nada, nada, ...Array(18).fill(silla), ...Array(8).fill(nada)]);
  expect(dichas.map((x) => x.frase)).not.toContain("Pasaste la puerta.");
});

test("mientras puede estar cruzando la puerta no dice 'No veo la puerta.'", () => {
  const g = crearGuia("puerta");
  const dichas = correr(g, [...Array(11).fill(puertaCercaFrente), ...Array(12).fill(nada)]);
  const frases = dichas.map((x) => x.frase);
  const iPaso = frases.indexOf("Pasaste la puerta.");
  expect(iPaso).toBeGreaterThan(-1);
  expect(frases.slice(0, iPaso)).not.toContain("No veo la puerta.");
  expect(dichas[iPaso].t).toBe(3500); // desaparece en 2750; 4 cuadros sin puerta → pendiente en 3500
});
