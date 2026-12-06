// Los lugares del salón que la demo entiende, y el código que `ruta_recinto` recibe para cada uno. Los locales con
// nombre son los de `plano_recinto` (auditorio-demo, 2026-12-06): si el plano cambia, esta tabla se cambia a mano.
export type Destino = { codigo: string; nombre: string };

const PUESTOS = 63;

/**
 * Los locales: código, cómo lo dice la voz, las palabras de su nombre que lo distinguen y otras con las que se lo
 * puede pedir (el rubro, sinónimos). Sin tildes y en minúsculas.
 */
const LOCALES: readonly { codigo: string; nombre: string; palabras: string[]; otras: string[] }[] = [
  { codigo: "A5", nombre: "Peluquería Calma", palabras: ["peluqueria", "calma"], otras: ["pelo", "corte"] },
  { codigo: "A36", nombre: "la enfermería", palabras: ["enfermeria"], otras: ["salud", "auxilios", "medico", "doctor"] },
  { codigo: "A48", nombre: "el cajero automático", palabras: ["cajero", "automatico"], otras: ["plata", "efectivo", "banco"] },
  { codigo: "A59", nombre: "el punto de carga de celulares", palabras: ["carga", "celulares"], otras: ["cargador", "bateria", "enchufe"] },
  { codigo: "A16", nombre: "Café Aromo", palabras: ["cafe", "aromo"], otras: ["cafeteria"] },
  { codigo: "A20", nombre: "Panadería La Espiga", palabras: ["panaderia", "espiga"], otras: [] },
  { codigo: "A28", nombre: "Pan de Masa Madre", palabras: ["pan", "masa", "madre"], otras: ["panaderia"] },
  { codigo: "A7", nombre: "Librería Página Viva", palabras: ["libreria", "pagina", "viva"], otras: [] },
  { codigo: "A26", nombre: "Libros del Sur", palabras: ["libros", "sur"], otras: ["libreria"] },
  { codigo: "A24", nombre: "Empanadas La Fonda", palabras: ["empanadas", "fonda"], otras: ["comida", "comer"] },
  { codigo: "A30", nombre: "Completos El Andén", palabras: ["completos", "anden"], otras: ["comida", "comer"] },
  { codigo: "A3", nombre: "el Taller de Robótica", palabras: ["taller", "robotica"], otras: ["tecnologia"] },
  { codigo: "A34", nombre: "Electro Chispa", palabras: ["electro", "chispa"], otras: [] },
  { codigo: "A39", nombre: "Óptica Mirada", palabras: ["optica", "mirada"], otras: ["lentes", "anteojos"] },
  { codigo: "A45", nombre: "Perfumería Brisa", palabras: ["perfumeria", "brisa"], otras: [] },
  { codigo: "A54", nombre: "Joyería Cuarzo", palabras: ["joyeria", "cuarzo"], otras: ["joyas"] },
  { codigo: "A56", nombre: "Tienda Patitas", palabras: ["patitas"], otras: ["mascotas", "perro", "gato"] },
  { codigo: "A61", nombre: "Zapatería Paso Firme", palabras: ["zapateria", "firme"], otras: [] },
  { codigo: "A63", nombre: "Arcade Ficha", palabras: ["arcade", "ficha"], otras: ["videojuegos", "juegos"] },
  { codigo: "R12", nombre: "la mesa del staff", palabras: ["staff"], otras: ["organizadores", "informaciones", "ayuda"] },
];

/** Minúsculas, sin tildes y con un espacio entre palabras. */
const normalizar = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

/** Las palabras largas valen por su comienzo ("peluquero" pide la peluquería; "celular", los celulares). */
const RAIZ = 5;
const coincide = (dicha: string, clave: string) =>
  dicha === clave || (dicha.length >= RAIZ && clave.length >= RAIZ && dicha.slice(0, RAIZ) === clave.slice(0, RAIZ));

/** El local que más se parece a lo dicho: cada palabra de su nombre vale 2, las otras 1. Con empate, el primero de la tabla. */
function localDe(t: string): Destino | null {
  const dichas = t.split(/[^a-z0-9]+/).filter(Boolean);
  let mejor: { codigo: string; nombre: string } | null = null;
  let puntos = 0;
  for (const l of LOCALES) {
    const cuenta = (claves: string[]) => claves.filter((c) => dichas.some((d) => coincide(d, c))).length;
    const p = 2 * cuenta(l.palabras) + cuenta(l.otras);
    if (p > puntos) [mejor, puntos] = [l, p];
  }
  return mejor && { codigo: mejor.codigo, nombre: mejor.nombre };
}

export function destinoDe(texto: string): Destino | null {
  const t = normalizar(texto);
  if (t.includes("silencio") && t.includes("escenario")) return { codigo: "R13", nombre: "la zona silenciosa del escenario" };
  if (t.includes("silencio")) return { codigo: "A47", nombre: "la zona silenciosa" };
  const local = localDe(t);
  if (local) return local;
  if (/\b(escenario|inicio|partida)\b/.test(t)) return { codigo: "R1", nombre: "el escenario" };
  const m = /\b(?:puesto ?(?:a ?)?|a ?)(\d{1,2})\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= PUESTOS) return { codigo: `A${n}`, nombre: `el puesto A ${n}` };
  }
  return null;
}
