// web/test/guia/navegacion.test.ts
// Inicio (ticket 01), giros y llegada (ticket 02), "te alejaste" (ticket 03) y la señal del GPS (ticket 04).
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import { crearNavegacion, ladoRelativo, redondearMetros, todasLasFrasesNav, type Lectura } from "../../src/guia/navegacion";
import { desplazar } from "../../src/guia/trayecto";
import type { TrayectoGuardado } from "../../src/trayecto/almacen";

const O: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(O, este, norte);
const rango = (a: number, b: number, paso = 5) =>
  Array.from({ length: Math.floor((b - a) / paso) + 1 }, (_, i) => a + i * paso);

function trayecto(puntos: Coordenada[]): TrayectoGuardado {
  return {
    id: "t", creadoEn: 0, perfil: "silla", origen: puntos[0], origenNombre: "Inicio",
    destino: puntos[puntos.length - 1], destinoNombre: "Biblioteca",
    tramos: puntos.slice(1).map((b, i) => [puntos[i], b]), largoM: 0,
  };
}
// Ruta L: al norte 103 m y al este 84 m (187 m).
const L = trayecto([p(0, 0), p(0, 103), p(84, 103)]);
// Ruta Z: al norte 103 m, al este 23 m y al norte 50 m (176 m): giro a la derecha en 103 m y a la izquierda en 126 m.
const Z = trayecto([p(0, 0), p(0, 103), p(23, 103), p(23, 153)]);

const lectura = (punto: Coordenada, extra: Partial<Lectura> = {}): Lectura => ({
  punto, precisionM: 5, rumboMarcha: null, rumboBrujula: null, ...extra,
});

/** Entrega las lecturas cada `cadaMs` y devuelve las frases dichas con su tiempo. */
function caminar(nav: ReturnType<typeof crearNavegacion>, lecturas: Lectura[], cadaMs = 2000) {
  return lecturas
    .map((l, i) => ({ t: i * cadaMs, frase: nav.decidir(l, i * cadaMs).frase }))
    .filter((x) => x.frase !== null);
}

test("redondea a 5 m bajo 100 y a 10 m desde 100", () => {
  expect(redondearMetros(28)).toBe(30);
  expect(redondearMetros(26)).toBe(25);
  expect(redondearMetros(2)).toBe(5);
  expect(redondearMetros(187)).toBe(190);
});

test("ladoRelativo: al frente, a tu derecha, a tu izquierda, atrás", () => {
  expect(ladoRelativo(0, 10)).toBe("al frente");
  expect(ladoRelativo(0, 90)).toBe("a tu derecha");
  expect(ladoRelativo(0, 270)).toBe("a tu izquierda");
  expect(ladoRelativo(0, 180)).toBe("atrás");
});

test("la primera lectura buena dice el inicio, y solo una vez", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(lectura(p(0, 0)), 0).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(nav.decidir(lectura(p(0, 5)), 2000).frase).toBeNull();
  expect(nav.decidir(null, 2250).frase).toBeNull();
  expect(nav.decidir(lectura(p(0, 10)), 4000).frase).toBeNull();
});

test("un trayecto con un giro: inicio, aviso a 30 m, el giro y la llegada, una vez cada uno", () => {
  const puntos = [...rango(0, 100).map((y) => p(0, y)), ...rango(5, 84).map((x) => p(x, 103)), p(84, 103)];
  expect(caminar(crearNavegacion(L), puntos.map((q) => lectura(q)))).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 30000, frase: "En 30 metros, la ruta dobla a la derecha." },
    { t: 38000, frase: "La ruta dobla a la derecha." },
    { t: 68000, frase: "Llegaste a Biblioteca." },
  ]);
});

test("dos giros seguidos van en orden, y el aviso del segundo espera al primero", () => {
  const puntos = [
    ...rango(0, 100).map((y) => p(0, y)),
    ...rango(5, 20).map((x) => p(x, 103)),
    ...rango(105, 150).map((y) => p(23, y)),
  ];
  expect(caminar(crearNavegacion(Z), puntos.map((q) => lectura(q)))).toEqual([
    { t: 0, frase: "Ruta de 180 metros hasta Biblioteca." },
    { t: 30000, frase: "En 30 metros, la ruta dobla a la derecha." },
    { t: 38000, frase: "La ruta dobla a la derecha." },
    { t: 40000, frase: "En 25 metros, la ruta dobla a la izquierda." },
    { t: 46000, frase: "La ruta dobla a la izquierda." },
    { t: 64000, frase: "Llegaste a Biblioteca." },
  ]);
});

