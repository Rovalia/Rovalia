import { expect, test } from "vitest";
import { crearRecorrido, esConfirmacion, type RutaSalon } from "../../src/salon/recorrido";

/** ruta_recinto real, R1 → A47, perfil normal (2026-12-06), sin lat/lon ni campos que la demo no usa. */
const R1_A47: RutaSalon = {
  largo_m: 14.7,
  avisos: [{ a_m: 13.2, codigo: "silenciosa-a46", puesto: "A46", mensaje: "Cerca tienes una zona silenciosa si necesitas una pausa." }],
  puntos: [
    { x: 2.2, y: 6.9, baliza: "R1" },
    { x: 2.2, y: 9.0, baliza: null },
    { x: 8.8, y: 9.0, baliza: null },
    { x: 11.8, y: 9.0, baliza: null },
    { x: 14.8, y: 9.0, baliza: "R14" },
  ],
};
const nuevo = (ruta = R1_A47) => crearRecorrido({ ruta, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65 });
const pasos = (r: ReturnType<typeof nuevo>, n: number, rumbo: number | null, rodeando = false) =>
  Array.from({ length: n }, () => r.paso(rumbo, rodeando));

test("al empezar dice adónde, cuánto y hacia dónde sale el camino respecto de donde mira", () => {
  expect(nuevo().inicio(0)).toBe("Vamos al puesto A 47, a 15 metros. El camino empieza a tu derecha.");
  expect(nuevo().inicio(90)).toBe("Vamos al puesto A 47, a 15 metros. El camino empieza al frente.");
});

test("el giro se dice una vez, 1,5 m antes del cruce", () => {
  const r = nuevo();
  r.inicio(0);
  expect(r.paso(90)).toEqual(["En el cruce, el camino sigue a tu izquierda."]); // el cruce está a 2,1 m
  expect(pasos(r, 3, 90).flat().filter((f) => !esConfirmacion(f))).toEqual([]);
});

test("caminando en el rumbo de la ruta: aviso a la altura de su puesto y llegada", () => {
  const r = nuevo();
  r.inicio(0);
  pasos(r, 4, 90);
  const dichas: string[] = [];
  let n = 0;
  while (!r.llegado && n++ < 50) dichas.push(...r.paso(0).filter((f) => !esConfirmacion(f)));
  expect(dichas).toEqual([
    "A la altura de A 46: Cerca tienes una zona silenciosa si necesitas una pausa.",
    "Llegaste al puesto A 47.",
  ]);
  expect(r.recorrido).toBeLessThanOrEqual(r.largo);
  expect(r.paso(0)).toEqual([]);
  expect(r.codigoActual()).toBe("A47");
});

test("al llegar dice los avisos que quedaban, antes de la llegada", () => {
  const r = nuevo({ ...R1_A47, avisos: [{ ...R1_A47.avisos[0], a_m: 14.7 }] });
  r.inicio(0);
  pasos(r, 4, 90);
  const dichas = pasos(r, 30, 0).flat();
  expect(dichas.slice(-2)).toEqual([
    "A la altura de A 46: Cerca tienes una zona silenciosa si necesitas una pausa.",
    "Llegaste al puesto A 47.",
  ]);
});

test("si dobla antes de lo estimado (cerca del cruce y en el rumbo del tramo siguiente), pasa el cruce", () => {
  const r = nuevo();
  r.inicio(0);
  r.paso(90); // 0,65 m
  r.paso(0);
  expect(r.recorrido).toBeCloseTo(2.1 + 0.65);
});

test("pasos desviados no avanzan; al cuarto dice hacia dónde sigue el camino", () => {
  const r = nuevo();
  r.inicio(0);
  pasos(r, 4, 90);
  pasos(r, 4, 0);
  const antes = r.recorrido;
  expect(pasos(r, 3, 180).flat()).toEqual([]);
  expect(r.paso(180)).toEqual(["El camino sigue detrás de ti."]);
  expect(r.recorrido).toBe(antes);
  pasos(r, 3, 90);
  expect(r.paso(90)).toEqual(["El camino sigue a tu izquierda."]);
});

test("sin brújula (rumbo null) todo paso avanza", () => {
  const r = nuevo();
  r.inicio(null);
  let n = 0;
  while (!r.llegado) {
    r.paso(null);
    n++;
  }
  expect(n).toBe(22); // 21 pasos = 13,65 m aún quedan más de 1 m hasta 14,7; llega en el paso 22 (14,3 m)
});

test("desde dónde pedir otra ruta: el punto con código más cercano o el destino", () => {
  const ruta: RutaSalon = {
    largo_m: 6,
    avisos: [],
    puntos: [
      { x: 0, y: 0, baliza: "R1" },
      { x: 3, y: 0, baliza: "R2" },
      { x: 6, y: 0, baliza: null },
    ],
  };
  const r = nuevo(ruta);
  r.inicio(0);
  expect(r.codigoActual()).toBe("R1");
  pasos(r, 3, 0); // 1,95 m: más cerca de R2 (3 m) que de R1 (0 m)
  expect(r.codigoActual()).toBe("R2");
  pasos(r, 2, 0); // 3,25 m
  expect(r.codigoActual()).toBe("R2");
});

