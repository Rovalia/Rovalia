// web/test/guia/navegacion.test.ts
// Ticket 01: solo el inicio del trayecto. Los giros, la llegada, "te alejaste" y la señal vienen en los tickets 02 a 04.
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import { crearNavegacion, redondearMetros, todasLasFrasesNav, type Lectura } from "../../src/guia/navegacion";
import { desplazar } from "../../src/guia/trayecto";
import type { TrayectoGuardado } from "../../src/trayecto/almacen";

const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);

function trayecto(puntos: Coordenada[]): TrayectoGuardado {
  return {
    id: "t", creadoEn: 0, perfil: "silla", origen: puntos[0], origenNombre: "Inicio",
    destino: puntos[puntos.length - 1], destinoNombre: "Biblioteca",
    tramos: puntos.slice(1).map((b, i) => [puntos[i], b]), largoM: 0,
  };
}
// Ruta L: al norte 103 m y al este 84 m (187 m).
const L = trayecto([p(0, 0), p(0, 103), p(84, 103)]);

const lectura = (punto: Coordenada, extra: Partial<Lectura> = {}): Lectura => ({
  punto, precisionM: 5, rumboMarcha: null, rumboBrujula: null, ...extra,
});

test("redondea a 5 m bajo 100 y a 10 m desde 100", () => {
  expect(redondearMetros(28)).toBe(30);
  expect(redondearMetros(26)).toBe(25);
  expect(redondearMetros(2)).toBe(5);
  expect(redondearMetros(187)).toBe(190);
});

test("la primera lectura buena dice el inicio, y solo una vez", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(lectura(p(0, 0)), 0).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(nav.decidir(lectura(p(0, 5)), 2000).frase).toBeNull();
  expect(nav.decidir(null, 2250).frase).toBeNull();
  expect(nav.decidir(lectura(p(0, 10)), 4000).frase).toBeNull();
});

test("sin lecturas no dice nada", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(null, 0)).toEqual({ frase: null, alejadaDesde: null, llegada: false });
  expect(nav.decidir(null, 250).frase).toBeNull();
});

test("las lecturas de más de 25 m de error se ignoran: el inicio espera a una buena", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(lectura(p(0, 0), { precisionM: 40 }), 0).frase).toBeNull();
  expect(nav.decidir(lectura(p(0, 0), { precisionM: 25.1 }), 1000).frase).toBeNull();
  expect(nav.decidir(lectura(p(0, 0), { precisionM: 25 }), 2000).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
});

test("una ruta nueva (recalculada) lo dice", () => {
  expect(crearNavegacion(L, { nueva: true }).decidir(lectura(p(0, 0)), 0).frase).toBe("Ruta nueva de 190 metros.");
});

test("ninguna frase de la navegación da órdenes", () => {
  const todas = todasLasFrasesNav();
  expect(todas.length).toBeGreaterThan(1);
  for (const f of todas) {
    expect(f).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue|vuelve|regresa)\b/i);
  }
});
