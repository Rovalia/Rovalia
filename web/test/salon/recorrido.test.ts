import { expect, test } from "vitest";
import { crearRecorrido, esConfirmacion, esPrescindible, type RutaSalon } from "../../src/salon/recorrido";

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
/** ruta_recinto real, R1 → A13 (la peluquería), perfil normal (2026-12-06): 15,6 m al fondo, giro a la izquierda, 4,2 m. */
const R1_A13: RutaSalon = {
  largo_m: 19.8,
  avisos: [
    { a_m: 18.8, codigo: "congestion-a2", puesto: "A13", mensaje: "Más adelante hay mucha gente. La ruta te lleva por un pasillo más tranquilo." },
    { a_m: 18.8, codigo: "peluqueria", puesto: "A13", mensaje: "Cerca tienes la peluquería con protocolo para personas neurodivergentes." },
  ],
  puntos: [
    { x: 2.2, y: 6.9, baliza: "R1" },
    { x: 8.8, y: 6.9, baliza: "R2" },
    { x: 11.8, y: 6.9, baliza: null },
    { x: 14.8, y: 6.9, baliza: null },
    { x: 17.8, y: 6.9, baliza: "R4" },
    { x: 17.8, y: 4.8, baliza: null },
    { x: 17.8, y: 2.7, baliza: null },
  ],
};
/** Centro del puesto A13 en plano_recinto: (18,4–20,2) × (3,3–4,2). */
const CENTRO_A13 = { x: 19.3, y: 3.75 };
const peluqueria = (lugar: { x: number; y: number } | null = CENTRO_A13) =>
  crearRecorrido({ ruta: R1_A13, origen: "R1", destino: "A13", nombre: "la peluquería", largoPaso: 0.65, lugar });
/** Camina con `rumbo` hasta que diga «Ahora, gira…» (o 60 pasos) y devuelve todo lo dicho. */
const hastaElGiro = (r: ReturnType<typeof peluqueria>, rumbo: number) => {
  const dichas: string[] = [];
  for (let i = 0; i < 60 && !dichas.some((f) => f.startsWith("Ahora")); i++) dichas.push(...r.paso(rumbo));
  return dichas;
};
const nuevo = (ruta = R1_A47) => crearRecorrido({ ruta, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65 });
const pasos = (r: ReturnType<typeof nuevo>, n: number, rumbo: number | null, rodeando = false) =>
  Array.from({ length: n }, () => r.paso(rumbo, rodeando));

test("al empezar dice adónde, cuánto y el plan entero: cada tramo con sus metros y hacia dónde gira", () => {
  expect(nuevo().inicio(0)).toBe(
    "Vamos al puesto A 47, a 15 metros. Gira a tu derecha y camina unos 2 metros; ahí giras a tu izquierda y caminas unos 13 metros más.",
  );
  expect(nuevo().inicio(90)).toBe(
    "Vamos al puesto A 47, a 15 metros. Camina derecho unos 2 metros; ahí giras a tu izquierda y caminas unos 13 metros más.",
  );
  expect(nuevo().inicio(-90)).toMatch(/^Vamos al puesto A 47, a 15 metros\. Date vuelta y camina unos 2 metros;/);
  expect(peluqueria().inicio(0)).toBe(
    "Vamos a la peluquería, a 20 metros. Camina derecho unos 16 metros; ahí giras a tu izquierda y caminas unos 4 metros más.",
  );
});

test("el plan dice hasta tres tramos; si hay más, que sigue indicando", () => {
  const zigzag: RutaSalon = {
    largo_m: 8,
    avisos: [],
    puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 2, y: 0, baliza: null }, { x: 2, y: 2, baliza: null }, { x: 4, y: 2, baliza: null }, { x: 4, y: 4, baliza: "R9" }],
  };
  expect(nuevo(zigzag).inicio(0)).toBe(
    "Vamos al puesto A 47, a 8 metros. Camina derecho unos 2 metros; ahí giras a tu derecha y caminas unos 2 metros más; " +
      "ahí giras a tu izquierda y caminas unos 2 metros más; después te sigo indicando.",
  );
  const corta: RutaSalon = { largo_m: 1.2, avisos: [], puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 1.2, y: 0, baliza: "R9" }] };
  expect(nuevo(corta).inicio(0)).toBe("Vamos al puesto A 47, a 1 metro. Camina derecho 1 metro.");
});

