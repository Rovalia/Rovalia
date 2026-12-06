// Modo de la demo en el campus de la UDD (Campus Rector Ernesto Silva Bafalluy, Av. La Plaza 680):
// con `?udd` en la dirección, el mapa queda en el campus y solo se muestran lugares, peligros y
// direcciones de ahí. El resto de Aúna no cambia.

export const MODO_UDD = typeof location !== "undefined" && new URLSearchParams(location.search).has("udd");

type Caja = { oeste: number; sur: number; este: number; norte: number };

/** El campus con sus accesos y las veredas de alrededor (Av. La Plaza, República de Honduras, Génova). */
export const CAMPUS: Caja = { oeste: -70.5050, sur: -33.3945, este: -70.4970, norte: -33.3895 };
export const CENTRO_UDD: [number, number] = [-70.5008, -33.3918];
/** Hasta dónde se puede mover el mapa: un poco más que el campus, para no perder el contexto. */
export const LIMITES_UDD: [[number, number], [number, number]] = [[-70.5090, -33.3970], [-70.4930, -33.3870]];

/** Límite del campus en OpenStreetMap (way 678442880, amenity=university), en sentido del recorrido. */
export const POLIGONO_UDD: [number, number][] = [
  [-70.503404, -33.392561], [-70.503012, -33.392734], [-70.501731, -33.393348], [-70.501464, -33.393062],
  [-70.501293, -33.393147], [-70.501101, -33.392961], [-70.500893, -33.392809], [-70.500382, -33.392572],
  [-70.498399, -33.391712], [-70.498816, -33.391434], [-70.49904, -33.391253], [-70.499575, -33.39076],
  [-70.499796, -33.390518], [-70.500941, -33.391071], [-70.501987, -33.39162], [-70.503001, -33.392254],
  [-70.503318, -33.392471], [-70.503404, -33.392561],
];
/** Margen fuera del límite que todavía cuenta como campus (accesos y veredas pegadas al cierre). */
export const MARGEN_M = 20;

const M_POR_GRADO = 111_195;
const K_LON = Math.cos(-33.392 * Math.PI / 180);

function dentroDelPoligono([x, y]: [number, number], pol: [number, number][]): boolean {
  let dentro = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

function metrosAlBorde([x, y]: [number, number], pol: [number, number][]): number {
  let min = Infinity;
  for (let i = 1; i < pol.length; i++) {
    const ax = (pol[i - 1][0] - x) * K_LON, ay = pol[i - 1][1] - y;
    const bx = (pol[i][0] - x) * K_LON, by = pol[i][1] - y;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy) * M_POR_GRADO);
  }
  return min;
}

export function enCampus(p: [number, number]): boolean {
  const [lon, lat] = p;
  if (lon < CAMPUS.oeste || lon > CAMPUS.este || lat < CAMPUS.sur || lat > CAMPUS.norte) return false;
  return dentroDelPoligono(p, POLIGONO_UDD) || metrosAlBorde(p, POLIGONO_UDD) <= MARGEN_M;
}

type MapaMinimo = {
  addSource(id: string, s: unknown): unknown;
  addLayer(l: unknown): unknown;
};

/** Oscurece todo lo que está fuera del campus y marca su borde. */
export function agregarMascaraUdd(map: MapaMinimo): void {
  if (!MODO_UDD) return;
  const mundo: [number, number][] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  map.addSource("udd-mascara", {
    type: "geojson",
    data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [mundo, [...POLIGONO_UDD].reverse()] } },
  });
  map.addLayer({ id: "udd-fuera", type: "fill", source: "udd-mascara", paint: { "fill-color": "#1f2937", "fill-opacity": 0.55 } });
  map.addLayer({ id: "udd-borde", type: "line", source: "udd-mascara", paint: { "line-color": "#1d4ed8", "line-width": 2.5 } });
}

type Geometria = { type: string; coordinates: unknown };
type Coleccion<F> = { type: "FeatureCollection"; features: F[] } & Record<string, unknown>;

function algunPunto(g: Geometria): [number, number] | null {
  const c = g.coordinates as unknown;
  if (g.type === "Point") return c as [number, number];
  if (g.type === "LineString") return ((c as [number, number][])[0]) ?? null;
  return null;
}

/** En modo UDD, deja solo lo que está en el campus (las líneas, si alguno de sus puntos lo está). */
export function soloCampus<F extends { geometry: Geometria }>(fc: Coleccion<F>): Coleccion<F> {
  if (!MODO_UDD) return fc;
  const dentro = (f: F) => {
    if (f.geometry.type === "LineString") return (f.geometry.coordinates as [number, number][]).some(enCampus);
    const p = algunPunto(f.geometry);
    return p ? enCampus(p) : false;
  };
  return { ...fc, features: fc.features.filter(dentro) };
}

/** En modo UDD, solo direcciones dentro del campus. */
export function direccionesEnCampus<D extends { posicion: [number, number] }>(ds: D[]): D[] {
  return MODO_UDD ? ds.filter(d => enCampus(d.posicion)) : ds;
}

/** Opciones extra del mapa en modo UDD. */
export function opcionesMapaUdd(): Record<string, unknown> {
  return MODO_UDD ? { maxBounds: LIMITES_UDD, minZoom: 15.5, zoom: 16.6 } : {};
}

/** Textos fijos de la página que hablan de Providencia y Las Condes. */
function textosUdd() {
  const buscar = document.getElementById("search") as HTMLInputElement | null;
  if (buscar) buscar.placeholder = "Ej. baño, biblioteca o un edificio del campus";
  for (const p of document.querySelectorAll("p.muted")) {
    if (p.textContent?.includes("solo en Providencia y Las Condes")) p.textContent = "Direcciones de OpenStreetMap (Nominatim), solo dentro del campus.";
    else if (p.textContent?.includes("Lugares de Providencia y Las Condes")) p.textContent = "También puedes tocar el mapa para elegir un destino. Solo se muestran lugares del campus de la UDD.";
  }
  const nota = document.getElementById("map-note");
  if (nota) nota.textContent = "Campus UDD";
  document.title = "Aúna · Campus UDD";
}

if (MODO_UDD && typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", textosUdd);
  else textosUdd();
}
