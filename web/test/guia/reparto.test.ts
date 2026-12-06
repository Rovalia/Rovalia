import { expect, test } from "vitest";
import { HUECO_MS, crearReparto } from "../../src/guia/reparto";

function vozFalsa() {
  const dichas: [string, boolean][] = [];
  return { dichas, hablando: false, decir(frase: string, urgente = false) { dichas.push([frase, urgente]); } };
}

test("la urgente de la cámara se dice al tiro y corta, aunque la voz esté hablando", () => {
  const voz = vozFalsa();
  voz.hablando = true;
  const r = crearReparto(voz, () => true);
  expect(r.camara("Silla en el camino.", true, 0)).toBe("Silla en el camino.");
  expect(voz.dichas).toEqual([["Silla en el camino.", true]]);
});

test("la voz queda libre para la navegación cuando no habla y pasó el hueco desde la última frase", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  expect(r.libre(0)).toBe(true);
  r.camara("Mesa a la derecha, lejos.", false, 0);
  expect(r.libre(HUECO_MS - 1)).toBe(false);
  voz.hablando = true;
  expect(r.libre(HUECO_MS)).toBe(false);
  voz.hablando = false;
  expect(r.libre(HUECO_MS)).toBe(true);
  expect(r.navegacion("En 30 metros, la ruta dobla a la derecha.", HUECO_MS)).toBe("En 30 metros, la ruta dobla a la derecha.");
  expect(voz.dichas.at(-1)).toEqual(["En 30 metros, la ruta dobla a la derecha.", false]);
  expect(r.libre(HUECO_MS * 2 - 1)).toBe(false);
});

test("la no urgente de la cámara cede si la navegación tiene algo por decir", () => {
  const voz = vozFalsa();
  let navPendiente = true;
  const r = crearReparto(voz, () => navPendiente);
  expect(r.camara("Persona al frente, lejos.", false, 0)).toBeNull();
  navPendiente = false;
  expect(r.camara("Persona al frente, lejos.", false, 0)).toBe("Persona al frente, lejos.");
  expect(voz.dichas).toEqual([["Persona al frente, lejos.", false]]);
});

test("un aviso del sistema no corta: espera a la voz libre y a que la navegación no tenga nada, y no se pierde", () => {
  const voz = vozFalsa();
  let navPendiente = true;
  const r = crearReparto(voz, () => navPendiente);
  voz.hablando = true; // se está diciendo un giro
  r.sistema("La cámara no está funcionando. Sigo con el GPS.");
  expect(voz.dichas).toEqual([]);
  expect(r.avanzar(0)).toBeNull();
  voz.hablando = false;
  expect(r.avanzar(0)).toBeNull(); // la navegación va primero
  navPendiente = false;
  // Mientras espera, la no urgente de la cámara tampoco le pasa por delante.
  expect(r.camara("Persona al frente, lejos.", false, 0)).toBeNull();
  expect(r.avanzar(0)).toBe("La cámara no está funcionando. Sigo con el GPS.");
  expect(voz.dichas).toEqual([["La cámara no está funcionando. Sigo con el GPS.", false]]);
  expect(r.avanzar(HUECO_MS * 2)).toBeNull();
});

test("varios avisos del sistema salen en orden, con el hueco entre ellos", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.sistema("Uno.");
  r.sistema("Dos.");
  expect(r.pendiente()).toBe(true);
  expect(r.avanzar(0)).toBe("Uno.");
  expect(r.avanzar(HUECO_MS - 1)).toBeNull();
  expect(r.avanzar(HUECO_MS)).toBe("Dos.");
  expect(r.pendiente()).toBe(false);
});

test("mientras escucha: la voz no está libre, la cámara no urgente se descarta y los avisos esperan", () => {
  const voz = vozFalsa();
  const r = crearReparto(voz);
  r.escuchando(true);
  expect(r.libre(10_000)).toBe(false);
  expect(r.camara("Mesa a la derecha, lejos.", false, 10_000)).toBeNull();
  r.sistema("Modo sin conexión.");
  expect(r.avanzar(10_000)).toBeNull();
  expect(r.pendiente()).toBe(true);
  expect(r.camara("Silla en el camino.", true, 10_000)).toBe("Silla en el camino.");
  r.escuchando(false);
  expect(r.libre(10_000 + HUECO_MS)).toBe(true);
  expect(r.avanzar(10_000 + HUECO_MS)).toBe("Modo sin conexión.");
});
