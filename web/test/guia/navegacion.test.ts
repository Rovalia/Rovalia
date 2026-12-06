import { describe, expect, test } from "vitest";
import {
  acumulado, crearNavegador, diferencia, maniobras, metros, proyectar, relativo, rumbo, unirRuta, type Punto,
} from "../../src/guia/navegacion";

// Trayecto en L cerca de Providencia: 100 m al norte y luego 100 m al este.
const LAT = -33.42;
const LON = -70.6;
const N = 1 / 111_000; // grados de latitud por metro
const E = 1 / (111_320 * Math.cos(LAT * Math.PI / 180)); // grados de longitud por metro
const en = (norte: number, este: number): Punto => [LON + este * E, LAT + norte * N];
const tramo1: Punto[] = [en(0, 0), en(50, 0), en(100, 0)];
const tramo2: Punto[] = [en(100, 0), en(100, 50), en(100, 100)];
const NORTE = 0;
const ESTE = 90;

describe("geometría", () => {
  test("rumbo, diferencia y relativo", () => {
    expect(rumbo(en(0, 0), en(10, 0))).toBeCloseTo(0, 0);
    expect(rumbo(en(0, 0), en(0, 10))).toBeCloseTo(90, 0);
    expect(diferencia(350, 10)).toBe(20);
    expect(diferencia(10, 350)).toBe(-20);
    expect(relativo(0, 10)).toBe("de frente");
    expect(relativo(90, 0)).toBe("a tu derecha");
    expect(relativo(270, 0)).toBe("a tu izquierda");
    expect(relativo(180, 0)).toBe("detrás de ti");
    expect(relativo(90, null)).toBe("");
  });

  test("une tramos dibujados al revés en una sola línea del origen al destino", () => {
    const ruta = unirRuta([[...tramo1].reverse(), [...tramo2].reverse()]);
    expect(ruta).toHaveLength(5);
    expect(ruta[0]).toEqual(en(0, 0));
    expect(ruta[4]).toEqual(en(100, 100));
    expect(acumulado(ruta)[4]).toBeCloseTo(200, 0);
  });

  test("un solo tramo se orienta desde el origen", () => {
    expect(unirRuta([[...tramo1].reverse()], en(0, 0))[0]).toEqual(en(0, 0));
  });

  test("encuentra el giro a la derecha a los 100 m", () => {
    const ruta = unirRuta([tramo1, tramo2]);
    const m = maniobras(ruta, acumulado(ruta));
    expect(m).toHaveLength(1);
    expect(m[0].giro).toBe("derecha");
    expect(m[0].recorrido).toBeCloseTo(100, 0);
  });

  test("ignora quiebres suaves y une los vértices de una misma esquina", () => {
    const curva = [en(0, 0), en(50, 0), en(100, 10), en(150, 20)]; // ~11°, no es giro
    expect(maniobras(curva, acumulado(curva))).toEqual([]);
    const esquina = [en(0, 0), en(97, 0), en(100, 3), en(100, 100)]; // esquina con chaflán
    expect(maniobras(esquina, acumulado(esquina)).map(m => m.giro)).toEqual(["derecha"]);
  });

  test("proyecta la posición sobre el trayecto", () => {
    const ruta = unirRuta([tramo1, tramo2]);
    const r = proyectar(ruta, acumulado(ruta), en(60, -20));
    expect(r.fuera).toBeCloseTo(20, 0);
    expect(r.recorrido).toBeCloseTo(60, 0);
  });

  test("metros redondea para decir", () => {
    expect(metros(3)).toBe("unos 5 metros");
    expect(metros(37)).toBe("unos 35 metros");
    expect(metros(143)).toBe("unos 140 metros");
    expect(metros(1234)).toBe("unos 1250 metros");
  });
});

