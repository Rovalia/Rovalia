import { describe, expect, it } from "vitest";
import {
  agregarAlTrazo, clasificarPendiente, Cola, distanciaATramo, esErrorDeRed, gradosAPct, inclinacionGrados, Inclinometro,
  metros, resumenCambios, tramoMasCercano, validarCambios,
  estadoObjetivos, marcasCerca,
  type Cambios, type MarcaPunto, type Objetivo, type Operacion, type Tramo,
} from "../../src/relevar/logica";

const tramo = (id: number, coords: [number, number][]): Tramo => ({
  type: "Feature", geometry: { type: "LineString", coordinates: coords },
  properties: { id, accesible_silla: "desconocido" },
});

describe("metros", () => {
  it("mide ~111 m por milésima de grado de latitud", () => {
    expect(metros([-70.5, -33.39], [-70.5, -33.391])).toBeCloseTo(111.2, 0);
  });
  it("corrige la longitud por la latitud de Santiago", () => {
    expect(metros([-70.5, -33.39], [-70.501, -33.39])).toBeCloseTo(92.9, 0);
  });
});

describe("tramo más cercano", () => {
  const a = tramo(1, [[-70.5, -33.39], [-70.499, -33.39]]);
  const b = tramo(2, [[-70.5, -33.3905], [-70.499, -33.3905]]);
  it("mide hasta el segmento, no hasta los vértices", () => {
    expect(distanciaATramo([-70.4995, -33.3901], a)).toBeCloseTo(11.1, 0);
  });
  it("elige el más cercano dentro del radio", () => {
    expect(tramoMasCercano([-70.4995, -33.3904], [a, b], 25)?.properties.id).toBe(2);
  });
  it("no elige nada si todos quedan lejos", () => {
    expect(tramoMasCercano([-70.4995, -33.393], [a, b], 25)).toBeNull();
  });
});

describe("cambios", () => {
  it("acepta lo que el backend acepta", () => {
    expect(validarCambios({ accesible_silla: "no", motivo: "escalera", podotactil: true })).toBe(true);
    expect(validarCambios({ ruido: "alto", gente: "mucha", banca: false, pendiente: "fuerte" })).toBe(true);
  });
  it("rechaza vacío y motivo sin «no accesible»", () => {
    expect(validarCambios({})).toBe(false);
    expect(validarCambios({ motivo: "escalera" } as Cambios)).toBe(false);
    expect(validarCambios({ accesible_silla: "si", motivo: "escalera" })).toBe(false);
  });
  it("resume en palabras", () => {
    expect(resumenCambios({ accesible_silla: "no", motivo: "escalera", podotactil: true }))
      .toBe("No accesible (escalera) · Con guía podotáctil");
  });
});

describe("trazo", () => {
  it("descarta puntos imprecisos y los que no avanzan", () => {
    let t: [number, number][] = [];
    t = agregarAlTrazo(t, [-70.5, -33.39], 5);
    t = agregarAlTrazo(t, [-70.5, -33.39001], 5);     // 1 m: no avanza
    t = agregarAlTrazo(t, [-70.5, -33.3901], 40);     // impreciso
    t = agregarAlTrazo(t, [-70.5, -33.3901], 8);
    expect(t).toEqual([[-70.5, -33.39], [-70.5, -33.3901]]);
  });
});

describe("cola sin conexión", () => {
  const memoria = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const op: Operacion = { tipo: "punto", lat: -33.39, lon: -70.5, punto: "rampa", nota: "" };

  it("guarda y sobrevive a recargar la página", () => {
    const almacen = memoria();
    new Cola(almacen).agregar(op);
    expect(new Cola(almacen).pendientes()).toHaveLength(1);
  });

  it("envía en orden y se detiene en un error de red", async () => {
    const cola = new Cola(memoria());
    cola.agregar(op);
    cola.agregar({ ...op, punto: "ascensor" });
    const enviados: string[] = [];
    const r = await cola.enviar(async o => {
      if (o.tipo === "punto" && o.punto === "ascensor") throw Object.assign(new Error(), { codigo: "sin_conexion" });
      enviados.push(o.tipo === "punto" ? o.punto : o.tipo);
    });
    expect(enviados).toEqual(["rampa"]);
    expect(r).toEqual({ enviadas: 1, descartadas: [] });
    expect(cola.pendientes()).toHaveLength(1);
  });

  it("descarta lo que el backend rechaza y sigue", async () => {
    const cola = new Cola(memoria());
    cola.agregar({ tipo: "tramo", tramo_id: 7, cambios: { banca: true } });
    cola.agregar(op);
    const r = await cola.enviar(async o => {
      if (o.tipo === "tramo") throw Object.assign(new Error(), { codigo: "tramo_desconocido" });
    });
    expect(r.enviadas).toBe(1);
    expect(r.descartadas).toEqual(["tramo_desconocido"]);
    expect(cola.pendientes()).toHaveLength(0);
  });

  it("reconoce los errores de red", () => {
    expect(esErrorDeRed({ codigo: "sin_conexion" })).toBe(true);
    expect(esErrorDeRed({ codigo: "otro" })).toBe(true);
    expect(esErrorDeRed({ codigo: "cambios_invalidos" })).toBe(false);
  });
});