test("si la primera lectura ya está en el giro, no dice el aviso de 30 m; y respeta 1,5 s entre frases", () => {
  const nav = crearNavegacion(L);
  expect(nav.decidir(lectura(p(0, 97)), 0).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(nav.decidir(null, 1000).frase).toBeNull();
  expect(nav.decidir(null, 1500).frase).toBe("La ruta dobla a la derecha.");
  expect(nav.decidir(lectura(p(0, 100)), 3500).frase).toBeNull();
});

test("después de llegar no dice nada más", () => {
  const nav = crearNavegacion(L);
  // La llegada manda sobre el inicio (la cola se vacía): es lo único que se dice.
  expect(nav.decidir(lectura(p(80, 103)), 0).frase).toBe("Llegaste a Biblioteca.");
  expect(nav.decidir(lectura(p(0, 50)), 4000)).toEqual({ frase: null, alejadaDesde: null, llegada: true });
});

test("te alejaste: tras 2 lecturas lejos, con el lado; se repite a los 20 s; volviste", () => {
  const lejos = () => lectura(p(32, 40), { rumboMarcha: 0 });
  const lecturas = [
    lectura(p(0, 40)),
    lectura(p(30, 40), { rumboMarcha: 0 }),
    ...rango(2, 12, 1).map(() => lejos()), // t = 4000 … 24000
    lectura(p(10, 40)),
  ];
  const alejada = "Te alejaste de la ruta. La ruta está a 30 metros, a tu izquierda.";
  expect(caminar(crearNavegacion(L), lecturas)).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 4000, frase: alejada },
    { t: 24000, frase: alejada },
    { t: 26000, frase: "Volviste a la ruta." },
  ]);
});

test("una sola lectura lejos no basta", () => {
  const lecturas = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(0, 45))];
  expect(caminar(crearNavegacion(L), lecturas).map((x) => x.frase)).toEqual(["Ruta de 190 metros hasta Biblioteca."]);
});

test("el lado sale de la brújula si no hay rumbo de marcha; sin ningún rumbo, solo la distancia", () => {
  const conBrujula = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(32, 40), { rumboBrujula: 180 })];
  expect(caminar(crearNavegacion(L), conBrujula).map((x) => x.frase)[1]).toBe(
    "Te alejaste de la ruta. La ruta está a 30 metros, a tu derecha.",
  );
  const sinRumbo = [lectura(p(0, 40)), lectura(p(30, 40)), lectura(p(32, 40))];
  expect(caminar(crearNavegacion(L), sinRumbo).map((x) => x.frase)[1]).toBe(
    "Te alejaste de la ruta. La ruta está a 30 metros.",
  );
});

test("alejadaDesde: cuándo empezó a estar alejada (para recalcular)", () => {
  const nav = crearNavegacion(L);
  nav.decidir(lectura(p(0, 40)), 0);
  nav.decidir(lectura(p(30, 40)), 2000);
  expect(nav.decidir(lectura(p(32, 40)), 4000).alejadaDesde).toBe(4000);
  expect(nav.decidir(lectura(p(10, 40)), 6000).alejadaDesde).toBeNull();
});

test("las lecturas imprecisas se ignoran", () => {
  const imprecisa = (q: Coordenada) => lectura(q, { precisionM: 40, rumboMarcha: 0 });
  const lecturas = [lectura(p(0, 40)), imprecisa(p(30, 40)), imprecisa(p(32, 40)), imprecisa(p(32, 40))];
  expect(caminar(crearNavegacion(L), lecturas).map((x) => x.frase)).toEqual(["Ruta de 190 metros hasta Biblioteca."]);
});

test("perdí la señal tras 15 s sin una lectura buena; ubicación de nuevo al volver", () => {
  const nav = crearNavegacion(L);
  const dichas: { t: number; frase: string }[] = [];
  const anotar = (t: number, frase: string | null) => frase && dichas.push({ t, frase });
  anotar(0, nav.decidir(lectura(p(0, 0)), 0).frase);
  for (const t of rango(1000, 16000, 1000)) anotar(t, nav.decidir(null, t).frase);
  anotar(17000, nav.decidir(lectura(p(0, 5)), 17000).frase);
  expect(dichas).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 15000, frase: "Perdí la señal de ubicación." },
    { t: 17000, frase: "Ubicación de nuevo." },
  ]);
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
  expect(todas.length).toBeGreaterThan(10);
  for (const f of todas) {
    const sinRuta = f.replace(/la ruta dobla/gi, "");
    expect(sinRuta).not.toMatch(/\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue|vuelve|regresa)\b/i);
  }
});
