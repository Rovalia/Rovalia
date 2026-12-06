import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

async function cargar(search: string) {
  vi.stubGlobal("location", { search });
  return import("../../src/cerca/udd");
}

const punto = (lon: number, lat: number) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} });
const linea = (...cs: [number, number][]) => ({ type: "Feature", geometry: { type: "LineString", coordinates: cs }, properties: {} });

describe("modo UDD", () => {
  it("sin ?udd no filtra nada", async () => {
    const u = await cargar("");
    const fc = { type: "FeatureCollection" as const, features: [punto(-70.609, -33.425)] };
    expect(u.MODO_UDD).toBe(false);
    expect(u.soloCampus(fc).features).toHaveLength(1);
    expect(u.opcionesMapaUdd()).toEqual({});
  });

  it("con ?udd deja solo lo del campus", async () => {
    const u = await cargar("?udd");
    const fc = {
      type: "FeatureCollection" as const,
      features: [punto(-70.609, -33.425), punto(-70.5008, -33.3918), linea([-70.52, -33.40], [-70.5008, -33.3918]), linea([-70.6, -33.4], [-70.61, -33.41])],
    };
    expect(u.soloCampus(fc).features).toHaveLength(2);
    expect(u.direccionesEnCampus([{ posicion: [-70.609, -33.425] }, { posicion: [-70.501, -33.392] }])).toHaveLength(1);
    expect(u.opcionesMapaUdd()).toMatchObject({ maxBounds: u.LIMITES_UDD });
  });

  it("usa el límite real del campus: deja fuera el Lider y la Plaza San Miguel de al lado", async () => {
    const u = await cargar("?udd");
    expect(u.enCampus([-70.5008, -33.3918])).toBe(true);      // centro del campus
    expect(u.enCampus([-70.5040, -33.3935])).toBe(false);     // fuera del cierre, a ~60 m
    expect(u.enCampus([-70.50345, -33.39265])).toBe(true);    // pegado al borde (acceso)
  });

  it("el centro está dentro de los límites del mapa", async () => {
    const u = await cargar("?udd");
    const [[o, s], [e, n]] = u.LIMITES_UDD;
    expect(u.CENTRO_UDD[0]).toBeGreaterThan(o); expect(u.CENTRO_UDD[0]).toBeLessThan(e);
    expect(u.CENTRO_UDD[1]).toBeGreaterThan(s); expect(u.CENTRO_UDD[1]).toBeLessThan(n);
    expect(u.enCampus(u.CENTRO_UDD)).toBe(true);
  });
});
