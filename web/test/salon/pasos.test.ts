import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { crearDetectorPasos } from "../../src/salon/pasos";

type Muestra = [number, number, number, number];
const grabacion = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../guia/datos/golpes-iphone-20261206.json"), "utf8"),
) as { tramos: { id: string; movimientoLineal: Muestra[] }[] };
const tramo = (id: string) => grabacion.tramos.find((t) => t.id === id)!.movimientoLineal;

function contar(serie: Muestra[]): number {
  const d = crearDetectorPasos();
  return serie.filter(([t, x, y, z]) => d.leer(t, x, y, z)).length;
}

/** 60 lecturas por segundo; el eje y (vertical con el celular parado) oscila al ritmo de los pasos. */
function caminar(hz: number, amplitud: number, ms: number, golpeEn?: number): Muestra[] {
  const serie: Muestra[] = [];
  for (let t = 0; t <= ms; t += 1000 / 60) {
    const golpe = golpeEn !== undefined && t >= golpeEn && t < golpeEn + 17 ? 8 : 0;
    serie.push([t, 0, amplitud * Math.sin((2 * Math.PI * hz * t) / 1000), golpe]);
  }
  return serie;
}

test("grabación real (iPhone al pecho): quieto no da pasos, caminando sí", () => {
  expect(contar(tramo("quieto"))).toBeLessThanOrEqual(2);
  const caminando = contar(tramo("caminar")); // 45 s
  expect(caminando).toBeGreaterThanOrEqual(30);
  expect(caminando).toBeLessThanOrEqual(40);
  expect(contar(tramo("caminar-dobles"))).toBeGreaterThanOrEqual(30); // caminar dando golpecitos sigue contando
});

test("grabación real: los golpecitos dobles estando quieto dan a lo más un paso cada uno", () => {
  expect(contar(tramo("quieto-dobles"))).toBeLessThanOrEqual(12); // 12 golpecitos dobles en 60 s
});

test("un paso por oscilación a 1,8 pasos por segundo; el último aún sin confirmar", () => {
  expect(contar(caminar(1.8, 1, 10_000))).toBe(17); // 18 máximos; el último cae en los últimos 800 ms y no se confirma
});

test("la vertical puede venir aparte: la misma oscilación en z, pasada como vertical, da los mismos pasos", () => {
  const d = crearDetectorPasos();
  const pasos = caminar(1.8, 1, 10_000).filter(([t, , v]) => d.leer(t, 0, 0, v, v)).length; // y = 0; la oscilación va en z
  expect(pasos).toBe(17);
});

test("una oscilación débil no son pasos", () => {
  expect(contar(caminar(1.8, 0.2, 10_000))).toBe(0);
});

test("un golpe borra los pasos sin confirmar y no deja contar justo después", () => {
  expect(contar(caminar(1.8, 1, 10_000, 5000))).toBeLessThan(17);
});