test("cuenta regresiva al giro: «Vas bien» dice cuánto falta para girar, aviso a 3 m y «Ahora» en el cruce", () => {
  const r = peluqueria();
  r.inicio(0);
  const dichas = hastaElGiro(r, 0);
  expect(dichas[0]).toBe("Vas bien; en 14 metros giras a tu izquierda."); // 3 pasos: 1,95 m; el giro, a 15,6 m
  expect(dichas.filter((f) => !esConfirmacion(f))).toEqual(["En 3 metros giras a tu izquierda.", "Ahora, gira a tu izquierda."]);
  expect(dichas.filter(esConfirmacion).every((f) => /^Vas bien; en \d+ metros? giras a tu izquierda\.$/.test(f))).toBe(true);
  expect(r.recorrido).toBeCloseTo(15.6); // «Ahora» a medio paso o menos del cruce
});

test("si el giro está a 3 m o menos del comienzo, el plan ya lo dijo: solo «Ahora» en el cruce", () => {
  const r = nuevo();
  r.inicio(90);
  expect(pasos(r, 2, 90).flat()).toEqual([]);
  expect(r.paso(90)).toEqual(["Ahora, gira a tu izquierda."]); // 1,95 m: a medio paso del cruce (2,1 m)
  expect(r.paso(0)).toEqual(["Ahí. Sigue derecho."]); // giró y dio un paso antes que la brújula: igual sabe que va bien
  expect(r.girando).toBe(false);
  expect(pasos(r, 3, 0).flat().filter((f) => !esConfirmacion(f))).toEqual([]);
});

test("llegando a la peluquería: los avisos y de qué lado queda el puesto (según el último tramo)", () => {
  const r = peluqueria();
  r.inicio(0);
  hastaElGiro(r, 0);
  const dichas: string[] = [];
  for (let i = 0; i < 20 && !r.llegado; i++) dichas.push(...r.paso(-90).filter((f) => !esPrescindible(f)));
  expect(dichas).toEqual([
    "A la altura de A 13: Más adelante hay mucha gente. La ruta te lleva por un pasillo más tranquilo.",
    "A la altura de A 13: Cerca tienes la peluquería con protocolo para personas neurodivergentes.",
    "Llegaste: la peluquería está a tu derecha.",
  ]);
});

test("sin el plano del salón (o un destino sin puesto), la llegada no dice el lado", () => {
  const r = peluqueria(null);
  r.inicio(0);
  hastaElGiro(r, 0);
  const dichas: string[] = [];
  for (let i = 0; i < 20 && !r.llegado; i++) dichas.push(...r.paso(-90));
  expect(dichas.at(-1)).toBe("Llegaste a la peluquería.");
});

test("guía del giro con la brújula: espera, corrige cada 4 s y dice «Ahí» al quedar en el rumbo", () => {
  const r = peluqueria();
  r.inicio(0);
  expect(r.girando).toBe(false);
  hastaElGiro(r, 0);
  expect(r.girando).toBe(true);
  expect(r.orientar(0, 1000)).toEqual([]); // recién pedido: le da tiempo
  expect(r.orientar(0, 4900)).toEqual([]);
  expect(r.orientar(0, 5000)).toEqual(["Gira a tu izquierda."]); // 90° de diferencia
  expect(r.orientar(-40, 6000)).toEqual([]); // no insiste antes de 4 s
  expect(r.orientar(-40, 9000)).toEqual(["Un poco más a tu izquierda."]);
  expect(r.orientar(-130, 13000)).toEqual(["Un poco más a tu derecha."]); // se pasó
  expect(r.orientar(-75, 13100)).toEqual(["Ahí. Sigue derecho."]);
  expect(r.girando).toBe(false);
  expect(r.orientar(0, 20000)).toEqual([]);
});

