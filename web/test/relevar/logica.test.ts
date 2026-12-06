import { describe, expect, it } from "vitest";
import {
  agregarAlTrazo, Cola, distanciaATramo, esErrorDeRed, metros, resumenCambios, tramoMasCercano, validarCambios,
  type Cambios, type Operacion, type Tramo,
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
