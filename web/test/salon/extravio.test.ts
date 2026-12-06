import { describe, expect, it } from "vitest";
import { crearExtravio, FUERA_M } from "../../src/salon/extravio";

describe("extravío", () => {
  it("los pasos que no avanzan se suman como vector; al volver se achica", () => {
    const e = crearExtravio();
    e.fuera(90, 0.7);
    e.fuera(90, 0.7);
    expect(e.metros).toBeCloseTo(1.4);
    expect(e.perdido).toBe(false);
    expect(e.desde({ x: 5, y: 6.9 })).toEqual({ x: expect.closeTo(5), y: expect.closeTo(8.3) });
    e.fuera(-90, 0.7);
    expect(e.metros).toBeCloseTo(0.7);
  });
  it(`a ${FUERA_M} m del camino está perdido; borrar lo deja en cero`, () => {
    const e = crearExtravio();
    for (let i = 0; i < 3; i++) e.fuera(180, 0.7);
    expect(e.perdido).toBe(true);
    expect(e.desde({ x: 5, y: 6.9 }).x).toBeCloseTo(2.9);
    e.borrar();
    expect(e.metros).toBe(0);
  });
  it("un paso que avanza casi derecho no corre; uno torcido corre de costado hacia ese lado", () => {
    const e = crearExtravio();
    e.avanzo(20, 0, 0.7);
    expect(e.metros).toBe(0);
    e.avanzo(45, 0, 0.7); // tramo hacia el fondo, torcido a la derecha: +y
    expect(e.desde({ x: 0, y: 0 }).y).toBeCloseTo(0.7 * Math.sin(Math.PI / 4));
    expect(e.desde({ x: 0, y: 0 }).x).toBeCloseTo(0);
    e.avanzo(-135, -90, 0.7); // tramo hacia la izquierda (−y), torcido hacia el escenario: −x
    expect(e.desde({ x: 0, y: 0 }).x).toBeCloseTo(-0.7 * Math.sin(Math.PI / 4));
  });
});