describe("navegador", () => {
  const nuevo = (peligros = []) => crearNavegador([tramo1, tramo2], { destino: "Biblioteca", peligros });

  test("acompaña el trayecto: inicio, aviso del giro, giro, cerca y llegada", () => {
    const nav = nuevo();
    const inicio = nav.actualizar(en(0, 0), NORTE, 0);
    expect(inicio.frase).toBe("Trayecto hacia Biblioteca: unos 200 metros. El camino sigue de frente. En unos 100 metros, el camino dobla a la derecha.");
    expect(inicio.urgente).toBe(false);

    expect(nav.actualizar(en(20, 0), NORTE, 1000).frase).toBeNull(); // nada nuevo que decir
    const aviso = nav.actualizar(en(65, 0), NORTE, 2000);
    expect(aviso.frase).toBe("En unos 35 metros, el camino dobla a la derecha.");
    expect(nav.actualizar(en(70, 0), NORTE, 3000).frase).toBeNull(); // no se repite

    const giro = nav.actualizar(en(92, 0), NORTE, 4000);
    expect(giro.frase).toBe("Aquí el camino dobla a la derecha.");
    expect(giro.urgente).toBe(true);

    const despues = nav.actualizar(en(100, 20), ESTE, 5000);
    expect(despues.texto).toBe("El camino sigue de frente. Biblioteca está a unos 80 metros.");

    const cerca = nav.actualizar(en(100, 50), ESTE, 6000);
    expect(cerca.frase).toBe("Biblioteca está a unos 50 metros, de frente.");

    const llegada = nav.actualizar(en(100, 90), ESTE, 7000);
    expect(llegada.frase).toBe("Llegaste a Biblioteca.");
    expect(llegada.llegada).toBe(true);
    expect(nav.actualizar(en(100, 95), ESTE, 8000).frase).toBeNull();
  });

  test("suma el tramo desde el origen y hasta el destino: no empieza 'fuera del trayecto'", () => {
    const nav = crearNavegador([[en(0, 0), en(100, 0)]], { destino: "Biblioteca", origen: en(0, -40), puntoDestino: en(100, 30) });
    expect(nav.total).toBeCloseTo(170, 0);
    const r = nav.actualizar(en(0, -40), ESTE, 0);
    expect(r.fuera).toBe(false);
    expect(r.texto).toBe("El camino sigue de frente. En unos 40 metros, el camino dobla a la izquierda.");
  });

  test("sin brújula describe el camino sin 'a tu derecha'", () => {
    const r = nuevo().actualizar(en(0, 0), null, 0);
    expect(r.texto).toBe("El camino sigue. En unos 100 metros, el camino dobla a la derecha.");
  });

  test("fuera del trayecto dice dónde queda, y lo repite cada 30 s", () => {
    const nav = nuevo();
    nav.actualizar(en(0, 0), NORTE, 0);
    const fuera = nav.actualizar(en(40, -50), NORTE, 1000);
    expect(fuera.frase).toBe("Estás a unos 50 metros del trayecto; el trayecto queda a tu derecha.");
    expect(fuera.urgente).toBe(true);
    expect(fuera.fuera).toBe(true);
    expect(nav.actualizar(en(40, -50), NORTE, 20_000).frase).toBeNull();
    expect(nav.actualizar(en(40, -50), NORTE, 32_000).frase).not.toBeNull();
    expect(nav.actualizar(en(40, -25), NORTE, 33_000).frase).toBeNull(); // entre 18 y 30 m: todavía fuera
    expect(nav.actualizar(en(45, -5), NORTE, 34_000).frase).toMatch(/^De nuevo en el trayecto\./);
  });

  test("avisa una vez cada peligro al acercarse", () => {
    const nav = nuevo([{ id: 1, punto: en(80, 0), texto: "Obra o desvío" }] as never);
    nav.actualizar(en(0, 0), NORTE, 0);
    expect(nav.actualizar(en(40, 0), NORTE, 1000).frase ?? "").not.toMatch(/Atención/);
    const p = nav.actualizar(en(55, 0), NORTE, 2000);
    expect(p.frase).toBe("Atención: Obra o desvío, a unos 25 metros, de frente.");
    expect(p.urgente).toBe(true);
    expect(nav.actualizar(en(60, 0), NORTE, 3000).frase ?? "").not.toMatch(/Atención/);
  });

  test("peligros nuevos durante el recorrido", () => {
    const nav = nuevo();
    nav.actualizar(en(0, 0), NORTE, 0);
    nav.peligros([{ id: "x", punto: en(20, 0), texto: "Vereda rota o desnivel" }]);
    expect(nav.actualizar(en(5, 0), NORTE, 1000).frase).toBe("Atención: Vereda rota o desnivel, a unos 15 metros, de frente.");
  });

  test("recuerda cuánto falta si pasa un minuto sin decir nada", () => {
    const nav = nuevo();
    nav.actualizar(en(0, 0), NORTE, 0);
    expect(nav.actualizar(en(5, 0), NORTE, 30_000).frase).toBeNull();
    expect(nav.actualizar(en(10, 0), NORTE, 61_000).frase).toMatch(/^Faltan unos 190 metros\./);
  });

  test("describe, nunca ordena", () => {
    const nav = nuevo([{ id: 1, punto: en(80, 0), texto: "Obra o desvío" }] as never);
    const frases: string[] = [];
    let t = 0;
    for (const [n, e, r] of [[0, 0, NORTE], [40, -50, NORTE], [45, 0, NORTE], [65, 0, NORTE], [92, 0, NORTE], [100, 50, ESTE], [100, 95, ESTE]] as const) {
      const i = nav.actualizar(en(n, e), r, (t += 40_000));
      frases.push(i.texto, i.frase ?? "");
    }
    const todo = frases.join(" ");
    expect(todo).not.toMatch(/\b(gira|gire|cruza|cruce|camina|camine|avanza|avance|voltea|vuelve al|regresa|sigue recto)\b/i);
    expect(todo.match(/dobla/g)?.length).toBe(todo.match(/camino dobla/g)?.length);
  });
});

