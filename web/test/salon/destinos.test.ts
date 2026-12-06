import { expect, test } from "vitest";
import { destinoDe } from "../../src/salon/destinos";

test.each([
  ["Llévame a la zona silenciosa", "A47", "la zona silenciosa"],
  ["la zona silenciosa del escenario", "R13", "la zona silenciosa del escenario"],
  ["Llévame al escenario", "R1", "el escenario"],
  ["volver al inicio", "R1", "el escenario"],
  ["puesto A 47", "A47", "el puesto A 47"],
  ["llévame al puesto 12", "A12", "el puesto A 12"],
  ["llévame al punto de silencio", "A47", "la zona silenciosa"],
  ["zona de silencio del escenario", "R13", "la zona silenciosa del escenario"],
  ["partida", "R1", "el escenario"],
  ["puesto 63", "A63", "el puesto A 63"],
  ["A47", "A47", "el puesto A 47"],
  ["llévame a a 5", "A5", "el puesto A 5"],
])("%s → %s", (texto, codigo, nombre) => {
  expect(destinoDe(texto)).toEqual({ codigo, nombre });
});

test.each([
  ["a la peluquería", "A5", "Peluquería Calma"],
  ["quiero ir al peluquero", "A5", "Peluquería Calma"],
  ["llévame a la enfermería", "A36", "la enfermería"],
  ["necesito primeros auxilios", "A36", "la enfermería"],
  ["al cajero", "A48", "el cajero automático"],
  ["quiero cargar el celular", "A59", "el punto de carga de celulares"],
  ["llévame al café", "A16", "Café Aromo"],
  ["llévame a la cafetería", "A16", "Café Aromo"],
  ["a la panadería", "A20", "Panadería La Espiga"],
  ["a pan de masa madre", "A28", "Pan de Masa Madre"],
  ["a la librería", "A7", "Librería Página Viva"],
  ["a libros del sur", "A26", "Libros del Sur"],
  ["quiero una empanada", "A24", "Empanadas La Fonda"],
  ["quiero un completo", "A30", "Completos El Andén"],
  ["quiero comer", "A24", "Empanadas La Fonda"],
  ["al taller de robótica", "A3", "el Taller de Robótica"],
  ["a electro chispa", "A34", "Electro Chispa"],
  ["a la óptica", "A39", "Óptica Mirada"],
  ["a la perfumería", "A45", "Perfumería Brisa"],
  ["a la joyería", "A54", "Joyería Cuarzo"],
  ["a la tienda de mascotas", "A56", "Tienda Patitas"],
  ["tienda patitas", "A56", "Tienda Patitas"],
  ["necesito zapatos", "A61", "Zapatería Paso Firme"],
  ["al arcade", "A63", "Arcade Ficha"],
  ["a la mesa del staff", "R12", "la mesa del staff"],
])("local: %s → %s", (texto, codigo, nombre) => {
  expect(destinoDe(texto)).toEqual({ codigo, nombre });
});

test.each(["a 70", "puesto 0", "puesto 64", "llévame al baño", "a las 3", ""])("%s → null", (texto) => {
  expect(destinoDe(texto)).toBeNull();
});
