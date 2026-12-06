import { expect, test } from "vitest";
import {
  cercania,
  crearGuia,
  direccion,
  enCamino,
  fraseCamino,
  todasLasFrasesPosibles,
  tonoPara,
} from "../../src/guia/orientacion";
import type { Deteccion } from "../../src/guia/tipos";

const caja = (cx: number, alto: number): Deteccion["caja"] => [cx - 0.05, 0.5 - alto / 2, cx + 0.05, 0.5 + alto / 2];
const det = (clase: string, cx: number, alto: number, conf = 0.8): Deteccion => ({ clase, conf, caja: caja(cx, alto) });

/** Corre la guía cuadro a cuadro (cada 250 ms desde `desde`) y devuelve las frases dichas con su tiempo. */
function correr(g: ReturnType<typeof crearGuia>, cuadros: Deteccion[][], desde = 0) {
  return cuadros
    .map((dets, i) => ({ t: desde + i * 250, ...g.decidir(dets, desde + i * 250) }))
    .filter((x) => x.frase !== null)
    .map(({ t, frase, urgente }) => ({ t, frase, urgente }));
}
const frases = (dichas: { frase: string | null }[]) => dichas.map((x) => x.frase);
const veces = <T>(n: number, x: T): T[] => Array(n).fill(x);
const nada: Deteccion[] = [];

test("direccion y cercania", () => {
  expect(direccion(caja(0.2, 0.3))).toBe("a la izquierda");
  expect(direccion(caja(0.5, 0.3))).toBe("al frente");
  expect(direccion(caja(0.8, 0.3))).toBe("a la derecha");
  expect(cercania(caja(0.5, 0.6))).toBe("cerca");
  expect(cercania(caja(0.5, 0.3))).toBe("a unos pasos");
  expect(cercania(caja(0.5, 0.1))).toBe("lejos");
});

test("en el camino: la caja toca la franja central 0,35–0,65", () => {
  expect(enCamino([0.27, 0, 0.37, 0.3])).toBe(true); // a la izquierda, pero su borde entra al centro
  expect(enCamino([0.6, 0, 0.9, 0.3])).toBe(true);
  expect(enCamino([0.1, 0, 0.35, 0.3])).toBe(false);
  expect(enCamino([0.65, 0, 0.9, 0.3])).toBe(false);
});

test("tono: el intervalo baja de 900 a 100 ms con el alto de la caja; sobre 0,75 es continuo", () => {
  expect(tonoPara([0.45, 0, 0.55, 0.2]).intervaloMs).toBe(900);
  expect(tonoPara([0.45, 0, 0.55, 0.475]).intervaloMs).toBe(500);
  expect(tonoPara([0.45, 0, 0.55, 0.75]).intervaloMs).toBe(100);
  expect(tonoPara([0.45, 0, 0.55, 0.76]).intervaloMs).toBe(0);
});

test("tono: paneo suave hacia el lado del objeto", () => {
  expect(tonoPara([0.45, 0, 0.55, 0.3]).pan).toBeCloseTo(0);
  expect(tonoPara([0.55, 0, 0.65, 0.3]).pan).toBeCloseTo(0.12);
  expect(tonoPara([0.3, 0, 0.4, 0.3]).pan).toBeCloseTo(-0.18);
  expect(tonoPara([0.9, 0, 1, 0.3]).pan).toBeCloseTo(0.54);
});

test("frase del camino", () => {
  expect(fraseCamino("silla")).toBe("Silla en el camino.");
});

test("sin elegir objetivo: lo que aparece se dice una vez y no se repite mientras sigue a la vista", () => {
  const dichas = correr(crearGuia(), veces(20, [det("ascensor", 0.8, 0.3)]));
  expect(dichas).toEqual([{ t: 0, frase: "Ascensor a la derecha, a unos pasos.", urgente: false }]);
});

test("un parpadeo de un cuadro no la hace nueva", () => {
  const asc = [det("ascensor", 0.8, 0.3)];
  const dichas = correr(crearGuia(), [asc, asc, nada, asc, asc, ...veces(8, asc)]);
  expect(frases(dichas)).toEqual(["Ascensor a la derecha, a unos pasos."]);
});

test("reaparece tras 2 s o más y se dice de nuevo", () => {
  const asc = [det("ascensor", 0.8, 0.3)];
  const dichas = correr(crearGuia(), [asc, ...veces(8, nada), asc]);
  expect(dichas.map((x) => x.t)).toEqual([0, 2250]);
});

