import { expect, test } from "vitest";
import { destinoDe } from "../../src/salon/destinos";

test.each([
  ["Llévame a la zona silenciosa", "A46", "la zona silenciosa"],
  ["la zona silenciosa del escenario", "R13", "la zona silenciosa del escenario"],
  ["a la peluquería", "A13", "la peluquería"],
  ["Llévame al escenario", "R1", "el escenario"],
  ["volver al inicio", "R1", "el escenario"],
  ["puesto A 47", "A47", "el puesto A 47"],
  ["llévame al puesto 12", "A12", "el puesto A 12"],
  ["llévame al punto de silencio", "A46", "la zona silenciosa"],
  ["zona de silencio del escenario", "R13", "la zona silenciosa del escenario"],
  ["partida", "R1", "el escenario"],
  ["puesto 63", "A63", "el puesto A 63"],
  ["A47", "A47", "el puesto A 47"],
  ["llévame a a 5", "A5", "el puesto A 5"],
])("%s → %s", (texto, codigo, nombre) => {
  expect(destinoDe(texto)).toEqual({ codigo, nombre });
});

test.each(["a 70", "puesto 0", "puesto 64", "llévame a la cafetería", "a las 3", ""])("%s → null", (texto) => {
  expect(destinoDe(texto)).toBeNull();
});