test("guía del giro: «Date vuelta» si mira al revés; sin brújula o rodeando un obstáculo, nada", () => {
  const r = peluqueria();
  r.inicio(0);
  hastaElGiro(r, 0);
  expect(r.orientar(null, 0)).toEqual([]);
  expect(r.orientar(90, 0)).toEqual([]);
  expect(r.orientar(90, 4000)).toEqual(["Date vuelta."]);
  expect(r.orientar(90, 9000, true)).toEqual([]); // rodeando: ni corrige
  expect(r.orientar(90, 10000)).toEqual([]); // y el reloj vuelve a empezar al terminar el rodeo
  expect(r.orientar(90, 13000)).toEqual(["Date vuelta."]);
});

test("el comienzo que pide girar también guía el giro; el que sale al frente, no", () => {
  const r = nuevo();
  r.inicio(0); // el camino sale a la derecha
  expect(r.girando).toBe(true);
  expect(r.orientar(80, 0)).toEqual(["Ahí. Sigue derecho."]);
  const recto = nuevo();
  recto.inicio(90);
  expect(recto.girando).toBe(false);
  const sinBrujula = nuevo();
  sinBrujula.inicio(null);
  expect(sinBrujula.girando).toBe(false);
});

test("las correcciones del giro y «Vas bien» se pueden perder; el resto de las frases, no", () => {
  for (const f of ["Vas bien; faltan 3 metros.", "Un poco más a tu izquierda.", "Gira a tu derecha.", "Date vuelta."]) expect(esPrescindible(f)).toBe(true);
  for (const f of ["Ahí. Sigue derecho.", "Ahora, gira a tu izquierda.", "En 3 metros giras a tu derecha.", "Gira a tu derecha y camina unos 2 metros."])
    expect(esPrescindible(f)).toBe(false);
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
  expect(r.paso(0)).toEqual(["Ahí. Sigue derecho."]); // ya giró: ni «Ahora» ni guía del giro
  expect(r.recorrido).toBeCloseTo(2.1 + 0.65);
  expect(r.girando).toBe(false);
  expect(pasos(r, 3, 0).flat().filter((f) => !esConfirmacion(f))).toEqual([]);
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
  expect(r.girando).toBe(true); // y guía hasta que vuelva al rumbo
  expect(r.orientar(5, 0)).toEqual(["Ahí. Sigue derecho."]);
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
  expect(pasos(r, 2, 90, true).flat()).toEqual([]);
  expect(r.paso(90, true)).toEqual(["Ahora, gira a tu izquierda."]);
  const recta: RutaSalon = { largo_m: 20, avisos: [], puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 20, y: 0, baliza: "R9" }] };
  const larga = nuevo(recta);
  larga.inicio(0);
  expect(pasos(larga, 10, 0, true).flat()).toEqual([]);
  expect(larga.paso(0)).toEqual(["Vas bien; faltan 13 metros."]); // terminado el rodeo, confirma enseguida
});

test("el camino cambió: cuánto queda y el plan desde donde va, respecto de donde mira", () => {
  expect(nuevo().reinicio(0)).toBe(
    "El camino cambió: quedan 15 metros. Gira a tu derecha y camina unos 2 metros; ahí giras a tu izquierda y caminas unos 13 metros más.",
  );
  expect(nuevo().reinicio(90)).toBe(
    "El camino cambió: quedan 15 metros. Camina derecho unos 2 metros; ahí giras a tu izquierda y caminas unos 13 metros más.",
  );
});

