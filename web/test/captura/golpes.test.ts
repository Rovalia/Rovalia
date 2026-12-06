import { expect, test } from "vitest";
import { archivo, frecuenciaHz, mayorSalto, muestra, nombreArchivo, PASOS } from "../../src/captura/golpes";

test("muestra: 3 decimales, y 0 si el sensor no da el valor", () => {
  expect(muestra(12.345, 1.23456, null, Number.NaN)).toEqual([12.3, 1.235, 0, 0]);
});

test("frecuenciaHz: mediana de los intervalos", () => {
  const serie = [0, 20, 40, 60, 120, 140].map((t) => muestra(t, 0, 0, 9.8));
  expect(frecuenciaHz(serie)).toBe(50);
  expect(frecuenciaHz([muestra(0, 0, 0, 0)])).toBe(0);
});

test("mayorSalto: el cambio más grande entre dos lecturas seguidas", () => {
  const serie = [muestra(0, 0, 0, 9.8), muestra(16, 0, 0, 9.9), muestra(33, 3, 4, 9.9), muestra(50, 0, 0, 9.8)];
  expect(mayorSalto(serie)).toBe(5);
});

test("nombreArchivo y archivo", () => {
  expect(nombreArchivo(new Date(2026, 11, 6, 9, 5))).toBe("golpes-20261206-0905.json");
  expect(JSON.parse(archivo([], "Pixel"))).toEqual({ version: 1, dispositivo: "Pixel", tramos: [] });
});

test("el protocolo tiene pasos con y sin golpes, caminando y quieto", () => {
  expect(PASOS.map((p) => p.id)).toEqual(["quieto", "quieto-dobles", "caminar", "caminar-dobles", "caminar-simples", "otro"]);
});
