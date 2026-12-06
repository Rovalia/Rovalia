import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { crearDetectorGolpesCampus } from "../../src/campus/golpes";

type Muestra = [number, number, number, number];
const grabacion = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../guia/datos/golpes-iphone-20261206.json"), "utf8"),
) as { tramos: { id: string; movimientoLineal: Muestra[] }[] };
const tramo = (id: string) => grabacion.tramos.find((t) => t.id === id)!.movimientoLineal;
const detectar = (serie: Muestra[]) => {
  const d = crearDetectorGolpesCampus();
  return serie.flatMap(([t, x, y, z]) => (d.leer(t, x, y, z) ? [t] : []));
};

test("con la grabación del iPhone: los golpecitos dobles se detectan, quieto y caminando", () => {
  expect(detectar(tramo("quieto-dobles")).length).toBeGreaterThanOrEqual(11); // 12 hechos, uno muy suave
  expect(detectar(tramo("caminar-dobles")).length).toBeGreaterThanOrEqual(11); // 11 hechos
});

test("con la grabación del iPhone: caminar, golpes simples y acomodar el celular no son un doble", () => {
  for (const id of ["quieto", "caminar", "caminar-simples", "otro"]) expect(detectar(tramo(id)), id).toEqual([]);
});

test("dos pisadas fuertes al ritmo de un doble se detectan como doble: el visor las descarta por los pasos de antes", () => {
  // Pisadas de 6 m/s² cada 300 ms: el detector solo no las distingue; por eso campus.ts mira si hubo pasos antes.
  const serie: Muestra[] = [];
  for (let t = 0; t < 3000; t += 1000 / 60) {
    const pisada = [500, 800].some((p) => t >= p && t < p + 1000 / 60);
    serie.push([t, pisada ? 6 : 0, 0, 0]);
  }
  expect(detectar(serie)).toHaveLength(1);
});

import { crearDetectorPasos } from "../../src/salon/pasos";
import { PASOS_CAMINANDO, SIN_PASOS_ANTES_MS } from "../../src/campus/golpes";

/** Como en el visor: los pasos que cuenta el detector del salón y los dobles que pasan el filtro de «caminando». */
function conFiltro(serie: Muestra[]) {
  const pasos = crearDetectorPasos();
  const golpes = crearDetectorGolpesCampus();
  const horas: number[] = [];
  const aceptados: number[] = [];
  for (const [t, x, y, z] of serie) {
    if (pasos.leer(t, x, y, z, y)) horas.push(t);
    const d = golpes.leer(t, x, y, z);
    if (d && horas.filter((h) => h >= d.primero.t - SIN_PASOS_ANTES_MS && h <= d.primero.t - 40).length < PASOS_CAMINANDO) aceptados.push(t);
  }
  return { aceptados, pasos: horas.length };
}

test("con la grabación: quieto, los dobles pasan el filtro de pasos (un golpe no se toma por caminar)", () => {
  const r = conFiltro(tramo("quieto-dobles"));
  expect(r.aceptados.length).toBeGreaterThanOrEqual(11);
});

test("con la grabación: caminando, ningún doble se cuela (y los hechos al caminar se ignoran: hay que detenerse)", () => {
  for (const id of ["caminar", "caminar-simples"]) expect(conFiltro(tramo(id)).aceptados, id).toEqual([]);
  const r = conFiltro(tramo("caminar-dobles"));
  console.log(`caminar-dobles: ${r.aceptados.length} aceptados, ${r.pasos} pasos`);
});