test("si ya está en el destino, lo dice", () => {
  const r = crearRecorrido({
    ruta: { largo_m: 0, puntos: [{ x: 2.2, y: 6.9, baliza: "R1" }], avisos: [] },
    origen: "R1",
    destino: "R1",
    nombre: "el escenario",
    largoPaso: 0.65,
  });
  expect(r.inicio(0)).toBe("Ya estás en el escenario.");
  expect(r.llegado).toBe(true);
});

test("en un tramo largo confirma cada 1,5 m que va bien (no parece que la guía se calló), y no a 2 m del final", () => {
  const recta: RutaSalon = { largo_m: 20, avisos: [], puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 20, y: 0, baliza: "R9" }] };
  const r = nuevo(recta);
  r.inicio(0);
  const dichas: { en: number; frase: string }[] = [];
  while (!r.llegado) for (const f of r.paso(0)) dichas.push({ en: r.recorrido, frase: f });
  const confirmaciones = dichas.filter((d) => esConfirmacion(d.frase));
  expect(confirmaciones[0]).toEqual({ en: 0.65 * 3, frase: "Vas bien; faltan 18 metros." });
  confirmaciones.forEach((c, i) => {
    const antes = i ? confirmaciones[i - 1].en : 0;
    expect(c.en - antes).toBeGreaterThanOrEqual(1.5);
    expect(c.en - antes).toBeLessThan(1.5 + 0.65);
    expect(20 - c.en).toBeGreaterThan(2);
  });
  expect(confirmaciones.length).toBe(9);
  expect(dichas.at(-1)!.frase).toBe("Llegaste al puesto A 47.");
});

test("rodeando un obstáculo: los pasos fuera del rumbo no son desvío ni hay «Vas bien»; los giros sí se dicen", () => {
  const r = nuevo();
  r.inicio(0);
  expect(pasos(r, 8, 0, true).flat()).toEqual([]); // fuera del primer tramo (va a la derecha): no dice «El camino sigue»
  expect(r.recorrido).toBe(0);
  expect(r.paso(90, true)).toEqual(["En el cruce, el camino sigue a tu izquierda."]);
  const recta: RutaSalon = { largo_m: 20, avisos: [], puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 20, y: 0, baliza: "R9" }] };
  const larga = nuevo(recta);
  larga.inicio(0);
  expect(pasos(larga, 10, 0, true).flat()).toEqual([]);
  expect(larga.paso(0)).toEqual(["Vas bien; faltan 13 metros."]); // terminado el rodeo, confirma enseguida
});

test("el camino cambió: cuánto queda y hacia dónde sigue respecto de donde mira", () => {
  expect(nuevo().reinicio(0)).toBe("El camino cambió: quedan 15 metros; sigue a tu derecha.");
  expect(nuevo().reinicio(90)).toBe("El camino cambió: quedan 15 metros; sigue al frente.");
});

test("una ruta que cambió en el camino empieza con lo ya recorrido: no repite giros ni avisos de antes", () => {
  const r = crearRecorrido({ ruta: R1_A47, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65, recorridoInicial: 5 });
  expect(r.recorrido).toBe(5);
  expect(r.reinicio(0)).toBe("El camino cambió: quedan 10 metros; sigue al frente.");
  const dichas: string[] = [];
  while (!r.llegado) dichas.push(...r.paso(0).filter((f) => !esConfirmacion(f)));
  expect(dichas).toEqual(["A la altura de A 46: Cerca tienes una zona silenciosa si necesitas una pausa.", "Llegaste al puesto A 47."]);
});

test("ultimoCodigo: el último punto con código ya pasado y a cuántos metros está", () => {
  const ruta: RutaSalon = {
    largo_m: 20,
    avisos: [],
    puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 10, y: 0, baliza: "R5" }, { x: 20, y: 0, baliza: "R9" }],
  };
  const r = nuevo(ruta);
  r.inicio(0);
  expect(r.ultimoCodigo()).toEqual({ codigo: "R1", en: 0 });
  while (r.recorrido + 0.65 < 10) r.paso(0); // 9,75 m: todavía antes de R5
  expect(r.ultimoCodigo()).toEqual({ codigo: "R1", en: 0 });
  expect(r.siguienteCodigo()).toEqual({ codigo: "R5", en: 10 });
  r.paso(0);
  expect(r.ultimoCodigo()).toEqual({ codigo: "R5", en: 10 });
  expect(r.siguienteCodigo()).toEqual({ codigo: "R9", en: 20 });
});
