// web/test/guia/escucha.test.ts
import { expect, test } from "vitest";
import {
  crearEscucha, ESCUCHA_MAX_MS, fraseDeErrorEscucha, INICIO_MAX_MS, todasLasFrasesEscucha,
  type ClaseReconocedor, type EventoResultado, type Reconocedor,
} from "../../src/guia/escucha";
import { esperarSinOrdenes } from "./sinOrdenes";

/** Deja correr las promesas pendientes (el reconocedor se crea después de un await). */
const tic = () => new Promise((r) => setTimeout(r, 0));

function claseFalsa(disponible?: string) {
  const creados: RecFalso[] = [];
  class RecFalso implements Reconocedor {
    lang = "";
    interimResults = true;
    maxAlternatives = 1;
    continuous = true;
    processLocally?: boolean;
    onresult: ((e: EventoResultado) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    onaudiostart: (() => void) | null = null;
    empezado = false;
    detenido = false;
    abortado = false;
    constructor() {
      creados.push(this);
    }
    start() {
      this.empezado = true;
    }
    stop() {
      this.detenido = true;
    }
    abort() {
      this.abortado = true;
    }
  }
  const C = RecFalso as unknown as ClaseReconocedor;
  if (disponible) C.available = async () => disponible;
  return { C, creados };
}

function relojFalso() {
  const tareas: { fn: () => void; ms: number; viva: boolean }[] = [];
  return {
    tareas,
    programar(fn: () => void, ms: number) {
      const t = { fn, ms, viva: true };
      tareas.push(t);
      return () => {
        t.viva = false;
      };
    },
    correr(ms: number) {
      for (const t of tareas.filter((x) => x.viva && x.ms === ms)) {
        t.viva = false;
        t.fn();
      }
    },
  };
}

const alternativas = (...textos: string[]): EventoResultado => ({ results: [textos.map((transcript) => ({ transcript }))] });

test("sin la API del navegador: no soportado", async () => {
  const e = crearEscucha({ Reconocedor: null, enLinea: () => true });
  expect(await e.escuchar()).toEqual({ error: "no_soportado" });
});

test("configura es-CL, un resultado final y 3 alternativas; devuelve los textos", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  const rec = creados[0];
  expect([rec.lang, rec.interimResults, rec.maxAlternatives, rec.continuous, rec.empezado]).toEqual(["es-CL", false, 3, false, true]);
  expect(rec.processLocally).toBeUndefined();
  rec.onresult?.(alternativas(" llévame a un baño ", "llévame a un paño"));
  expect(await r).toEqual({ textos: ["llévame a un baño", "llévame a un paño"] });
});

test("sin conexión y sin reconocimiento local: no empieza", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => false });
  expect(await e.escuchar()).toEqual({ error: "sin_red" });
  expect(creados).toHaveLength(0);
});

test("con reconocimiento local disponible lo pide, y funciona sin conexión", async () => {
  const { C, creados } = claseFalsa("available");
  const e = crearEscucha({ Reconocedor: C, enLinea: () => false, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  expect(creados[0].processLocally).toBe(true);
  creados[0].onresult?.(alternativas("cuánto falta"));
  expect(await r).toEqual({ textos: ["cuánto falta"] });
});

test.each([
  ["no-speech", "nada"],
  ["not-allowed", "permiso"],
  ["service-not-allowed", "permiso"],
  ["network", "sin_red"],
  ["aborted", "cancelada"],
  ["audio-capture", "otro"],
])("el error %s se traduce a %s", async (codigo, error) => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  creados[0].onerror?.({ error: codigo });
  creados[0].onend?.();
  expect(await r).toEqual({ error });
});

test("termina sin resultado: no escuchó nada", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  creados[0].onend?.();
  expect(await r).toEqual({ error: "nada" });
});

test("los 6 s cuentan desde que empieza el audio, no desde start(): el permiso del micrófono no se los come", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  void e.escuchar();
  await tic();
  reloj.correr(ESCUCHA_MAX_MS);
  expect(creados[0].detenido).toBe(false);
  creados[0].onaudiostart?.();
  reloj.correr(INICIO_MAX_MS); // el límite de inicio ya no corre
  expect(creados[0].abortado).toBe(false);
  reloj.correr(ESCUCHA_MAX_MS);
  expect(creados[0].detenido).toBe(true);
});

test("si el audio no empieza en 15 s, aborta: no escuchó nada", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  const r = e.escuchar();
  await tic();
  expect(INICIO_MAX_MS).toBe(15_000);
  reloj.correr(INICIO_MAX_MS);
  expect(creados[0].abortado).toBe(true);
  expect(await r).toEqual({ error: "nada" });
  expect(reloj.tareas.every((t) => !t.viva)).toBe(true);
});

test("a los 6 s se detiene; si el final no llega, se da por terminado", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  const r = e.escuchar();
  await tic();
  creados[0].onaudiostart?.();
  reloj.correr(ESCUCHA_MAX_MS);
  expect(creados[0].detenido).toBe(true);
  const gracia = reloj.tareas.find((t) => t.viva)!;
  gracia.fn();
  expect(creados[0].abortado).toBe(true);
  expect(await r).toEqual({ error: "nada" });
});

test("a los 6 s, lo que alcanzó a oír igual llega", async () => {
  const { C, creados } = claseFalsa();
  const reloj = relojFalso();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: reloj.programar });
  const r = e.escuchar();
  await tic();
  creados[0].onaudiostart?.();
  reloj.correr(ESCUCHA_MAX_MS);
  creados[0].onresult?.(alternativas("repite"));
  expect(await r).toEqual({ textos: ["repite"] });
  expect(reloj.tareas.every((t) => !t.viva)).toBe(true);
});

test("cancelar aborta y termina sin frase", async () => {
  const { C, creados } = claseFalsa();
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  await tic();
  e.cancelar();
  expect(creados[0].abortado).toBe(true);
  expect(await r).toEqual({ error: "cancelada" });
  expect(fraseDeErrorEscucha("cancelada")).toBeNull();
});

test("cancelar mientras pregunta por el reconocimiento local: no llega a empezar", async () => {
  const { C, creados } = claseFalsa("available");
  const e = crearEscucha({ Reconocedor: C, enLinea: () => true, programar: relojFalso().programar });
  const r = e.escuchar();
  e.cancelar();
  expect(await r).toEqual({ error: "cancelada" });
  await tic();
  expect(creados).toHaveLength(0);
});

test("frases de los errores", () => {
  expect(fraseDeErrorEscucha("nada")).toBe("No escuché nada.");
  expect(fraseDeErrorEscucha("permiso")).toBe("Necesito permiso para usar el micrófono.");
  expect(fraseDeErrorEscucha("sin_red")).toBe("Sin conexión no puedo entender pedidos por voz.");
  expect(fraseDeErrorEscucha("no_soportado")).toBe("Este navegador no entiende pedidos por voz.");
  expect(fraseDeErrorEscucha("otro")).toBe("No pude escucharte. Puedes intentar de nuevo.");
  esperarSinOrdenes(todasLasFrasesEscucha());
});
