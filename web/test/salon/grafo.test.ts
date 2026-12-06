import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { desvio, leerPlano, nodoEn, nodosCercanos, type Plano } from "../../src/salon/grafo";

/** plano_recinto real del auditorio (2026-12-06), sin lo que la demo no usa. */
const plano = leerPlano(JSON.parse(readFileSync(resolve(import.meta.dirname, "plano.auditorio.json"), "utf8")))!;
const A13 = { x: 17.8, y: 2.7 };
const R2 = { x: 8.8, y: 6.9 };
const P3 = { x: 11.8, y: 6.9 };
const P4 = { x: 14.8, y: 6.9 };
const xy = (ruta: { puntos: { x: number; y: number }[] }) => ruta.puntos.map((p) => `${p.x},${p.y}`);
const usa = (ruta: { puntos: { x: number; y: number }[] }, a: { x: number; y: number }, b: { x: number; y: number }) => {
  const l = xy(ruta);
  return l.some((p, i) => (p === `${a.x},${a.y}` && l[i + 1] === `${b.x},${b.y}`) || (p === `${b.x},${b.y}` && l[i + 1] === `${a.x},${a.y}`));
};

test("leerPlano: nodos, tramos, zonas con su caja y el margen; null si el cuerpo no sirve", () => {
  expect(plano.nodos.length).toBe(56);
  expect(plano.tramos.length).toBe(97);
  expect(plano.margen).toBe(0.7);
  expect(plano.zonas.find((z) => z.codigo === "peluqueria")).toEqual({
    codigo: "peluqueria",
    tipo: "lugar_con_protocolo",
    severidad: expect.any(Number),
    activa: true,
    caja: [18.4, 1.2, 23.2, 4.2],
  });
  expect(leerPlano(null)).toBeNull();
  expect(leerPlano({ nodos: "x" })).toBeNull();
});

test("nodoEn: el nodo del plano en un punto de la ruta (redondeado a 2 decimales)", () => {
  expect(nodoEn(plano, { x: 8.8, y: 6.9 })?.baliza).toBe("R2");
  expect(nodoEn(plano, { x: 8.83, y: 6.9 })?.baliza).toBe("R2");
  expect(nodoEn(plano, { x: 10.2, y: 6.9 })).toBeNull();
});

test("camino a la peluquería bloqueado entre R2 y el punto siguiente: vuelve a R2 y va por otro pasillo", () => {
  const punto = { x: 10.2, y: 6.9 };
  const ruta = desvio(plano, { punto, salidas: [R2], destino: A13, bloqueados: [[R2, P3]], perfil: "normal" })!;
  expect(ruta.puntos[0]).toEqual({ ...punto, baliza: null });
  expect(ruta.puntos[1]).toEqual({ ...R2, baliza: "R2" });
  expect(ruta.puntos.at(-1)).toMatchObject(A13);
  expect(usa(ruta, R2, P3)).toBe(false);
  expect(ruta.avisos).toEqual([]);
  const largo = ruta.puntos.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - ruta.puntos[i].x, p.y - ruta.puntos[i].y), 0);
  expect(ruta.largo_m).toBeCloseTo(largo, 1);
  expect(ruta.largo_m).toBeGreaterThan(11.8); // lo que quedaba por el camino directo
});

test("si el bloqueo está pasado el próximo punto, puede seguir hasta ahí y doblar", () => {
  const ruta = desvio(plano, { punto: { x: 10.2, y: 6.9 }, salidas: [R2, P3], destino: A13, bloqueados: [[P3, P4]], perfil: "normal" })!;
  expect(ruta.puntos[1]).toMatchObject(P3);
  expect(usa(ruta, P3, P4)).toBe(false);
});

test("los tramos bloqueados antes tampoco se usan", () => {
  const una = desvio(plano, { punto: { x: 10.2, y: 6.9 }, salidas: [R2], destino: A13, bloqueados: [[R2, P3]], perfil: "normal" })!;
  const [a, b] = [una.puntos[1], una.puntos[2]];
  const otra = desvio(plano, { punto: { x: 10.2, y: 6.9 }, salidas: [R2], destino: A13, bloqueados: [[R2, P3], [a, b]], perfil: "normal" })!;
  expect(usa(otra, a, b)).toBe(false);
});