test("una ruta que cambió en el camino empieza con lo ya recorrido: no repite giros ni avisos de antes", () => {
  const r = crearRecorrido({ ruta: R1_A47, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65, recorridoInicial: 5 });
  expect(r.recorrido).toBe(5);
  expect(r.reinicio(0)).toBe("El camino cambió: quedan 10 metros. Camina derecho unos 10 metros.");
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

test("guía del giro: tras 3 pasos que avanzan en el tramo nuevo deja de corregir (la brújula puede estar corrida)", () => {
  const r = peluqueria();
  r.inicio(0);
  hastaElGiro(r, 0);
  pasos(r, 2, -55);
  expect(r.girando).toBe(true);
  r.paso(-55);
  expect(r.girando).toBe(false);
  expect(r.orientar(-55, 0)).toEqual([]);
  expect(r.orientar(-55, 10000)).toEqual([]);
});

test("guía del giro con la voz ocupada: «Ahí» sale igual; las correcciones esperan 4 s desde que la voz calla", () => {
  const r = peluqueria();
  r.inicio(0);
  hastaElGiro(r, 0);
  expect(r.orientar(0, 0)).toEqual([]);
  expect(r.orientar(0, 3000, false, false)).toEqual([]); // ocupada: no corrige
  expect(r.orientar(0, 4000)).toEqual([]); // 1 s desde que calló
  expect(r.orientar(0, 7000)).toEqual(["Gira a tu izquierda."]);
  expect(r.orientar(-80, 7100, false, false)).toEqual(["Ahí. Sigue derecho."]);
});

test("dos giros cerca: se avisa solo el próximo, en orden", () => {
  const ruta: RutaSalon = {
    largo_m: 20.6,
    avisos: [],
    puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 10, y: 0, baliza: null }, { x: 10, y: 0.6, baliza: null }, { x: 20, y: 0.6, baliza: "R9" }],
  };
  const r = nuevo(ruta);
  r.inicio(0);
  const dichas: string[] = [];
  for (let i = 0; i < 17; i++) dichas.push(...r.paso(null).filter((f) => !esConfirmacion(f)));
  expect(dichas).toEqual(["En 3 metros giras a tu derecha.", "Ahora, gira a tu derecha.", "Ahora, gira a tu izquierda."]);
});

test("si al pasar el cruce antes de tiempo ya toca el giro siguiente, solo «Ahora» (no «Ahí. Sigue derecho»)", () => {
  const ruta: RutaSalon = {
    largo_m: 8.8,
    avisos: [],
    puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 3, y: 0, baliza: null }, { x: 3, y: 0.8, baliza: null }, { x: 8, y: 0.8, baliza: "R9" }],
  };
  const r = nuevo(ruta);
  r.inicio(0);
  pasos(r, 3, 0); // 1,95 m
  expect(r.paso(90)).toEqual(["Ahora, gira a tu izquierda."]); // pasa el cruce de los 3 m; el siguiente, a 3,8 m
});

test("un último tramo de menos de 1 m no es un giro y el lado se mide desde el tramo por el que llega", () => {
  const ruta: RutaSalon = { largo_m: 10.5, avisos: [], puntos: [{ x: 0, y: 0, baliza: "R1" }, { x: 10, y: 0, baliza: null }, { x: 10, y: 0.5, baliza: null }] };
  const r = crearRecorrido({ ruta, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65, lugar: { x: 10, y: 1.2 } });
  expect(r.inicio(0)).toBe("Vamos al puesto A 47, a 11 metros. Camina derecho unos 11 metros.");
  const dichas: string[] = [];
  while (!r.llegado) dichas.push(...r.paso(0).filter((f) => !esPrescindible(f)));
  expect(dichas).toEqual(["Llegaste: el puesto A 47 está a tu derecha."]);
});

test("cambio de camino justo antes de un giro: el plan empieza por el giro y no repite «Ahora»", () => {
  const r = crearRecorrido({ ruta: R1_A47, origen: "R1", destino: "A47", nombre: "el puesto A 47", largoPaso: 0.65, recorridoInicial: 1.9 });
  expect(r.reinicio(90)).toBe("El camino cambió: quedan 13 metros. Gira a tu izquierda y camina unos 13 metros.");
  expect(r.girando).toBe(true);
  expect(r.paso(0)).toEqual(["Ahí. Sigue derecho."]);
});