test("cambio de lado: se dice cuando la nueva dirección es estable", () => {
  const frente = [det("puerta", 0.5, 0.3)];
  const derecha = [det("puerta", 0.8, 0.3)];
  const dichas = correr(crearGuia(), [...veces(8, frente), derecha, derecha, derecha]);
  expect(dichas).toEqual([
    { t: 0, frase: "Puerta al frente, a unos pasos.", urgente: false },
    { t: 2250, frase: "Puerta a la derecha, a unos pasos.", urgente: false },
  ]);
});

test("un solo cuadro de otro lado no cuenta como cambio", () => {
  const frente = [det("puerta", 0.5, 0.3)];
  const dichas = correr(crearGuia(), [...veces(8, frente), [det("puerta", 0.8, 0.3)], ...veces(8, frente)]);
  expect(frases(dichas)).toEqual(["Puerta al frente, a unos pasos."]);
});

test("acercarse sí es nuevo; alejarse no", () => {
  const lejos = [det("salida", 0.2, 0.1)];
  const pasos = [det("salida", 0.2, 0.3)];
  const dichas = correr(crearGuia(), [...veces(8, lejos), ...veces(8, pasos), ...veces(8, lejos)]);
  expect(frases(dichas)).toEqual(["Salida a la izquierda, lejos.", "Salida a la izquierda, a unos pasos."]);
});

test("varias de la misma clave: cuenta la más cercana, no la de más confianza", () => {
  const m = crearGuia().decidir([det("puerta", 0.2, 0.1, 0.9), det("puerta", 0.8, 0.3, 0.5)], 0);
  expect(m.frase).toBe("Puerta a la derecha, a unos pasos.");
});

test("cola: una frase cada 1,5 s, primero lo más cercano", () => {
  const escena = [det("ascensor", 0.2, 0.1), det("puerta", 0.5, 0.3), det("salida", 0.8, 0.6)];
  const dichas = correr(crearGuia(), veces(16, escena));
  expect(dichas).toEqual([
    { t: 0, frase: "Salida a la derecha, cerca.", urgente: false },
    { t: 1500, frase: "Puerta al frente, a unos pasos.", urgente: false },
    { t: 3000, frase: "Ascensor a la izquierda, lejos.", urgente: false },
  ]);
});

test("una entrada de la cola se descarta si dejó de verse", () => {
  const g = crearGuia();
  correr(g, [[det("salida", 0.8, 0.6), det("ascensor", 0.2, 0.1)]]);
  const dichas = correr(g, veces(6, [det("salida", 0.8, 0.6)]), 250);
  expect(dichas).toEqual([]);
});

test("se dice lo actual, no lo que había cuando entró a la cola", () => {
  const g = crearGuia();
  correr(g, [[det("salida", 0.8, 0.6), det("ascensor", 0.2, 0.1)]]);
  const dichas = correr(g, veces(6, [det("salida", 0.8, 0.6), det("ascensor", 0.2, 0.3)]), 250);
  expect(frases(dichas)).toEqual(["Ascensor a la izquierda, a unos pasos."]);
});

test("confianza bajo 0,35 (puerta, con umbral propio 0,15): se dice solo si se ve en 2 de 3 cuadros", () => {
  const debil = [det("puerta", 0.2, 0.3, 0.2)];
  const g = crearGuia();
  expect(g.decidir(debil, 0).frase).toBeNull();
  expect(g.decidir(debil, 250).frase).toBe("Puerta a la izquierda, a unos pasos.");
});

test("puerta bajo su umbral propio (0,15) se ignora", () => {
  expect(correr(crearGuia(), veces(8, [det("puerta", 0.2, 0.3, 0.1)]))).toEqual([]);
});

test("el umbral bajo es solo de la puerta: una silla con 0,2 no se dice", () => {
  expect(correr(crearGuia(), veces(8, [det("silla", 0.5, 0.7, 0.2)]))).toEqual([]);
});

test("obstáculo cerca y al frente: urgente, no espera el hueco y se repite cada 3 s", () => {
  const g = crearGuia();
  expect(g.decidir([det("puerta", 0.8, 0.3)], 0).frase).toBe("Puerta a la derecha, a unos pasos.");
  const dichas = correr(g, veces(14, [det("persona", 0.5, 0.8)]), 250);
  expect(dichas).toEqual([
    { t: 250, frase: "Persona al frente, cerca.", urgente: true },
    { t: 3250, frase: "Persona al frente, cerca.", urgente: true },
  ]);
});

test("varios urgentes: el más cercano", () => {
  const m = crearGuia().decidir([det("persona", 0.45, 0.6), det("bicicleta", 0.55, 0.9)], 0);
  expect(m).toEqual({ frase: "Bicicleta al frente, cerca.", urgente: true });
});

