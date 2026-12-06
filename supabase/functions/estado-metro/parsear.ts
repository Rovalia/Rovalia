// Lógica pura del job estado-metro (sin Deno ni npm:, para testear con node --test).

export type Ascensor = { descripcion: string; disponible: boolean };

// Estaciones del área: stop_id de Croma (etl/data/paradas_red_movilidad.json). En combinaciones,
// cada código separado por '-' es la misma estación en otra línea (metro.cl los trata aparte).
export const ESTACIONES = [
  "AL", "BA-BQ", "BIL", "COL", "EM", "ESN", "ESP", "FCV", "GO", "HM", "IRA-IR", "ISU", "LD", "LE-LEN",
  "LOR", "LPR", "MEY", "MM", "MQ", "NU-NUB", "NUN-NUO", "PB", "PDG", "PEG-PZE", "PV", "RA", "RGR", "SA",
  "SBO", "SI", "TB-TOB", "UC", "VFR",
];

export const codigos = (estacion: string): string[] => estacion.split("-").filter(Boolean);

/** estadoRedDetalle.php → código → abierta (estado == "1"). Cualquier otra forma → mapa vacío. */
export function estadoEstaciones(json: unknown): Map<string, boolean> {
  const m = new Map<string, boolean>();
  if (!json || typeof json !== "object") return m;
  for (const linea of Object.values(json as Record<string, unknown>)) {
    const est = (linea as { estaciones?: unknown })?.estaciones;
    if (!Array.isArray(est)) continue;
    for (const e of est) {
      if (e && typeof e.codigo === "string") m.set(e.codigo, String(e.estado) === "1");
    }
  }
  return m;
}

/** Abierta si todos sus códigos con dato están abiertos; null si ninguno aparece en el estado. */
export function abiertaEstacion(estacion: string, estado: Map<string, boolean>): boolean | null {
  const v = codigos(estacion).filter((c) => estado.has(c)).map((c) => estado.get(c)!);
  return v.length ? v.every(Boolean) : null;
}

const texto = (html: string) =>
  html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/**
 * Bloque tras <strong>Ascensores</strong> hasta <strong>Escaleras</strong> o, si la estación no tiene
 * escaleras mecánicas, hasta el </div> que cierra la lista. null si no está el bloque.
 */
export function ascensoresDeFicha(html: string): Ascensor[] | null {
  const i = html.indexOf("<strong>Ascensores</strong>");
  if (i < 0) return null;
  const fines = [html.indexOf("<strong>Escaleras</strong>", i), html.indexOf("</div>", i)].filter((x) => x >= 0);
  if (!fines.length) return null;
  const j = Math.min(...fines);
  const bloque = html.slice(i + "<strong>Ascensores</strong>".length, j);
  const out: Ascensor[] = [];
  const vistas = new Set<string>();
  for (const parte of bloque.split(/<p\b/).slice(1)) {
    const descripcion = texto("<p" + parte);
    if (!descripcion || vistas.has(descripcion)) continue;
    vistas.add(descripcion);
    const fuera = parte.includes("font-color-rojo") || parte.includes("fa-exclamation-triangle");
    out.push({ descripcion, disponible: !fuera });
  }
  return out.length ? out : null;  // bloque vacío: HTML cambiado, mejor no escribir
}

/** Une las fichas de los códigos de una estación sin repetir; si alguna no se pudo leer → null. */
export function ascensoresEstacion(fichas: (Ascensor[] | null)[]): Ascensor[] | null {
  if (!fichas.length || fichas.some((f) => f === null)) return null;
  const m = new Map<string, Ascensor>();
  for (const f of fichas as Ascensor[][]) for (const a of f) if (!m.has(a.descripcion)) m.set(a.descripcion, a);
  return [...m.values()];
}

export type Fila = {
  estacion: string;
  abierta?: boolean;
  actualizado_en?: string;
  ascensores?: Ascensor[];
  ascensores_actualizado_en?: string;
};

/**
 * Filas a escribir (upsert por estacion), cada una solo con lo que se pudo leer en este ciclo.
 * - JSON de estado ilegible → null: no se escribe nada.
 * - Ficha ilegible → la fila no lleva `ascensores`: se conserva la lista anterior y su hora.
 * - Estación sin dato en el estado → la fila no lleva `abierta`.
 */
export function planificar(estadoJson: unknown, fichas: Map<string, Ascensor[] | null>, ahora: string): Fila[] | null {
  const estado = estadoEstaciones(estadoJson);
  if (estado.size === 0) return null;
  const filas: Fila[] = [];
  for (const [estacion, ascensores] of fichas) {
    const f: Fila = { estacion };
    const abierta = abiertaEstacion(estacion, estado);
    if (abierta !== null) Object.assign(f, { abierta, actualizado_en: ahora });
    if (ascensores !== null) Object.assign(f, { ascensores, ascensores_actualizado_en: ahora });
    if (Object.keys(f).length > 1) filas.push(f);
  }
  return filas;
}
