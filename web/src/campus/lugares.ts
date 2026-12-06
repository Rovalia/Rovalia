// Los lugares del campus UDD que la demo exterior entiende (tabla `lugares` de Supabase, 2026-12-06). Si cambian, esta
// tabla se cambia a mano. Mismo criterio que salon/destinos.ts: palabras del nombre valen 2, las otras 1.
export type DestinoCampus = { codigo: string; nombre: string; lat: number; lon: number };

const LUGARES: readonly (DestinoCampus & { palabras: string[]; otras: string[] })[] = [
  { codigo: "biblioteca", nombre: "la biblioteca", lat: -33.3919349, lon: -70.5016494, palabras: ["biblioteca"], otras: ["libros", "estudiar", "silencio", "tranquilo"] },
  { codigo: "subway", nombre: "Subway", lat: -33.3919735, lon: -70.5023029, palabras: ["subway", "sabuey", "sabway"], otras: ["sandwich", "comida", "comer"] },
  { codigo: "spacio1", nombre: "Spacio 1", lat: -33.3915066, lon: -70.5014355, palabras: ["spacio", "espacio", "uno"], otras: [] },
  { codigo: "boost", nombre: "Boost Juice", lat: -33.3923343, lon: -70.5014079, palabras: ["boost", "bus", "juice", "yus"], otras: ["jugo", "jugos", "batido"] },
  { codigo: "lider", nombre: "Líder Express", lat: -33.3903494, lon: -70.4985883, palabras: ["lider", "express"], otras: ["supermercado", "super", "mercado"] },
  { codigo: "caesars", nombre: "Little Caesars", lat: -33.3903007, lon: -70.4986919, palabras: ["little", "caesars", "cesars", "cesar"], otras: ["pizza", "pizzeria"] },
  { codigo: "sakura", nombre: "Sakura Express", lat: -33.3904083, lon: -70.4987749, palabras: ["sakura"], otras: ["sushi", "japones"] },
  { codigo: "salcobrand", nombre: "la farmacia Salcobrand", lat: -33.3901424, lon: -70.498335, palabras: ["salcobrand", "salco"], otras: ["farmacia", "remedios", "remedio"] },
  { codigo: "spid", nombre: "Spid", lat: -33.3902591, lon: -70.5006098, palabras: ["spid", "speed"], otras: [] },
  { codigo: "bano", nombre: "el baño", lat: -33.3906698, lon: -70.4985782, palabras: ["bano", "banos"], otras: ["wc"] },
  { codigo: "plaza", nombre: "la Plaza San Miguel", lat: -33.3902262, lon: -70.5039556, palabras: ["plaza", "miguel"], otras: ["parque"] },
  { codigo: "capilla", nombre: "la capilla", lat: -33.3941009, lon: -70.5043609, palabras: ["capilla", "iglesia"], otras: ["misa", "templo"] },
  { codigo: "paradero", nombre: "el paradero de Avenida La Plaza", lat: -33.3899898, lon: -70.5001639, palabras: ["paradero", "parada"], otras: ["micro", "bus", "locomocion"] },
  { codigo: "areaverde", nombre: "el área verde del campus", lat: -33.3931166, lon: -70.5010504, palabras: ["verde", "pasto", "jardin"], otras: ["descansar", "pausa", "tranquilo"] },
];

const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
const RAIZ = 5;
const coincide = (dicha: string, clave: string) =>
  dicha === clave || (dicha.length >= RAIZ && clave.length >= RAIZ && dicha.slice(0, RAIZ) === clave.slice(0, RAIZ));

export function destinoDe(texto: string): DestinoCampus | null {
  const dichas = normalizar(texto).split(/[^a-z0-9]+/).filter(Boolean);
  let mejor: DestinoCampus | null = null;
  let puntos = 0;
  for (const l of LUGARES) {
    const cuenta = (claves: string[]) => claves.filter((c) => dichas.some((d) => coincide(d, c))).length;
    const p = 2 * cuenta(l.palabras) + cuenta(l.otras);
    if (p > puntos) [mejor, puntos] = [{ codigo: l.codigo, nombre: l.nombre, lat: l.lat, lon: l.lon }, p];
  }
  return mejor;
}

/** Para la frase de ayuda: algunos nombres. */
export const EJEMPLOS = "la biblioteca, Subway, Boost Juice, Spacio 1, el Líder, la farmacia o el baño";
