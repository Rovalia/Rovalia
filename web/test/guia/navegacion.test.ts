// web/test/guia/navegacion.test.ts
// Inicio (ticket 01), giros y llegada (ticket 02), "te alejaste" (ticket 03) y la señal del GPS (ticket 04).
import { expect, test } from "vitest";
import type { Coordenada } from "../../src/cerca/textos";
import { crearNavegacion, ladoRelativo, largoDelTrayecto, redondearMetros, textoResumen, todasLasFrasesNav, type Lectura } from "../../src/guia/navegacion";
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

// Hallazgo 1: la navegación suelta una frase solo cuando la voz puede tomarla, y la arma con el estado de ese momento.
/** Como `caminar`, pero la voz solo está libre cuando `libre(t)`. */
function caminarCon(nav: ReturnType<typeof crearNavegacion>, lecturas: (Lectura | null)[], libre: (t: number) => boolean, cadaMs = 2000) {
  return lecturas
    .map((l, i) => ({ t: i * cadaMs, frase: nav.decidir(l, i * cadaMs, libre(i * cadaMs)).frase }))
    .filter((x) => x.frase !== null);
}
const caminoL = [...rango(0, 100).map((y) => p(0, y)), ...rango(5, 84).map((x) => p(x, 103)), p(84, 103)];

test("con la voz ocupada mucho rato, el aviso de 30 m no se dice después del giro", () => {
  // Ocupada hasta los 40 s: el aviso (a los 30 s) y el giro (a los 38 s) esperan.
  const dichas = caminarCon(crearNavegacion(L), caminoL.map((q) => lectura(q)), (t) => t >= 40000);
  expect(dichas.map((x) => x.frase)).not.toContain("En 30 metros, la ruta dobla a la derecha.");
  expect(dichas.some((x) => x.frase!.startsWith("En "))).toBe(false);
  expect(dichas).toEqual([
    { t: 40000, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 42000, frase: "La ruta dobla a la derecha." },
    { t: 68000, frase: "Llegaste a Biblioteca." },
  ]);
});

test("el aviso dice la distancia del momento en que se dice, no la de cuando tocó", () => {
  // El aviso toca a los 30 s (faltan 28 m), pero la voz está ocupada hasta los 34 s (faltan 18 m).
  const dichas = caminarCon(crearNavegacion(L), caminoL.map((q) => lectura(q)), (t) => t < 29000 || t >= 34000);
  expect(dichas.slice(0, 3)).toEqual([
    { t: 0, frase: "Ruta de 190 metros hasta Biblioteca." },
    { t: 34000, frase: "En 20 metros, la ruta dobla a la derecha." },
    { t: 38000, frase: "La ruta dobla a la derecha." },
  ]);
});

test("la llegada pasa antes que las frases viejas que esperaban, y después no se dice nada", () => {
  const nav = crearNavegacion(L);
  const ocupada = caminarCon(nav, caminoL.map((q) => lectura(q)), () => false);
  expect(ocupada).toEqual([]);
  expect(nav.pendiente()).toBe(true);
  expect(nav.decidir(null, 70000, true).frase).toBe("Llegaste a Biblioteca.");
  expect(nav.pendiente()).toBe(false);
  expect(nav.decidir(null, 80000, true).frase).toBeNull();
});

test("'te alejaste' dice la distancia de la última lectura, y no se dice si ya volvió", () => {
  const nav = crearNavegacion(L);
  nav.decidir(lectura(p(0, 40)), 0, true);
  nav.decidir(lectura(p(30, 40), { rumboMarcha: 0 }), 2000, false);
  nav.decidir(lectura(p(32, 40), { rumboMarcha: 0 }), 4000, false); // toca "te alejaste" (30 m), la voz está ocupada
  expect(nav.decidir(lectura(p(42, 40), { rumboMarcha: 0 }), 6000, true).frase).toBe(
    "Te alejaste de la ruta. La ruta está a 40 metros, a tu izquierda.",
  );

  const otra = crearNavegacion(L);
  otra.decidir(lectura(p(0, 40)), 0, true);
  otra.decidir(lectura(p(30, 40)), 2000, false);
  otra.decidir(lectura(p(32, 40)), 4000, false);
  otra.decidir(lectura(p(2, 42)), 6000, false); // volvió antes de que se dijera
  expect(otra.pendiente()).toBe(false);
  expect(otra.decidir(lectura(p(0, 44)), 8000, true).frase).toBeNull();
});

