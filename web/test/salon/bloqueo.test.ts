import { expect, test } from "vitest";
import { BLOQUEO_MS, BLOQUEO_PAUSA_MS, cierre, crearVigia } from "../../src/salon/bloqueo";

/** La cámara da un cuadro cada ~300 ms: ve cerca desde `desde` hasta `hasta` y devuelve lo que salió, con su hora. */
function cuadros(v: ReturnType<typeof crearVigia>, desde: number, hasta: number, cerca = true, conRuta = true) {
  const salidas: { t: number; que: string }[] = [];
  for (let t = desde; t <= hasta; t += 300) {
    const que = v.ver(cerca, t, conRuta);
    if (que) salidas.push({ t, que });
  }
  return salidas;
}

test("al quedar cerca dice «alto» una vez; si sigue al frente 1,5 s con ruta, el camino está bloqueado", () => {
  const v = crearVigia();
  expect(cuadros(v, 0, 900, false)).toEqual([]);
  expect(cuadros(v, 1200, 6000)).toEqual([
    { t: 1200, que: "alto" },
    { t: 2700, que: "bloqueado" }, // el primer cuadro a 1,5 s o más del «alto»
  ]);
  expect(2700 - 1200).toBeGreaterThanOrEqual(BLOQUEO_MS);
});

test("un parpadeo de la detección (menos de 1 s) no corta la cuenta ni repite «alto»", () => {
  const v = crearVigia();
  expect(cuadros(v, 0, 600)).toEqual([{ t: 0, que: "alto" }]);
  expect(cuadros(v, 900, 1200, false)).toEqual([]);
  expect(cuadros(v, 1500, 1800)).toEqual([{ t: 1500, que: "bloqueado" }]);
});

test("si deja de estar cerca más de 1 s, se olvida: el próximo acercamiento vuelve a decir «alto»", () => {
  const v = crearVigia();
  cuadros(v, 0, 600);
  expect(cuadros(v, 900, 2100, false)).toEqual([]);
  expect(cuadros(v, 2400, 3600)).toEqual([{ t: 2400, que: "alto" }]); // y la cuenta del bloqueo empezó de nuevo
});

test("tras un bloqueo, 8 s sin otro (la persona se está dando vuelta y la cámara todavía lo ve)", () => {
  const v = crearVigia();
  expect(cuadros(v, 0, 1500).at(-1)).toEqual({ t: 1500, que: "bloqueado" });
  expect(v.enPausa(1600)).toBe(true);
  expect(cuadros(v, 1800, 1500 + BLOQUEO_PAUSA_MS - 200)).toEqual([]);
  expect(v.enPausa(1500 + BLOQUEO_PAUSA_MS)).toBe(false);
  expect(cuadros(v, 1500 + BLOQUEO_PAUSA_MS + 100, 1500 + BLOQUEO_PAUSA_MS + 100)).toEqual([{ t: 1500 + BLOQUEO_PAUSA_MS + 100, que: "bloqueado" }]);
});

test("sin ruta no hay bloqueo (solo «alto»); y si no se mira un rato (la persona hablaba), la cuenta no sigue", () => {
  const v = crearVigia();
  expect(cuadros(v, 0, 6000, true, false)).toEqual([{ t: 0, que: "alto" }]);
  const w = crearVigia();
  expect(w.ver(true, 0, true)).toBe("alto");
  expect(w.ver(true, 9000, true)).toBe("alto"); // 9 s sin mirar: es un acercamiento nuevo, no 9 s de bloqueo
});

const A = { x: 0, y: 0 };
const B = { x: 3, y: 0 };
const C = { x: 6, y: 0 };

test("lo que se cierra y por dónde se sale: el obstáculo en el tramo por el que va → solo hacia atrás", () => {
  expect(cierre({ punto: { x: 1, y: 0 }, desde: A, hasta: B }, { desde: A, hasta: B })).toEqual({ cerrados: [[A, B]], salidas: [A] });
});

test("el obstáculo pasado el próximo punto, que está a 1,5 m o menos: puede seguir hasta ahí y doblar", () => {
  expect(cierre({ punto: { x: 2.4, y: 0 }, desde: A, hasta: B }, { desde: B, hasta: C })).toEqual({ cerrados: [[B, C]], salidas: [A, B] });
});

test("si el próximo punto está más lejos, el obstáculo puede estar antes: se cierran los dos tramos y sale hacia atrás", () => {
  expect(cierre({ punto: { x: 1.2, y: 0 }, desde: A, hasta: B }, { desde: B, hasta: C })).toEqual({
    cerrados: [[A, B], [B, C]],
    salidas: [A],
  });
});

test("una silla al frente (nunca llega a «cerca») bloquea a los 1,5 s, sin «alto»; un vistazo no", () => {
  const v = crearVigia();
  const sal: { t: number; que: string }[] = [];
  for (let t = 0; t <= 600; t += 300) { const q = v.ver(false, t, true, true); if (q) sal.push({ t, que: q }); }
  for (let t = 900; t <= 2400; t += 300) v.ver(false, t, true, false); // dejó de verla más de 1 s
  for (let t = 2700; t <= 4500; t += 300) { const q = v.ver(false, t, true, true); if (q) sal.push({ t, que: q }); }
  expect(sal).toEqual([{ t: 4200, que: "bloqueado" }]);
});
