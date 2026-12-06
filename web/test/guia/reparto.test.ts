import { expect, test } from "vitest";
import { HUECO_MS, crearReparto } from "../../src/guia/reparto";

function vozFalsa() {
  const dichas: [string, boolean][] = [];
  return { dichas, hablando: false, decir(frase: string, urgente = false) { dichas.push([frase, urgente]); } };
}

test("la urgente de la cámara se dice al tiro y corta, aunque la voz esté hablando", () => {
  const voz = vozFalsa();
  voz.hablando = true;
  const r = crearReparto(voz);
  expect(r.camara("Silla en el camino.", true, 0)).toBe("Silla en el camino.");
  expect(voz.dichas).toEqual([["Silla en el camino.", true]]);
});

test("la de navegación espera a que la voz esté libre y al hueco, y no se pierde", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.camara("Mesa a la derecha, lejos.", false, 0);
  r.navegacion("En 30 metros, la ruta dobla a la derecha.");
  voz.hablando = true;
  expect(r.avanzar(HUECO_MS)).toBeNull();
  voz.hablando = false;
  expect(r.avanzar(HUECO_MS - 1)).toBeNull();
  expect(r.avanzar(HUECO_MS)).toBe("En 30 metros, la ruta dobla a la derecha.");
  expect(r.avanzar(HUECO_MS * 3)).toBeNull();
});

test("la no urgente de la cámara cede ante una de navegación que espera", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.navegacion("La ruta dobla a la izquierda.");
  expect(r.camara("Persona al frente, lejos.", false, 0)).toBeNull();
  expect(r.avanzar(0)).toBe("La ruta dobla a la izquierda.");
  expect(voz.dichas).toEqual([["La ruta dobla a la izquierda.", false]]);
});

test("varias de navegación esperando salen en orden, con el hueco entre ellas", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  voz.hablando = true;
  r.navegacion("Ruta de 190 metros hasta Biblioteca.");
  r.navegacion("En 30 metros, la ruta dobla a la derecha.");
  voz.hablando = false;
  expect(r.avanzar(0)).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(r.avanzar(HUECO_MS)).toBe("En 30 metros, la ruta dobla a la derecha.");
});