test("'perdí la señal' que no se alcanzó a decir no se dice si la señal ya volvió", () => {
  const nav = crearNavegacion(L);
  nav.decidir(lectura(p(0, 0)), 0, true);
  for (const t of rango(1000, 16000, 1000)) nav.decidir(null, t, false);
  expect(nav.pendiente()).toBe(true);
  expect(nav.decidir(lectura(p(0, 5)), 17000, true).frase).toBeNull();
});

test("la cámara puede saber si la navegación tiene algo por decir", () => {
  const nav = crearNavegacion(L);
  expect(nav.pendiente()).toBe(false);
  nav.decidir(lectura(p(0, 0)), 0, false);
  expect(nav.pendiente()).toBe(true);
  expect(nav.decidir(null, 250, true).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  expect(nav.pendiente()).toBe(false);
});

// Hallazgo 2: una ruta sin tramos (origen y destino caen en el mismo nodo).
test("una ruta sin tramos: con la primera lectura buena dice que llegó, sin romperse", () => {
  const vacia: TrayectoGuardado = { ...L, tramos: [] };
  const nav = crearNavegacion(vacia);
  expect(nav.decidir(null, 0).frase).toBeNull();
  expect(nav.decidir(lectura(p(0, 0), { precisionM: 40 }), 250).frase).toBeNull();
  expect(nav.decidir(lectura(p(3, 2)), 500)).toEqual({ frase: "Llegaste a Biblioteca.", alejadaDesde: null, llegada: true });
  expect(nav.decidir(lectura(p(3, 2)), 5000).frase).toBeNull();
});

test("una ruta de un solo punto también se da por llegada", () => {
  const nav = crearNavegacion({ ...L, tramos: [[p(0, 0)]] });
  expect(nav.decidir(lectura(p(40, 40)), 0).frase).toBe("Llegaste a Biblioteca.");
});

// Hallazgos 5 y 6: la pantalla consulta el estado para recalcular.
test("estado: alejada desde, llegada y señal perdida", () => {
  const nav = crearNavegacion(L);
  expect(nav.estado()).toEqual({ alejadaDesde: null, llegada: false, senalPerdida: false });
  nav.decidir(lectura(p(0, 40)), 0);
  nav.decidir(lectura(p(30, 40)), 2000);
  nav.decidir(lectura(p(32, 40)), 4000);
  expect(nav.estado()).toEqual({ alejadaDesde: 4000, llegada: false, senalPerdida: false });
  nav.decidir(null, 19000);
  expect(nav.estado().senalPerdida).toBe(true);
  nav.decidir(lectura(p(84, 103)), 20000);
  expect(nav.estado()).toEqual({ alejadaDesde: null, llegada: true, senalPerdida: false });
});

// Hallazgo 7: si nunca llega una lectura buena, no se queda callada.
test("buscando tu ubicación: una vez, si a los 15 s de empezar no llegó ninguna lectura buena", () => {
  const nav = crearNavegacion(L);
  const dichas: { t: number; frase: string }[] = [];
  for (const t of rango(0, 40000, 250)) {
    const l = t % 1000 === 0 ? lectura(p(0, 0), { precisionM: 60 }) : null; // solo lecturas imprecisas
    const frase = nav.decidir(l, t).frase;
    if (frase) dichas.push({ t, frase });
  }
  expect(dichas).toEqual([{ t: 15000, frase: "Buscando tu ubicación." }]);
  expect(nav.decidir(lectura(p(0, 0)), 41000).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
});

test("buscando tu ubicación no se dice si la primera lectura buena llega a tiempo", () => {
  const nav = crearNavegacion(L);
  nav.decidir(null, 0);
  expect(nav.decidir(lectura(p(0, 0)), 14000).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
  for (const t of rango(14250, 20000, 250)) expect(nav.decidir(null, t).frase).toBeNull();
});

// Hallazgo 8: saltos sobre la ruta. Ruta U: al norte 300 m, al este 30 m y de vuelta al sur por la vereda de enfrente.
const U = trayecto([p(0, 0), p(0, 300), p(30, 300), p(30, 0)]);

test("un salto del GPS hacia la otra vereda no adelanta la posición ni da por dichos los giros", () => {
  const lecturas = [
    ...rango(0, 50).map((y) => lectura(p(0, y))),
    lectura(p(40, 50)), // salto: a 10 m de la vuelta (avance 580), a 40 m de donde va
    ...rango(55, 295).map((y) => lectura(p(0, y))),
  ];
  const frases = caminar(crearNavegacion(U), lecturas).map((x) => x.frase);
  expect(frases).toContain("En 30 metros, la ruta dobla a la derecha.");
  expect(frases).toContain("La ruta dobla a la derecha.");
});

test("estando alejada, volver a la ruta en otra parte sí mueve la posición", () => {
  const lecturas = [
    ...rango(0, 50).map((y) => lectura(p(0, y))),
    lectura(p(60, 50)),
    lectura(p(60, 50)), // te alejaste
    ...rango(0, 35).map((d) => lectura(p(30, 40 - d))), // vuelve por la vereda de enfrente, cerca del final
  ];
  const frases = caminar(crearNavegacion(U), lecturas).map((x) => x.frase);
  expect(frases).toContain("Volviste a la ruta.");
  expect(frases.at(-1)).toBe("Llegaste a Biblioteca.");
});

// Hallazgo 10: el resumen en pantalla y la frase de inicio usan el mismo largo (el de la línea que se sigue).
test("el resumen y la frase de inicio dicen el mismo largo, el de la línea, aunque el guardado diga otro", () => {
  const t = { ...L, largoM: 500 }; // el largo de la RPC no coincide con la geometría (187 m)
  expect(textoResumen(t)).toBe("Hacia Biblioteca · 190 m");
  expect(crearNavegacion(t).decidir(lectura(p(0, 0)), 0).frase).toBe("Ruta de 190 metros hasta Biblioteca.");
});

// Hallazgo 9: la pantalla apaga el GPS cuando la llegada ya se dijo (no antes: si la voz estaba ocupada, espera).
test("llegadaDicha: recién cuando la frase de llegada salió hacia la voz", () => {
  const nav = crearNavegacion(L);
  nav.decidir(lectura(p(0, 0)), 0);
  expect(nav.llegadaDicha()).toBe(false);
  nav.decidir(lectura(p(84, 103)), 2000, false); // llegó, pero la voz está ocupada
  expect(nav.estado().llegada).toBe(true);
  expect(nav.llegadaDicha()).toBe(false);
  expect(nav.decidir(null, 4000, true).frase).toBe("Llegaste a Biblioteca.");
  expect(nav.llegadaDicha()).toBe(true);
});

// Parte 3 (voz): "cuánto falta" y el trayecto pedido por voz.
test("restanteM: el largo antes de ubicarse, el largo menos lo avanzado, y 0 al llegar", () => {
  const nav = crearNavegacion(L);
  expect(nav.restanteM()).toBeCloseTo(187, 0);
  nav.decidir(lectura(p(0, 50)), 0);
  expect(nav.restanteM()).toBeCloseTo(137, 0);
  nav.decidir(lectura(p(84, 103)), 2000);
  expect(nav.restanteM()).toBe(0);
});

test("sinInicio: no dice la frase de inicio, pero sí los giros", () => {
  const nav = crearNavegacion(L, { sinInicio: true });
  expect(caminar(nav, [lectura(p(0, 0)), lectura(p(0, 75))])).toEqual([
    { t: 2000, frase: "En 30 metros, la ruta dobla a la derecha." },
  ]);
});

// Prueba en el navegador: la ruta del backend empieza en el nodo de la red más cercano, a veces a 30–45 m de la
// persona. La línea que se sigue empieza en el origen: no dice "te alejaste" al empezar.
test("si el origen queda fuera de la red, la línea empieza en el origen: sin 'te alejaste' y con el tramo extra", () => {
  const fuera: TrayectoGuardado = { ...L, origen: p(-40, 0) };
  expect(largoDelTrayecto(fuera)).toBeCloseTo(227, 0);
  expect(textoResumen(fuera)).toBe("Hacia Biblioteca · 230 m");
  const nav = crearNavegacion(fuera);
  expect(nav.restanteM()).toBeCloseTo(227, 0);
  const frases = caminar(nav, [...rango(-40, 0).map((x) => lectura(p(x, 0))), lectura(p(0, 5))]).map((x) => x.frase);
  expect(frases[0]).toBe("Ruta de 230 metros hasta Biblioteca.");
  expect(frases.some((f) => f?.startsWith("Te alejaste"))).toBe(false);
});

test("una ruta sin tramos no gana un tramo por el origen: sigue sin recorrido", () => {
  const vacia: TrayectoGuardado = { ...L, origen: p(-40, 0), tramos: [] };
  expect(largoDelTrayecto(vacia)).toBe(0);
  expect(crearNavegacion(vacia).decidir(lectura(p(-40, 0)), 0).frase).toBe("Llegaste a Biblioteca.");
});