/** Dos caminos de 0,0 a 4,0: directo (4 m) y por arriba (6 m). Una zona tapa el directo. */
const dos = (tipo: string, severidad: number): Plano => ({
  margen: 0.7,
  nodos: [
    { id: 1, x: 0, y: 0, baliza: "R1" },
    { id: 2, x: 4, y: 0, baliza: "R2" },
    { id: 3, x: 0, y: 1, baliza: null },
    { id: 4, x: 4, y: 1, baliza: null },
  ],
  tramos: [
    { source: 1, target: 2, largo_m: 4 },
    { source: 1, target: 3, largo_m: 1 },
    { source: 3, target: 4, largo_m: 4 },
    { source: 4, target: 2, largo_m: 1 },
  ],
  zonas: [{ codigo: "z", tipo, severidad, activa: true, caja: [1.5, -0.2, 2.5, 0.2] }],
});
const pedir = (p: Plano, perfil: string, estado?: Map<string, boolean>) =>
  desvio(p, { punto: { x: 0, y: 0 }, salidas: [{ x: 0, y: 0 }], destino: { x: 4, y: 0 }, bloqueados: [], perfil, estado });

test("mismos costos que el backend: la congestión pesa según el perfil y un accidente excluye el tramo", () => {
  expect(pedir(dos("congestion", 1), "normal")!.largo_m).toBe(4); // 4 × 1,3 < 6
  expect(pedir(dos("congestion", 1), "neuro")!.largo_m).toBe(6); // 4 × 5 > 6
  expect(pedir(dos("accidente", 1), "normal")!.largo_m).toBe(6);
  expect(pedir(dos("accidente", 1), "normal", new Map([["z", false]]))!.largo_m).toBe(4); // la zona se apagó en el panel
  const apagada = dos("accidente", 1);
  apagada.zonas[0].activa = false;
  expect(pedir(apagada, "normal")!.largo_m).toBe(4);
  expect(pedir(apagada, "normal", new Map([["otra", true]]))!.largo_m).toBe(4); // las que el sondeo no trae, como en el plano
  expect(pedir(apagada, "normal", new Map([["z", true]]))!.largo_m).toBe(6); // se prendió después de pedir el plano
});

test("sin otro camino, o con puntos que no están en el plano: null", () => {
  const linea: Plano = {
    margen: 0.7,
    nodos: [{ id: 1, x: 0, y: 0, baliza: "R1" }, { id: 2, x: 4, y: 0, baliza: "R2" }],
    tramos: [{ source: 1, target: 2, largo_m: 4 }],
    zonas: [],
  };
  const o = { punto: { x: 1, y: 0 }, salidas: [{ x: 0, y: 0 }], destino: { x: 4, y: 0 }, perfil: "normal" };
  expect(desvio(linea, { ...o, bloqueados: [] })!.largo_m).toBe(5);
  expect(desvio(linea, { ...o, bloqueados: [[{ x: 0, y: 0 }, { x: 4, y: 0 }]] })).toBeNull();
  expect(desvio(linea, { ...o, bloqueados: [], destino: { x: 9, y: 9 } })).toBeNull();
  expect(desvio(linea, { ...o, bloqueados: [], salidas: [{ x: 2, y: 2 }] })).toBeNull();
});

test("sin bloqueos da el mismo camino que ruta_recinto (R1 → A13, perfil normal)", () => {
  const R1 = { x: 2.2, y: 6.9 };
  const ruta = desvio(plano, { punto: R1, salidas: [R1], destino: A13, bloqueados: [], perfil: "normal" })!;
  expect(xy(ruta).slice(1)).toEqual(["2.2,6.9", "8.8,6.9", "11.8,6.9", "14.8,6.9", "17.8,6.9", "17.8,4.8", "17.8,2.7"]);
  expect(ruta.largo_m).toBe(19.8);
});

test("fuera del camino: la ruta sale de donde está y entra al plano por un nodo cercano", () => {
  const aqui = { x: 9.5, y: 9.2 }; // se fue 2,3 m a la derecha del pasillo central
  const cerca = nodosCercanos(plano, aqui);
  expect(cerca).toHaveLength(3);
  const d = (n: { x: number; y: number }) => Math.hypot(n.x - aqui.x, n.y - aqui.y);
  expect(d(cerca[0])).toBeLessThanOrEqual(d(cerca[2]));
  const ruta = desvio(plano, { punto: aqui, salidas: cerca, destino: A13, bloqueados: [], perfil: "normal" })!;
  expect(ruta.puntos[0]).toMatchObject(aqui);
  expect(cerca.some((n) => n.x === ruta.puntos[1].x && n.y === ruta.puntos[1].y)).toBe(true);
  expect(ruta.puntos[ruta.puntos.length - 1]).toMatchObject(A13);
});
