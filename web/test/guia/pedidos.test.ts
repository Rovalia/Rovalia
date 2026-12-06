// web/test/guia/pedidos.test.ts
import { expect, test } from "vitest";
import { entenderPedido, normalizar, type LugarPedido, type Pedido } from "../../src/guia/pedidos";

const ir = (lugar: LugarPedido): Pedido => ({ tipo: "ir", lugar });
const cuanto: Pedido = { tipo: "cuanto_falta" };
const repite: Pedido = { tipo: "repite" };
const pausa: Pedido = { tipo: "pausa" };
const sigue: Pedido = { tipo: "sigue" };
const nada: Pedido = { tipo: "no_entendi" };

test("normalizar: minúsculas, sin tildes, sin signos ni 'por favor'", () => {
  expect(normalizar("¿Dónde hay un BAÑO, por favor?")).toBe("donde hay un bano");
  expect(normalizar("  Llévame   al punto de silencio. ")).toBe("llevame al punto de silencio");
});

test("normalizar: sin 'porfa' y sin un 'Rovalia' al comienzo", () => {
  expect(normalizar("Pausa, porfa")).toBe("pausa");
  expect(normalizar("Rovalia, ¿cuánto falta?")).toBe("cuanto falta");
  expect(normalizar("llévame a Rovalia")).toBe("llevame a rovalia");
});

test.each<[string, Pedido]>([
  ["Llévame al punto de silencio más cercano", ir("pausa")],
  ["llevame al punto de silencio mas cercano", ir("pausa")],
  ["Quiero ir a un lugar de pausa, por favor", ir("pausa")],
  ["lugar de pausa", ir("pausa")],
  ["necesito un lugar tranquilo", ir("pausa")],
  ["¿Dónde hay una sala de calma?", ir("pausa")],
  ["llévame a un lugar de silencio", ir("pausa")],
  ["llévame a un safepoint", ir("pausa")],
  ["¿Dónde hay un baño?", ir("bano")],
  ["BAÑO", ir("bano")],
  ["necesito ir al bano", ir("bano")],
  ["llévame al ascensor del metro", ir("ascensor")],
  ["un elevador", ir("ascensor")],
  ["quiero sentarme", ir("banca")],
  ["¿hay una banca cerca?", ir("banca")],
  ["busco un asiento", ir("banca")],
  ["llévame a la parada", ir("parada")],
  ["¿Dónde está el paradero?", ir("parada")],
  ["para la micro", ir("parada")],
  ["¿Cuánto falta?", cuanto],
  ["cuanto queda", cuanto],
  ["¿cuántos metros faltan?", cuanto],
  ["¿falta mucho?", cuanto],
  ["Repite", repite],
  ["¿qué dijiste?", repite],
  ["otra vez por favor", repite],
  ["Pausa", pausa],
  ["pausa la guía", pausa],
  ["detente", pausa],
  ["para", pausa],
  ["alto", pausa],
  ["sigue", sigue],
  ["continúa la guía", sigue],
  ["reanuda", sigue],
  ["¿Cuánto falta para la parada?", cuanto],
  ["¿falta mucho para el baño?", cuanto],
  ["repite lo del baño", repite],
  ["Silencio", pausa],
  ["silencio la guía", pausa],
  ["detén la guía", pausa],
  ["detenla", pausa],
  ["pausa porfa", pausa],
  ["un baño porfa", ir("bano")],
  ["Rovalia, pausa", pausa],
  ["Rovalia llévame al baño", ir("bano")],
  ["quiero silencio", nada],
  ["hola cómo estás", nada],
  ["", nada],
])("%s", (texto, esperado) => {
  expect(entenderPedido([texto])).toEqual(esperado);
});

test("con alternativas, gana la primera que se entiende", () => {
  expect(entenderPedido(["pausa la gula", "pausa la guía"])).toEqual(pausa);
  expect(entenderPedido(["hola", "dónde hay un baño", "repite"])).toEqual(ir("bano"));
  expect(entenderPedido([])).toEqual(nada);
});