test("mientras hay un urgente no se dice nada más", () => {
  const dichas = correr(crearGuia(), veces(10, [det("persona", 0.5, 0.8), det("ascensor", 0.8, 0.3)]));
  expect(frases(dichas)).toEqual(["Persona al frente, cerca."]);
});

test("escalera, banca y obstáculos cerca al frente son urgentes; puerta, ascensor y salida no", () => {
  for (const clase of ["escalera", "banca", "mesa", "mostrador", "macetero", "columna"]) {
    expect(crearGuia().decidir([det(clase, 0.5, 0.7)], 0).urgente).toBe(true);
  }
  for (const clase of ["puerta", "ascensor", "salida"]) {
    const m = crearGuia().decidir([det(clase, 0.5, 0.7)], 0);
    expect(m.urgente).toBe(false);
    expect(m.frase).not.toBeNull();
  }
});

test("un obstáculo al costado se dice como cualquier cosa nueva, sin urgencia", () => {
  const m = crearGuia().decidir([det("persona", 0.1, 0.8)], 0);
  expect(m).toEqual({ frase: "Persona a la izquierda, cerca.", urgente: false });
});

test("nunca da órdenes ni dice 'No veo'", () => {
  const todas = todasLasFrasesPosibles();
  expect(todas.length).toBeGreaterThan(50);
  expect(todas).toContain("Pasaste la puerta.");
  for (const f of todas) {
    expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue)\b/i);
    expect(f).not.toMatch(/^No veo/);
  }
});

const puertaCercaFrente: Deteccion[] = [det("puerta", 0.5, 0.7)];

test("dice 'Pasaste la puerta.' una vez tras tenerla cerca al frente y dejar de verla", () => {
  const dichas = correr(crearGuia(), [puertaCercaFrente, ...veces(12, nada)]);
  expect(dichas[0]).toEqual({ t: 0, frase: "Puerta al frente, cerca.", urgente: false });
  const pasos = dichas.filter((x) => x.frase === "Pasaste la puerta.");
  expect(pasos).toHaveLength(1);
  // 4 cuadros sin puerta (hasta t=1000) y el hueco de 1,5 s desde la última frase: se dice a los 1500 ms.
  expect(pasos[0].t).toBe(1500);
});

test("'Pasaste la puerta.' vale para cualquier puerta, aunque haya otras cosas a la vista", () => {
  const asc = det("ascensor", 0.9, 0.1);
  const dichas = correr(crearGuia(), [[...puertaCercaFrente, asc], ...veces(12, [asc])]);
  expect(frases(dichas)).toContain("Pasaste la puerta.");
});

test("no dice 'Pasaste' si la puerta nunca estuvo cerca al frente", () => {
  const aUnosPasos = [det("puerta", 0.5, 0.3)];
  const dichas = correr(crearGuia(), [aUnosPasos, aUnosPasos, ...veces(12, nada)]);
  expect(frases(dichas)).not.toContain("Pasaste la puerta.");
});

test("no dice 'Pasaste' si deja de verla más de 2 s después de tenerla cerca", () => {
  const lejos = [det("puerta", 0.5, 0.1)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, ...veces(9, lejos), ...veces(12, nada)]);
  expect(frases(dichas)).not.toContain("Pasaste la puerta.");
});

test("si vuelve a ver la puerta mientras 'Pasaste' está pendiente, lo cancela", () => {
  const cuadros = [puertaCercaFrente, nada, nada, nada, nada, puertaCercaFrente, puertaCercaFrente, puertaCercaFrente, nada];
  expect(frases(correr(crearGuia(), cuadros))).not.toContain("Pasaste la puerta.");
});

test("un obstáculo urgente no pierde el 'Pasaste' pendiente: se dice después, dentro de 3 s", () => {
  const silla = [det("silla", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, silla, silla, ...veces(8, nada)]);
  expect(dichas).toContainEqual({ t: 1000, frase: "Silla al frente, cerca.", urgente: true });
  expect(dichas).toContainEqual({ t: 2500, frase: "Pasaste la puerta.", urgente: false });
});

test("'Pasaste' pendiente vence a los 3 s si no se pudo decir", () => {
  const silla = [det("silla", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, ...veces(18, silla), ...veces(8, nada)]);
  expect(frases(dichas)).not.toContain("Pasaste la puerta.");
});

test("cruzando la puerta: 'Pasaste' cuando lleva 4 cuadros sin verla", () => {
  const dichas = correr(crearGuia(), [...veces(11, puertaCercaFrente), ...veces(12, nada)]);
  expect(frases(dichas)).toEqual(["Puerta al frente, cerca.", "Pasaste la puerta."]);
  expect(dichas[1].t).toBe(3500); // desaparece en 2750; 4 cuadros sin puerta → 3500
});
