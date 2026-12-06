// Tipos de route-preview.js (la vista previa en canvas de una ruta o de una lista de lugares).
type Punto = [number, number];

export type RutaParaVistaPrevia = {
  origin: Punto;
  destination: Punto;
  geojson: { features: { geometry: { coordinates: Punto[] } }[] };
  safepoints: { lon: number; lat: number }[];
};

export type LugarParaVistaPrevia = { position: Punto; number: number; access: boolean };

/** Dibuja la ruta (con A, B y las pausas). Devuelve false si no hay contexto 2D. */
export declare function drawRoutePreview(canvas: HTMLCanvasElement, route: RutaParaVistaPrevia): boolean;
/** Dibuja los lugares numerados. Devuelve false si no hay lugares o contexto 2D. */
export declare function drawPlacesPreview(canvas: HTMLCanvasElement, places: LugarParaVistaPrevia[]): boolean;
