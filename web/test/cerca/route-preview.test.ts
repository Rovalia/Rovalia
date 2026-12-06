import { expect, test } from "vitest";
import { drawPlacesPreview, drawRoutePreview } from "../../src/cerca/route-preview.js";

type Punto = [number, number];

/** Un canvas falso que anota dónde se dibuja cada círculo y cada etiqueta. */
function canvasFalso(width = 400, height = 300) {
  const circulos: { x: number; y: number; r: number; color: string }[] = [];
  const textos: { texto: string; x: number; y: number }[] = [];
  const trazo: Punto[] = [];
  const context = {
    fillStyle: "", strokeStyle: "", lineWidth: 0, lineJoin: "", lineCap: "", font: "", textAlign: "", textBaseline: "",
    fillRect() {}, beginPath() {}, stroke() {}, fill() {},
    moveTo(x: number, y: number) { trazo.push([x, y]); },
    lineTo(x: number, y: number) { trazo.push([x, y]); },
    arc(x: number, y: number, r: number) { circulos.push({ x, y, r, color: context.fillStyle }); },
    fillText(texto: string, x: number, y: number) { textos.push({ texto, x, y }); },
  };
  const canvas = { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
  return { canvas, circulos, textos, trazo };
}

const dentro = ([x, y]: Punto, width = 400, height = 300) => {
  expect(x).toBeGreaterThanOrEqual(44 - 1e-9);
  expect(x).toBeLessThanOrEqual(width - 44 + 1e-9);
  expect(y).toBeGreaterThanOrEqual(44 - 1e-9);
  expect(y).toBeLessThanOrEqual(height - 44 + 1e-9);
};

const origen: Punto = [-70.61, -33.44];
const destino: Punto = [-70.58, -33.42];
const ruta = {
  origin: origen,
  destination: destino,
  geojson: { features: [{ geometry: { coordinates: [origen, [-70.6, -33.43] as Punto, destino] } }] },
  safepoints: [{ lon: -70.6, lat: -33.43 }],
};

test("Sin contexto 2D no dibuja la vista previa", () => {
  const canvas = { width: 400, height: 300, getContext: () => null } as unknown as HTMLCanvasElement;
  expect(drawRoutePreview(canvas, ruta)).toBe(false);
  expect(drawPlacesPreview(canvas, [{ position: origen, number: 1, access: false }])).toBe(false);
});

test("La ruta queda dentro del margen, con A al suroeste y B al noreste (norte arriba)", () => {
  const { canvas, circulos, textos, trazo } = canvasFalso();
  expect(drawRoutePreview(canvas, ruta)).toBe(true);
  for (const punto of trazo) dentro(punto);
  const a = textos.find(t => t.texto === "A")!;
  const b = textos.find(t => t.texto === "B")!;
  expect(a.x).toBeLessThan(b.x);
  expect(a.y).toBeGreaterThan(b.y);
  // Un círculo chico por cada safepoint y uno grande por A y por B.
  expect(circulos.map(c => c.r)).toEqual([7, 15, 15]);
});

test("La escala respeta la proporción: un grado de longitud mide cos(latitud) grados de latitud", () => {
  const { canvas, trazo } = canvasFalso(1000, 1000);
  const este: Punto = [-70.5, -33.4];
  const norte: Punto = [-70.6, -33.3];
  const centro: Punto = [-70.6, -33.4];
  drawRoutePreview(canvas, {
    origin: centro, destination: centro, safepoints: [],
    geojson: { features: [{ geometry: { coordinates: [centro, este, norte] } }] },
  });
  const [c, e, n] = trazo;
  const haciaEste = e[0] - c[0];
  const haciaNorte = c[1] - n[1];
  expect(haciaEste / haciaNorte).toBeCloseTo(Math.cos(-33.4 * Math.PI / 180), 6);
});

test("Lugares: sin lugares no dibuja; con lugares los numera y distingue los accesibles", () => {
  expect(drawPlacesPreview(canvasFalso().canvas, [])).toBe(false);
  const { canvas, circulos, textos } = canvasFalso();
  expect(drawPlacesPreview(canvas, [
    { position: origen, number: 1, access: true },
    { position: destino, number: 2, access: false },
  ])).toBe(true);
  expect(textos.map(t => t.texto)).toEqual(["1", "2"]);
  expect(circulos[0].color).not.toBe(circulos[1].color);
  for (const c of circulos) dentro([c.x, c.y]);
});

test("Un solo lugar (sin extensión) no divide por cero: queda en el centro", () => {
  const { canvas, circulos } = canvasFalso();
  drawPlacesPreview(canvas, [{ position: origen, number: 1, access: false }]);
  expect(circulos[0].x).toBeCloseTo(200);
  expect(circulos[0].y).toBeCloseTo(150);
});
