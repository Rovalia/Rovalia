import { expect, test } from "vitest";
import info from "../../public/modelos/clases.json";
import { OBJETIVOS, OBSTACULOS, SUPERFICIES } from "../../src/guia/tipos";

test("toda clase de clases.json es un objetivo, un obstáculo o una superficie de la página", () => {
  const conocidas = new Set<string>([...OBJETIVOS, ...OBSTACULOS, ...SUPERFICIES]);
  for (const clase of info.clases) expect(conocidas.has(clase), clase).toBe(true);
});

test("objetivos_disponibles de clases.json son los 5 objetivos de la página", () => {
  expect(info.objetivos_disponibles).toEqual([...OBJETIVOS]);
});