describe("trayecto con Metro", () => {
  // 100 m a pie al norte, 1000 m en Metro al este (con un quiebre que no es un giro a pie), 60 m a pie al norte.
  const aPie1: Punto[] = [en(0, 0), en(100, 0)];
  const metro: Punto[] = [en(100, 0), en(100, 500), en(160, 1000)];
  const aPie2: Punto[] = [en(160, 1000), en(220, 1000)];
  const etapa = {
    modo: "metro" as const, linea: "L1", linea_nombre: "Línea 1", direccion: "Los Dominicos", paradas: 3,
    desde: { nombre: "Tobalaba", punto: en(100, 0) }, hasta: { nombre: "Escuela Militar", punto: en(160, 1000) },
    afluencia: "alta",
  };
  const nuevo = () => crearNavegador([aPie1, metro, aPie2], { destino: "Biblioteca", etapas: [etapa] });

  test("ubica la etapa sobre el trayecto y descarta los quiebres del Metro como giros", () => {
    const nav = nuevo();
    expect(nav.viajes[0].inicio).toBeCloseTo(100, 0);
    expect(nav.viajes[0].fin).toBeGreaterThan(1000);
    expect(nav.maniobras.map((m) => m.recorrido).every((r) => r < 90 || r > nav.viajes[0].fin)).toBe(true);
  });

  test("anuncia la estación, describe la línea al llegar, el viaje, la bajada y sigue a pie", () => {
    const nav = nuevo();
    const inicio = nav.actualizar(en(0, 0), NORTE, 0);
    expect(inicio.texto).toBe("El camino sigue de frente. En unos 100 metros, la estación Tobalaba.");
    const aviso = nav.actualizar(en(65, 0), NORTE, 1000);
    expect(aviso.frase).toBe("En unos 35 metros, la estación Tobalaba: ahí el trayecto sigue en Línea 1 del Metro, dirección Los Dominicos.");
    const estacion = nav.actualizar(en(95, 0), NORTE, 2000);
    expect(estacion.frase).toBe("Aquí está la estación Tobalaba. El trayecto sigue en Línea 1 del Metro, dirección Los Dominicos, "
      + "3 estaciones hasta Escuela Militar. Afluencia a esta hora: alta.");
    expect(estacion.urgente).toBe(true);
    // Esperando en el andén (y el GPS que salta bajo tierra): ni "fuera del trayecto" ni nada nuevo.
    expect(nav.actualizar(en(100, 10), ESTE, 3000).frase).toBeNull();
    const viajando = nav.actualizar(en(100, 300), ESTE, 4000);
    expect(viajando.texto).toBe("En Línea 1 del Metro, dirección Los Dominicos. El trayecto deja el Metro en Escuela Militar.");
    expect(viajando.fuera).toBe(false);
    expect(nav.actualizar(en(120, 600), ESTE, 5000).frase).toBe("Se acerca Escuela Militar: ahí el trayecto deja el Metro.");
    const bajada = nav.actualizar(en(160, 995), NORTE, 6000);
    expect(bajada.frase).toBe("La estación Escuela Militar: el trayecto sigue a pie.");
    expect(nav.actualizar(en(220, 1000), NORTE, 7000).llegada).toBe(true);
  });

  test("en micro: parada, y avisa la bajada más cerca", () => {
    const nav = crearNavegador([aPie1, metro, aPie2], {
      destino: "Biblioteca", etapas: [{ ...etapa, modo: "bus", linea: "430", linea_nombre: null, afluencia: null }],
    });
    nav.actualizar(en(0, 0), NORTE, 0);
    expect(nav.actualizar(en(98, 0), NORTE, 1000).frase).toBe(
      "Aquí está la parada Tobalaba. El trayecto sigue en la micro 430, dirección Los Dominicos, 3 paradas hasta Escuela Militar.");
    expect(nav.actualizar(en(120, 600), ESTE, 2000).frase).toBeNull();          // a más de 300 m
    expect(nav.actualizar(en(140, 800), ESTE, 3000).frase).toBe("Se acerca Escuela Militar: ahí el trayecto deja la micro.");
  });

  test("con transporte también describe, nunca ordena", () => {
    const nav = nuevo();
    const frases: string[] = [];
    for (const [n, e, t] of [[0, 0, 0], [65, 0, 1], [95, 0, 2], [100, 300, 3], [120, 600, 4], [160, 995, 5], [220, 1000, 6]] as const) {
      const i = nav.actualizar(en(n, e), NORTE, t * 1000);
      frases.push(i.texto, i.frase ?? "");
    }
    expect(frases.join(" ")).not.toMatch(/\b(sube|suba|súbete|baja|baje|bájate|toma|tome|gira|camina)\b/i);
  });
});

describe("quiebres que no son giros", () => {
  test("al inicio, volver hacia atrás por el origen ajustado a la esquina no se dice", () => {
    // El origen queda 15 m al norte de la esquina; el trayecto baja a la esquina y vuelve a subir.
    const nav = crearNavegador([[en(0, 0), en(100, 0)]], { destino: "Biblioteca", origen: en(15, 0) });
    expect(nav.maniobras.filter((m) => m.giro === "atras")).toEqual([]);
  });
});