describe("inclinación del terreno", () => {
  it("teléfono plano: 0 %", () => {
    expect(inclinacionGrados(0, 0, 9.81)).toBeCloseTo(0);
  });
  it("suelo con 5° de inclinación: ~8,7 %", () => {
    const r = 5 * Math.PI / 180;
    expect(gradosAPct(inclinacionGrados(0, 9.81 * Math.sin(r), 9.81 * Math.cos(r)))).toBeCloseTo(8.75, 1);
  });
  it("da lo mismo hacia dónde apunte el teléfono, y la pantalla hacia abajo también sirve", () => {
    const r = 3 * Math.PI / 180;
    const g = 9.81 * Math.sin(r), z = 9.81 * Math.cos(r);
    expect(inclinacionGrados(g, 0, z)).toBeCloseTo(3);
    expect(inclinacionGrados(g * 0.6, g * 0.8, -z)).toBeCloseTo(3);
  });
  it("clasifica", () => {
    expect(clasificarPendiente(1.5).pendiente).toBe("plana");
    expect(clasificarPendiente(6).pendiente).toBe("suave");
    expect(clasificarPendiente(10).sugerirNoAccesible).toBe(false);
    expect(clasificarPendiente(14).sugerirNoAccesible).toBe(true);
  });
  it("solo da estable con el teléfono quieto durante la ventana", () => {
    const inc = new Inclinometro(1000, 0.5);
    const r = 4 * Math.PI / 180;
    for (let t = 0; t < 500; t += 50) inc.agregar(t, 0, 9.81 * Math.sin(r), 9.81 * Math.cos(r));
    expect(inc.estado()?.estable).toBe(false);          // todavía no cubre la ventana
    for (let t = 500; t <= 1000; t += 50) inc.agregar(t, 0, 9.81 * Math.sin(r), 9.81 * Math.cos(r));
    expect(inc.estado()).toMatchObject({ estable: true, pct: 7 });
    inc.agregar(1050, 0, 9.81 * Math.sin(r * 3), 9.81 * Math.cos(r * 3));   // lo movieron
    expect(inc.estado()?.estable).toBe(false);
  });
  it("pendiente medida: válida sola, no junto a plana/suave/fuerte", () => {
    expect(validarCambios({ pendiente_pct: 7.3 })).toBe(true);
    expect(validarCambios({ pendiente_pct: 7.3, pendiente: "suave" })).toBe(false);
    expect(validarCambios({ pendiente_pct: 75 })).toBe(false);
    expect(resumenCambios({ pendiente_pct: 7.3 })).toBe("Pendiente 7,3 % (medida)");
  });
});

describe("cola: sin duplicar ni perder marcas", () => {
  const memoria = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const op: Operacion = { tipo: "punto", lat: -33.39, lon: -70.5, punto: "rampa", nota: "" };

  it("cada marca en cola lleva su uid", () => {
    const cola = new Cola(memoria());
    cola.agregar(op);
    cola.agregar(op);
    const [a, b] = cola.pendientes();
    expect(a.uid).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.uid).not.toBe(b.uid);
  });

  it("no pierde una marca agregada mientras se vacía la cola", async () => {
    const cola = new Cola(memoria());
    cola.agregar(op);
    const enviados: string[] = [];
    await cola.enviar(async o => {
      enviados.push(o.tipo === "punto" ? o.punto : "");
      if (enviados.length === 1) cola.agregar({ ...op, punto: "ascensor" });   // marcada durante el envío
    });
    expect(enviados).toEqual(["rampa", "ascensor"]);
    expect(cola.pendientes()).toHaveLength(0);
  });

  it("un reintento manda el mismo uid", async () => {
    const cola = new Cola(memoria());
    cola.agregar(op);
    const uids: (string | undefined)[] = [];
    await cola.enviar(async o => { uids.push(o.uid); throw Object.assign(new Error(), { codigo: "sin_conexion" }); });
    await cola.enviar(async o => { uids.push(o.uid); });
    expect(uids[0]).toBe(uids[1]);
  });
});

describe("objetivos por relevar", () => {
  const o: Objetivo = { type: "Feature", geometry: { type: "Point", coordinates: [-70.5, -33.39] },
    properties: { nombre: "Edificio X", tipo: "edificio", revisar: [], fuente: "prueba" } };
  const rampa: MarcaPunto = { p: [-70.5, -33.3902], punto: "rampa" };        // 22 m
  const lejos: MarcaPunto = { p: [-70.5, -33.3905], punto: "ascensor" };     // 56 m
  it("cuenta por tipo las marcas a menos de 30 m", () => {
    expect(marcasCerca(o, [rampa, rampa, lejos])).toEqual({ rampa: 2 });
  });
  it("marca hecho solo si hay alguna cerca", () => {
    expect(estadoObjetivos([o], [lejos])[0].properties.hecho).toBe(false);
    expect(estadoObjetivos([o], [rampa])[0].properties.hecho).toBe(true);
  });
  it("el archivo publicado tiene objetivos válidos dentro del campus", async () => {
    const fs = await import("node:fs");
    const fc = JSON.parse(fs.readFileSync(new URL("../../public/relevar/objetivos-udd.geojson", import.meta.url), "utf-8"));
    expect(fc.features.length).toBeGreaterThan(30);
    for (const f of fc.features as Objetivo[]) {
      const [lon, lat] = f.geometry.coordinates;
      expect(lon).toBeGreaterThan(-70.505); expect(lon).toBeLessThan(-70.497);
      expect(lat).toBeGreaterThan(-33.3945); expect(lat).toBeLessThan(-33.3895);
      expect(f.properties.nombre).not.toMatch(/\uFFFD/);
    }
  });
});
