// web/test/guia/atender.test.ts
import { expect, test } from "vitest";
import { atenderPedido, FRASE_NO_ENTENDI, todasLasFrasesAtender, type EstadoPedido } from "../../src/guia/atender";
import { esperarSinOrdenes } from "./sinOrdenes";

const estado = (cambios: Partial<EstadoPedido> = {}): EstadoPedido => ({
  activo: true, restanteM: 318, destino: "Biblioteca", ultimaFrase: "Silla en el camino.", enLinea: true, ...cambios,
});

test("cuánto falta: con trayecto, la distancia redondeada como en la navegación", () => {
  expect(atenderPedido({ tipo: "cuanto_falta" }, estado())).toEqual({ decir: "Faltan 320 metros hasta Biblioteca.", accion: null });
});

test("cuánto falta: ya llegó (restanteM 0)", () => {
  expect(atenderPedido({ tipo: "cuanto_falta" }, estado({ restanteM: 0 }))).toEqual({ decir: "Llegaste a Biblioteca.", accion: null });
});

test("cuánto falta: sin trayecto", () => {
  expect(atenderPedido({ tipo: "cuanto_falta" }, estado({ restanteM: null, destino: null }))).toEqual({
    decir: "No hay un trayecto en curso.", accion: null,
  });
});

test("repite: la última frase, o que todavía no dijo nada", () => {
  expect(atenderPedido({ tipo: "repite" }, estado())).toEqual({ decir: "Silla en el camino.", accion: null });
  expect(atenderPedido({ tipo: "repite" }, estado({ ultimaFrase: null }))).toEqual({ decir: "Todavía no dije nada.", accion: null });
});

test("pausa: activa se pausa; en pausa lo dice", () => {
  expect(atenderPedido({ tipo: "pausa" }, estado())).toEqual({ decir: "Guía en pausa.", accion: "pausar" });
  expect(atenderPedido({ tipo: "pausa" }, estado({ activo: false }))).toEqual({ decir: "La guía ya está en pausa.", accion: null });
});

test("sigue: en pausa empieza (sin frase: empezar dice su inicio); activa lo dice", () => {
  expect(atenderPedido({ tipo: "sigue" }, estado({ activo: false }))).toEqual({ decir: null, accion: "seguir" });
  expect(atenderPedido({ tipo: "sigue" }, estado())).toEqual({ decir: "La guía ya está funcionando.", accion: null });
});

test("ir: sin conexión no busca; con conexión dice qué busca y busca", () => {
  expect(atenderPedido({ tipo: "ir", lugar: "bano" }, estado({ enLinea: false }))).toEqual({
    decir: "Sin conexión no puedo buscar lugares todavía.", accion: null,
  });
  expect(atenderPedido({ tipo: "ir", lugar: "pausa" }, estado())).toEqual({ decir: "Buscando un lugar de pausa.", accion: { buscar: "pausa" } });
  expect(atenderPedido({ tipo: "ir", lugar: "bano" }, estado())).toEqual({ decir: "Buscando un baño.", accion: { buscar: "bano" } });
  expect(atenderPedido({ tipo: "ir", lugar: "ascensor" }, estado()).decir).toBe("Buscando un ascensor.");
  expect(atenderPedido({ tipo: "ir", lugar: "banca" }, estado()).decir).toBe("Buscando una banca.");
  expect(atenderPedido({ tipo: "ir", lugar: "parada" }, estado()).decir).toBe("Buscando una parada.");
});

test("no entendí: dice lo que se puede pedir", () => {
  expect(atenderPedido({ tipo: "no_entendi" }, estado())).toEqual({ decir: FRASE_NO_ENTENDI, accion: null });
  expect(FRASE_NO_ENTENDI).toBe("No entendí. Puedes pedir un lugar de pausa, un baño, cuánto falta, repetir, pausa o seguir.");
});

test("ninguna frase de los pedidos da órdenes", () => {
  esperarSinOrdenes(todasLasFrasesAtender());
});
