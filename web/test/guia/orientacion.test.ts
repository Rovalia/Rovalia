import { expect, test } from "vitest";
import {
  cercania,
  crearGuia,
  direccion,
  enCamino,
  fraseCamino,
  todasLasFrasesPosibles,
  tapaLaCamara,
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
/** Corre la guía cuadro a cuadro y devuelve el tono de cada cuadro. */
const tonos = (g: ReturnType<typeof crearGuia>, cuadros: Deteccion[][]) =>
  cuadros.map((dets, i) => g.decidir(dets, i * 250).tono);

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

test("pita solo por obstáculos del camino desde 'a unos pasos'; no a los lados, ni lejos, ni por puertas", () => {
  const tono = (d: Deteccion) => crearGuia().decidir([d], 0).tono;
  expect(tono(det("silla", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("escalera", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("banca", 0.5, 0.3))).not.toBeNull();
  expect(tono(det("silla", 0.15, 0.6))).toBeNull(); // a un lado
  expect(tono(det("silla", 0.5, 0.1))).toBeNull(); // lejos
  for (const clase of ["puerta", "ascensor", "salida"]) expect(tono(det(clase, 0.5, 0.6))).toBeNull();
});

test("el pitido se acelera al acercarse y sobre 0,75 es continuo", () => {
  const g = crearGuia();
  const intervalos = [0.25, 0.35, 0.5, 0.65, 0.8].map((h, i) => g.decidir([det("silla", 0.5, h)], i * 250).tono?.intervaloMs);
  for (let i = 1; i < 4; i++) expect(intervalos[i]!).toBeLessThan(intervalos[i - 1]!);
  expect(intervalos[4]).toBe(0);
});

test("con varios en el camino, el pitido sigue al más cercano y suena hacia su lado", () => {
  const t = crearGuia().decidir([det("silla", 0.45, 0.3), det("persona", 0.6, 0.6)], 0).tono;
  expect(t?.intervaloMs).toBe(tonoPara(caja(0.6, 0.6)).intervaloMs);
  expect(t?.pan).toBeGreaterThan(0);
});

test("una silla a la izquierda cuyo borde entra al centro está en el camino", () => {
  const m = crearGuia().decidir([det("silla", 0.32, 0.3)], 0);
  expect(m.frase).toBe("Silla en el camino.");
  expect(m.tono?.pan).toBeLessThan(0);
});

test("un cuadro sin el obstáculo no apaga el pitido; dos sí", () => {
  const t = tonos(crearGuia(), [[det("silla", 0.5, 0.4)], nada, nada]);
  expect(t[0]).not.toBeNull();
  expect(t[1]).toEqual(t[0]);
  expect(t[2]).toBeNull();
});

test("'en el camino' se dice una vez y no se repite mientras sigue en el camino", () => {
  const dichas = correr(crearGuia(), veces(20, [det("silla", 0.5, 0.3)]));
  expect(dichas).toEqual([{ t: 0, frase: "Silla en el camino.", urgente: false }]);
});

test("al acercarse por el camino no se anuncia de nuevo: el pitido lleva la distancia", () => {
  const dichas = correr(crearGuia(), [
    ...veces(8, [det("silla", 0.5, 0.1)]),
    ...veces(8, [det("silla", 0.5, 0.3)]),
    ...veces(8, [det("silla", 0.5, 0.6)]),
  ]);
  expect(dichas).toEqual([
    { t: 0, frase: "Silla al frente, lejos.", urgente: false },
    { t: 2000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("cerca, 'en el camino' es urgente: corta la voz y no espera el hueco", () => {
  const g = crearGuia();
  expect(g.decidir([det("puerta", 0.8, 0.3)], 0).frase).toBe("Puerta a la derecha, a unos pasos.");
  expect(g.decidir([det("persona", 0.5, 0.8)], 250)).toMatchObject({ frase: "Persona en el camino.", urgente: true });
});

test("un parpadeo no lo repite; tras 2 s sin verlo se dice otra vez", () => {
  const silla = [det("silla", 0.5, 0.3)];
  expect(frases(correr(crearGuia(), [silla, nada, ...veces(6, silla)]))).toEqual(["Silla en el camino."]);
  expect(correr(crearGuia(), [silla, ...veces(8, nada), silla]).map((x) => x.t)).toEqual([0, 2250]);
});

test("si sale del camino hacia un lado se describe como lo nuevo, y al volver tras 2 s se dice otra vez", () => {
  const centro = [det("silla", 0.5, 0.3)];
  const izquierda = [det("silla", 0.15, 0.3)];
  const dichas = correr(crearGuia(), [centro, ...veces(9, izquierda), ...veces(4, centro)]);
  expect(dichas).toEqual([
    { t: 0, frase: "Silla en el camino.", urgente: false },
    { t: 1500, frase: "Silla a la izquierda, a unos pasos.", urgente: false },
    { t: 3000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("dos obstáculos entran al camino a la vez: primero el más cercano", () => {
  const dichas = correr(crearGuia(), veces(8, [det("silla", 0.45, 0.3), det("mesa", 0.55, 0.4)]));
  expect(dichas.map((x) => [x.t, x.frase])).toEqual([
    [0, "Mesa en el camino."],
    [1500, "Silla en el camino."],
  ]);
});

test("'en el camino' va antes que la cola de lo nuevo", () => {
  const dichas = correr(crearGuia(), veces(8, [det("ascensor", 0.85, 0.3), det("silla", 0.5, 0.3)]));
  expect(frases(dichas)).toEqual(["Silla en el camino.", "Ascensor a la derecha, a unos pasos."]);
});

test("tras decir el obstáculo del camino, sigue lo nuevo", () => {
  const dichas = correr(crearGuia(), veces(10, [det("persona", 0.5, 0.8), det("ascensor", 0.8, 0.3)]));
  expect(dichas).toEqual([
    { t: 0, frase: "Persona en el camino.", urgente: true },
    { t: 1500, frase: "Ascensor a la derecha, a unos pasos.", urgente: false },
  ]);
});

test("escalera, banca y obstáculos cerca en el camino son urgentes; puerta, ascensor y salida no", () => {
  for (const clase of ["escalera", "banca", "mesa", "mostrador", "macetero", "columna"]) {
    expect(crearGuia().decidir([det(clase, 0.5, 0.7)], 0)).toMatchObject({ frase: fraseCamino(clase), urgente: true });
  }
  for (const clase of ["puerta", "ascensor", "salida"]) {
    const m = crearGuia().decidir([det(clase, 0.5, 0.7)], 0);
    expect(m.urgente).toBe(false);
    expect(m.frase).not.toBeNull();
  }
});

test("varios cerca en el camino: primero el más cercano", () => {
  const m = crearGuia().decidir([det("persona", 0.45, 0.6), det("bicicleta", 0.55, 0.9)], 0);
  expect(m).toMatchObject({ frase: "Bicicleta en el camino.", urgente: true });
  expect(m.tono?.intervaloMs).toBe(0);
});

test("un obstáculo al costado se dice como cualquier cosa nueva, sin urgencia ni pitido", () => {
  const m = crearGuia().decidir([det("persona", 0.1, 0.8)], 0);
  expect(m).toEqual({ frase: "Persona a la izquierda, cerca.", urgente: false, tono: null });
});

test("un obstáculo lejos al frente se describe como lo nuevo y no pita", () => {
  const m = crearGuia().decidir([det("silla", 0.5, 0.1)], 0);
  expect(m).toEqual({ frase: "Silla al frente, lejos.", urgente: false, tono: null });
});

const asc = det("ascensor", 0.85, 0.3);

test("'en el camino' pendiente no se pierde por un cuadro sin verlo", () => {
  const silla = det("silla", 0.5, 0.3);
  const dichas = correr(crearGuia(), [[asc], [asc, silla], [asc], ...veces(6, [asc, silla])]);
  expect(dichas.slice(0, 2)).toEqual([
    { t: 0, frase: "Ascensor a la derecha, a unos pasos.", urgente: false },
    { t: 1500, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("'en el camino' pendiente no se pierde si el alto baja un instante de 0,2", () => {
  const dichas = correr(crearGuia(), [
    [asc],
    [asc, det("silla", 0.5, 0.21)],
    [asc, det("silla", 0.5, 0.19)],
    [asc, det("silla", 0.5, 0.21)],
    ...veces(8, [asc, det("silla", 0.5, 0.7)]),
  ]);
  expect(dichas.filter((x) => x.frase === "Silla en el camino.")).toEqual([
    { t: 1000, frase: "Silla en el camino.", urgente: true },
  ]);
});

test("'en el camino' pendiente no se pierde por un vaivén en el borde de la franja; se dice una vez", () => {
  const dentro = det("silla", 0.5, 0.3);
  const fuera = det("silla", 0.75, 0.3);
  const dichas = correr(crearGuia(), [[asc], [asc, fuera], [asc, dentro], [asc, fuera], ...veces(10, [asc, dentro])]);
  expect(dichas.filter((x) => x.frase === "Silla en el camino.")).toHaveLength(1);
});

test("ya dicho, un vaivén en el borde de la franja o alrededor de 0,2 no lo repite", () => {
  const dichas = correr(crearGuia(), [
    ...veces(2, [det("silla", 0.5, 0.3)]),
    [det("silla", 0.75, 0.3)],
    [det("silla", 0.5, 0.3)],
    [det("silla", 0.5, 0.19)],
    [det("silla", 0.5, 0.21)],
    ...veces(4, [det("silla", 0.5, 0.3)]),
  ]);
  expect(frases(dichas)).toEqual(["Silla en el camino."]);
});

test("ya dicho, una salida corta (menos de 2 s) hacia un lado y la vuelta al camino no lo repite", () => {
  const dichas = correr(crearGuia(), [
    ...veces(2, [det("silla", 0.5, 0.3)]),
    ...veces(4, [det("silla", 0.15, 0.3)]),
    ...veces(4, [det("silla", 0.5, 0.3)]),
  ]);
  expect(frases(dichas)).toEqual(["Silla en el camino."]);
});

test("dos urgentes entran a la vez: el segundo espera el hueco para no cortar al primero", () => {
  const dichas = correr(crearGuia(), veces(10, [det("persona", 0.45, 0.6), det("bicicleta", 0.55, 0.9)]));
  expect(dichas).toEqual([
    { t: 0, frase: "Bicicleta en el camino.", urgente: true },
    { t: 1500, frase: "Persona en el camino.", urgente: true },
  ]);
});

test("un obstáculo urgente más cercano sí corta al urgente anterior", () => {
  const g = crearGuia();
  expect(g.decidir([det("persona", 0.5, 0.6)], 0)).toMatchObject({ frase: "Persona en el camino.", urgente: true });
  expect(g.decidir([det("persona", 0.5, 0.6), det("mesa", 0.5, 0.9)], 250)).toMatchObject({
    frase: "Mesa en el camino.",
    urgente: true,
  });
});

test("tono: el paneo no pasa de ±0,6 aunque la caja se salga de la imagen", () => {
  expect(tonoPara([1.0, 0, 1.1, 0.3]).pan).toBeCloseTo(0.6);
  expect(tonoPara([-0.1, 0, 0, 0.3]).pan).toBeCloseTo(-0.6);
});

test("el tono pasa al obstáculo nuevo en el mismo cuadro en que sale el anterior", () => {
  const g = crearGuia();
  g.decidir([det("silla", 0.5, 0.3)], 0);
  const mesa = det("mesa", 0.55, 0.5);
  expect(g.decidir([mesa], 250).tono).toEqual(tonoPara(mesa.caja));
});

test("silenciarTono: tras un cuadro fallido no suena un pitido viejo; pide un obstáculo nuevo y no toca la voz", () => {
  const silla = [det("silla", 0.5, 0.3)];
  const g = crearGuia();
  const m0 = g.decidir(silla, 0);
  expect(m0.tono).not.toBeNull();
  expect(m0.frase).toBe("Silla en el camino.");
  g.silenciarTono();
  expect(g.decidir(nada, 250).tono).toBeNull();
  const m2 = g.decidir(silla, 500);
  expect(m2.tono).not.toBeNull();
  expect(m2.frase).toBeNull(); // no se vuelve a anunciar
});

test("el urgente que corta compara con la altura actual del último urgente, no con la de cuando se dijo", () => {
  const persona = (h: number) => det("persona", 0.5, h);
  const mesa = det("mesa", 0.55, 0.6);
  const dichas = correr(crearGuia(), [
    [persona(0.55)],
    [persona(0.8)],
    ...veces(8, [persona(0.85), mesa]),
  ]);
  expect(dichas).toEqual([
    { t: 0, frase: "Persona en el camino.", urgente: true },
    { t: 1500, frase: "Mesa en el camino.", urgente: true },
  ]);
});

test("nunca da órdenes ni dice 'No veo'", () => {
  const todas = todasLasFrasesPosibles();
  expect(todas.length).toBeGreaterThan(50);
  expect(todas).toContain("Pasaste la puerta.");
  expect(todas).toContain("Silla en el camino.");
  expect(todas).toContain("Algo muy cerca al frente.");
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

test("'en el camino' urgente va antes que 'Pasaste', que se dice después dentro de 3 s", () => {
  const silla = [det("silla", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, silla, silla, ...veces(8, nada)]);
  expect(dichas).toContainEqual({ t: 1000, frase: "Silla en el camino.", urgente: true });
  expect(dichas).toContainEqual({ t: 2500, frase: "Pasaste la puerta.", urgente: false });
});

test("'Pasaste' va antes que un 'en el camino' que no es urgente", () => {
  const silla = [det("silla", 0.5, 0.3)];
  const dichas = correr(crearGuia(), [puertaCercaFrente, nada, nada, nada, ...veces(10, silla)]);
  expect(dichas).toEqual([
    { t: 0, frase: "Puerta al frente, cerca.", urgente: false },
    { t: 1500, frase: "Pasaste la puerta.", urgente: false },
    { t: 3000, frase: "Silla en el camino.", urgente: false },
  ]);
});

test("'Pasaste' pendiente vence a los 3 s si no se pudo decir", () => {
  const silla = det("silla", 0.5, 0.7);
  const persona = det("persona", 0.45, 0.8);
  const mesa = det("mesa", 0.55, 0.9);
  const dichas = correr(crearGuia(), [
    puertaCercaFrente,
    nada,
    nada,
    nada, // t = 1000: "Pasaste" queda pendiente
    ...veces(5, [silla]), // t 1000–2000: "Silla en el camino." (urgente)
    ...veces(5, [silla, persona]), // t 2250–3250: "Persona en el camino." (urgente)
    ...veces(6, [silla, persona, mesa]), // t 3500–4750: "Mesa en el camino." (urgente); a los 4250 vence
    ...veces(8, nada),
  ]);
  expect(frases(dichas)).toEqual([
    "Puerta al frente, cerca.",
    "Silla en el camino.",
    "Persona en el camino.",
    "Mesa en el camino.",
  ]);
});

test("cruzando la puerta: 'Pasaste' cuando lleva 4 cuadros sin verla", () => {
  const dichas = correr(crearGuia(), [...veces(11, puertaCercaFrente), ...veces(12, nada)]);
  expect(frases(dichas)).toEqual(["Puerta al frente, cerca.", "Pasaste la puerta."]);
  expect(dichas[1].t).toBe(3500); // desaparece en 2750; 4 cuadros sin puerta → 3500
});

const pared = (ancho: number, alto: number, conf = 0.45): Deteccion => ({
  clase: "pared",
  conf,
  caja: [0.5 - ancho / 2, 0.5 - alto / 2, 0.5 + ancho / 2, 0.5 + alto / 2],
});
const tapada = [pared(1, 1)];

test("tapa la cámara: una pared que cubre casi toda la imagen, sin otras cosas salvo la puerta", () => {
  expect(tapaLaCamara(tapada)).toBe(true);
  expect(tapaLaCamara([pared(1, 1), det("puerta", 0.2, 1, 0.2)])).toBe(true);
  expect(tapaLaCamara([pared(0.7, 1)])).toBe(false); // no cubre el 80 % del ancho
  expect(tapaLaCamara([pared(1, 1, 0.3)])).toBe(false); // bajo su umbral (0,4)
  expect(tapaLaCamara([pared(1, 1), det("persona", 0.8, 0.5)])).toBe(false); // se ven otras cosas: pared lejana
  expect(tapaLaCamara([pared(1, 1), det("persona", 0.8, 0.5, 0.2)])).toBe(true); // una persona bajo su umbral no cuenta
});

test("una pared nunca se anuncia por sí sola", () => {
  const dichas = correr(crearGuia(), veces(10, [pared(1, 0.6)]));
  expect(dichas).toEqual([]);
});

test("algo tapa la cámara: tras 2 cuadros dice una vez 'Algo muy cerca al frente.' y pita continuo", () => {
  const g = crearGuia();
  const m0 = g.decidir(tapada, 0);
  expect(m0.frase).toBeNull();
  const m1 = g.decidir(tapada, 250);
  expect(m1).toEqual({ frase: "Algo muy cerca al frente.", urgente: true, tono: { pan: 0, intervaloMs: 0 } });
  const resto = correr(g, veces(10, tapada), 500);
  expect(resto).toEqual([]);
});

test("un solo cuadro tapado no cuenta", () => {
  const t = tonos(crearGuia(), [tapada, nada, nada]);
  expect(t).toEqual([null, null, null]);
});

test("se vuelve a decir solo tras 2 s sin tapar", () => {
  const dichas = correr(crearGuia(), [tapada, tapada, ...veces(9, nada), tapada, tapada]);
  expect(dichas.map((x) => [x.t, x.frase])).toEqual([
    [250, "Algo muy cerca al frente."],
    [3000, "Algo muy cerca al frente."],
  ]);
});

test("puerta casi cerrada: al acercarse la tapa y no dice 'Pasaste la puerta.'", () => {
  const puerta = [det("puerta", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puerta, puerta, ...veces(12, tapada), ...veces(12, nada)]);
  expect(frases(dichas)).toEqual(["Puerta al frente, cerca.", "Algo muy cerca al frente."]);
});

test("cruzar una puerta abierta sigue diciendo 'Pasaste la puerta.'", () => {
  const puerta = [det("puerta", 0.5, 0.7)];
  const dichas = correr(crearGuia(), [puerta, puerta, ...veces(12, nada)]);
  expect(frases(dichas)).toContain("Pasaste la puerta.");
});
