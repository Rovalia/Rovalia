import { expect, test } from "vitest";
import { aTensor, avisoDeRespaldo, calcularLetterbox, parsearSalida } from "../../src/guia/detectorLocal";

const CLASES = ["puerta", "escalera", "ascensor", "banca", "salida", "persona"];
const letterbox = { escala: 0.5, padX: 0, padY: 40, ancho: 640, alto: 480 };

/** Salida (1, 300, 6) con las filas dadas y el resto en cero. */
function salida(filas: number[][]): Float32Array {
  const datos = new Float32Array(300 * 6);
  filas.forEach((f, i) => datos.set(f, i * 6));
  return datos;
}

test("deshace el letterbox y normaliza respecto de la imagen original", () => {
  const dets = parsearSalida(salida([[80, 120, 240, 200, 0.9, 2]]), letterbox, CLASES);
  expect(dets).toHaveLength(1);
  expect(dets[0].clase).toBe("ascensor");
  expect(dets[0].conf).toBeCloseTo(0.9);
  const esperado = [0.25, 0.333, 0.75, 0.667];
  dets[0].caja.forEach((v, i) => expect(Math.abs(v - esperado[i])).toBeLessThanOrEqual(0.01));
});

test("descarta las detecciones con score bajo", () => {
  expect(parsearSalida(salida([[80, 120, 240, 200, 0.2, 2]]), letterbox, CLASES)).toEqual([]);
});

test("recorta a 0..1 y descarta clases fuera del vocabulario", () => {
  const dets = parsearSalida(
    salida([
      [-10, 30, 330, 300, 0.8, 5],
      [10, 50, 20, 60, 0.9, 77],
    ]),
    letterbox,
    CLASES,
  );
  expect(dets).toHaveLength(1);
  expect(dets[0].clase).toBe("persona");
  for (const v of dets[0].caja) expect(v >= 0 && v <= 1).toBe(true);
});

test("clases con huecos (respaldo COCO): índice sin clave se descarta", () => {
  const coco: (string | null)[] = [];
  coco[0] = "persona";
  coco[13] = "banca";
  const dets = parsearSalida(
    salida([
      [80, 120, 240, 200, 0.9, 13],
      [80, 120, 240, 200, 0.9, 5],
    ]),
    letterbox,
    coco,
  );
  expect(dets.map((d) => d.clase)).toEqual(["banca"]);
});

test("filas de 38 columnas (YOLOE-seg: 6 + 32 coeficientes de máscara)", () => {
  const datos = new Float32Array(300 * 38);
  datos.set([80, 120, 240, 200, 0.9, 2], 0);
  datos.set([80, 120, 240, 200, 0.8, 5], 38);
  const dets = parsearSalida(datos, letterbox, CLASES, 0.35, 38);
  expect(dets.map((d) => d.clase)).toEqual(["ascensor", "persona"]);
  expect(dets[1].caja[0]).toBeCloseTo(0.25, 2);
});

test("aTensor: NCHW RGB/255 con relleno gris 114", () => {
  // Imagen 640×480 roja: arriba y abajo quedan 40 filas de relleno.
  const data = new Uint8ClampedArray(640 * 480 * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  const imagen = { width: 640, height: 480, data } as unknown as ImageData;
  const t = aTensor(imagen, calcularLetterbox(640, 480));
  const area = 320 * 320;
  expect(t.length).toBe(3 * area);
  expect(t[0]).toBeCloseTo(114 / 255); // fila 0: relleno
  const centro = 160 * 320 + 160;
  expect(t[centro]).toBe(1); // R
  expect(t[area + centro]).toBe(0); // G
  expect(t[2 * area + centro]).toBe(0); // B
  expect(t[319 * 320]).toBeCloseTo(114 / 255); // última fila: relleno
});

test("avisoDeRespaldo: solo si el modelo local no tiene todos los objetivos", () => {
  expect(
    avisoDeRespaldo({ modelo: "yoloe-26n", clases: [], objetivos_disponibles: ["puerta", "escalera", "ascensor", "banca", "salida"] }),
  ).toBeUndefined();
  expect(avisoDeRespaldo({ modelo: "yolo26n-coco", clases: {}, objetivos_disponibles: ["banca"] })).toBe(
    "En modo sin conexión solo reconozco bancas y obstáculos.",
  );
});

test("calcularLetterbox de 640×480 a 320", () => {
  expect(calcularLetterbox(640, 480, 320)).toEqual({ escala: 0.5, padX: 0, padY: 40, ancho: 640, alto: 480 });
});

test("parsearSalida usa el umbral propio de la puerta por defecto", () => {
  const lista = ["puerta", "escalera"];
  const lb = calcularLetterbox(320, 320);
  const filas = [
    [10, 10, 100, 200, 0.2, 0], // puerta 0,2: pasa (umbral 0,15)
    [10, 10, 100, 200, 0.2, 1], // escalera 0,2: no pasa (0,35)
  ].flat();
  const dets = parsearSalida(new Float32Array(filas), lb, lista);
  expect(dets.map((d) => d.clase)).toEqual(["puerta"]);
});
