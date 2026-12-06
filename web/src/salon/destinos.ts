// Los lugares del salón que la demo entiende, y el código que `ruta_recinto` recibe para cada uno.
export type Destino = { codigo: string; nombre: string };

const PUESTOS = 63;

/** Minúsculas, sin tildes y con un espacio entre palabras. */
const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

export function destinoDe(texto: string): Destino | null {
  const t = normalizar(texto);
  if (t.includes("silencios") && t.includes("escenario")) return { codigo: "R13", nombre: "la zona silenciosa del escenario" };
  if (t.includes("silencios")) return { codigo: "A46", nombre: "la zona silenciosa" };
  if (t.includes("peluquer")) return { codigo: "A13", nombre: "la peluquería" };
  if (/\b(escenario|inicio|partida)\b/.test(t)) return { codigo: "R1", nombre: "el escenario" };
  const m = /\b(?:puesto ?(?:a ?)?|a ?)(\d{1,2})\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= PUESTOS) return { codigo: `A${n}`, nombre: `el puesto A ${n}` };
  }
  return null;
}