test("el lugar puede llegar después de crear la ruta (el plano tarda): se mira al llegar", () => {
  let lugar: { x: number; y: number } | undefined;
  const r = crearRecorrido({ ruta: R1_A13, origen: "R1", destino: "A13", nombre: "la peluquería", largoPaso: 0.65, lugar: () => lugar });
  r.inicio(0);
  lugar = CENTRO_A13;
  hastaElGiro(r, 0);
  const dichas: string[] = [];
  for (let i = 0; i < 20 && !r.llegado; i++) dichas.push(...r.paso(-90));
  expect(dichas.at(-1)).toBe("Llegaste: la peluquería está a tu derecha.");
});

test("sin brújula (un paso con rumbo null) no queda girando", () => {
  const r = peluqueria();
  r.inicio(0);
  hastaElGiro(r, 0);
  r.paso(null);
  expect(r.girando).toBe(false);
});

test("posicion: dónde va en el plano y entre qué puntos; frente: el tramo que queda adelante sobre la ruta", () => {
  const r = peluqueria();
  r.inicio(0);
  expect(r.posicion()).toEqual({ punto: { x: 2.2, y: 6.9 }, desde: R1_A13.puntos[0], hasta: R1_A13.puntos[1] });
  pasos(r, 12, 0); // 7,8 m: x = 10,0, entre R2 (8,8) y el punto de 11,8
  const p = r.posicion()!;
  expect(p.punto.x).toBeCloseTo(10.0);
  expect(p.punto.y).toBeCloseTo(6.9);
  expect([p.desde, p.hasta]).toEqual([R1_A13.puntos[1], R1_A13.puntos[2]]);
  expect(r.frente(1.5)).toEqual({ desde: R1_A13.puntos[1], hasta: R1_A13.puntos[2] }); // 9,3 m: el mismo tramo
  expect(r.frente(2.5)).toEqual({ desde: R1_A13.puntos[2], hasta: R1_A13.puntos[3] }); // 10,3 m: el siguiente
  hastaElGiro(r, 0);
  pasos(r, 5, -90); // casi al final
  expect(r.frente(5)).toEqual({ desde: R1_A13.puntos[5], hasta: R1_A13.puntos[6] }); // no pasa del último tramo
});

test("enRumbo: mira hacia donde sigue la ruta (o hacia el tramo siguiente, cerca del cruce); sin brújula, sí", () => {
  const r = peluqueria();
  r.inicio(0);
  expect(r.enRumbo(10)).toBe(true);
  expect(r.enRumbo(-90)).toBe(false);
  expect(r.enRumbo(180)).toBe(false);
  expect(r.enRumbo(null)).toBe(true);
  pasos(r, 23, 0); // 14,95 m: a menos de 1,5 m del cruce (15,6 m)
  expect(r.enRumbo(-90)).toBe(true);
});

test("el camino cambió por un obstáculo: el mismo plan con otro comienzo", () => {
  expect(nuevo().reinicio(90, "Camino bloqueado. Vamos por otro lado")).toBe(
    "Camino bloqueado. Vamos por otro lado: quedan 15 metros. Camina derecho unos 2 metros; ahí giras a tu izquierda y caminas unos 13 metros más.",
  );
});

test("un paso torcido avanza solo lo que va en el rumbo del tramo; sin brújula, entero", () => {
  const r = peluqueria();
  r.inicio(0);
  r.paso(0);
  expect(r.recorrido).toBeCloseTo(0.65);
  r.paso(45);
  expect(r.recorrido).toBeCloseTo(0.65 + 0.65 * Math.cos(Math.PI / 4));
  const antes = r.recorrido;
  r.paso(null);
  expect(r.recorrido).toBeCloseTo(antes + 0.65);
});
