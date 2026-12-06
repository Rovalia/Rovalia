import { describe, expect, it } from "vitest";
import { accionesDe, Estabilizador, ETIQUETAS, umbral } from "../../src/relevar/vision";

const det = (clase: string, conf: number) => ({ clase, conf, caja: [0, 0, 1, 1] as [number, number, number, number] });

describe("umbrales", () => {
  it("exige más a rampa que a escalera (el modelo confunde escaleras con rampas)", () => {
    expect(umbral("rampa")).toBeGreaterThan(umbral("escalera"));
    expect(umbral("desconocida")).toBe(0.35);
  });
});

describe("estabilizador", () => {
  it("sugiere una clase vista en 2 de los últimos 4 cuadros, con su mejor confianza", () => {
    const e = new Estabilizador();
    expect(e.agregar([det("escalera", 0.5)])).toEqual([]);
    expect(e.agregar([])).toEqual([]);
    expect(e.agregar([det("escalera", 0.7), det("escalera", 0.4)])).toEqual([{ clase: "escalera", conf: 0.7 }]);
  });
  it("ignora lo que está bajo el umbral", () => {
    const e = new Estabilizador();
    e.agregar([det("escalera", 0.2)]);
    expect(e.agregar([det("escalera", 0.2)])).toEqual([]);
  });
  it("olvida lo que dejó de verse", () => {
    const e = new Estabilizador();
    e.agregar([det("rampa", 0.6)]);
    e.agregar([det("rampa", 0.6)]);
    for (let i = 0; i < 3; i++) e.agregar([]);
    expect(e.agregar([])).toEqual([]);
  });
  it("no sugiere clases sin acción (puerta)", () => {
    const e = new Estabilizador();
    e.agregar([det("puerta", 0.9)]);
    expect(e.agregar([det("puerta", 0.9)])).toEqual([]);
  });
});

describe("acciones", () => {
  it("escalera: punto y tramo no accesible", () => {
    expect(accionesDe("escalera", 0.66)).toEqual([
      { tipo: "punto", punto: "escalera", nota: "cámara 66 %" },
      { tipo: "tramo", cambios: { accesible_silla: "no", motivo: "escalera" } },
    ]);
  });
  it("podotáctil: punto y tramo con guía", () => {
    expect(accionesDe("podotactil", 0.2).map(a => a.tipo)).toEqual(["punto", "tramo"]);
  });
  it("banca: punto y tramo con banca", () => {
    expect(accionesDe("banca", 0.5)).toEqual([
      { tipo: "punto", punto: "banca", nota: "cámara 50 %" },
      { tipo: "tramo", cambios: { banca: true } },
    ]);
  });
  it("pilar: punto", () => {
    expect(accionesDe("pilar", 0.4)).toEqual([{ tipo: "punto", punto: "pilar", nota: "cámara 40 %" }]);
  });
  it("obstáculo: punto «otro» con nota", () => {
    expect(accionesDe("poste", 0.5)).toEqual([{ tipo: "punto", punto: "otro", nota: "Obstáculo: poste (cámara 50 %)" }]);
  });
  it("toda clase con acción tiene etiqueta", () => {
    for (const c of ["escalera", "rampa", "podotactil", "ascensor", "simbolo_accesible", "banca", "pilar", "peldano", "poste"]) {
      expect(ETIQUETAS[c]).toBeTruthy();
      expect(accionesDe(c, 0.5).length).toBeGreaterThan(0);
    }
  });
});
