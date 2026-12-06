// web/src/guia/pedidos.ts
// Lo que la persona pide hablando, como lista cerrada. Puro: el texto ya viene del reconocedor.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §3
export type LugarPedido = "pausa" | "bano" | "ascensor" | "banca" | "parada";
export type Pedido =
  | { tipo: "ir"; lugar: LugarPedido }
  | { tipo: "cuanto_falta" | "repite" | "pausa" | "sigue" }
  | { tipo: "no_entendi" };

/**
 * Minúsculas, sin tildes (la ñ queda "n"), sin signos ni "por favor" / "porfa", sin un "Rovalia" al comienzo, con un
 * espacio entre palabras.
 */
export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(por favor|porfa)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^rovalia\b\s*/, "");
}

/**
 * Los lugares van antes que "pausa": "lugar de pausa" es un lugar, no la pausa de la guía. "Silencio" a secas es la
 * pausa de la guía; "punto de silencio" es un lugar.
 */
const LUGARES: [LugarPedido, string[]][] = [
  ["pausa", ["punto de silencio", "lugar de silencio", "zona de silencio", "lugar de pausa", "lugar tranquilo", "lugar de calma", "sala de calma", "safepoint", "safe point"]],
  ["bano", ["bano", "banos"]],
  ["ascensor", ["ascensor", "ascensores", "elevador", "elevadores"]],
  ["banca", ["banca", "bancas", "asiento", "asientos", "sentarme"]],
  ["parada", ["parada", "paradas", "paradero", "paraderos", "micro", "micros", "bus", "buses"]],
];
const CUANTO = ["cuanto falta", "cuanto me falta", "cuanto queda", "cuanto me queda", "cuantos metros", "falta mucho"];
const REPITE = ["repite", "repitelo", "repetir", "que dijiste", "otra vez"];
const PAUSA = ["pausa", "pausar", "detente", "deten", "detenla", "para", "alto", "silencio"];
const SIGUE = ["sigue", "seguir", "continua", "continuar", "reanuda"];

/** La frase aparece con palabras enteras. */
const tiene = (texto: string, frase: string) => ` ${texto} `.includes(` ${frase} `);

function entenderUno(texto: string): Pedido {
  const t = normalizar(texto);
  if (!t) return { tipo: "no_entendi" };
  // "Cuánto falta" y "repite" antes que los lugares: "¿cuánto falta para la parada?", "repite lo del baño".
  if (CUANTO.some((f) => tiene(t, f))) return { tipo: "cuanto_falta" };
  if (REPITE.some((f) => tiene(t, f))) return { tipo: "repite" };
  for (const [lugar, frases] of LUGARES) {
    if (frases.some((f) => tiene(t, f))) return { tipo: "ir", lugar };
  }
  // "Pausa" y "sigue" solo si es todo lo que se dijo, con o sin "la guía".
  const solo = t.replace(/\b(la )?guia\b/g, " ").replace(/\s+/g, " ").trim();
  if (PAUSA.includes(solo)) return { tipo: "pausa" };
  if (SIGUE.includes(solo)) return { tipo: "sigue" };
  return { tipo: "no_entendi" };
}

/** Prueba las alternativas del reconocedor en orden y se queda con la primera que entiende. */
export function entenderPedido(textos: readonly string[]): Pedido {
  for (const texto of textos) {
    const p = entenderUno(texto);
    if (p.tipo !== "no_entendi") return p;
  }
  return { tipo: "no_entendi" };
}
