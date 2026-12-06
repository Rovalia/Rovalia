// web/test/guia/sinOrdenes.ts
// Rovalia describe, nunca ordena: ninguna frase manda a moverse.
import { expect } from "vitest";

export const ORDENES = /\b(cruza|baja|sube|camina|avanza|gira|dobla|sigue|vuelve|regresa)\b/i;

export function esperarSinOrdenes(frases: readonly string[]): void {
  expect(frases.length).toBeGreaterThan(0);
  for (const f of frases) expect(f).not.toMatch(ORDENES);
}
