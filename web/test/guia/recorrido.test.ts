// @vitest-environment jsdom
// La guía por cámara en un recorrido de Cerca: un solo toque enciende cámara y trayecto; una sola voz.
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pantallaGuia, type DepsGuia, type ViajeGuia } from "../../src/guia/guia";
import type { Cuadro, Deteccion } from "../../src/guia/tipos";
import type { Acompanante, Pendiente } from "../../src/guia/viaje";

const sillaEnElCamino: Deteccion = { clase: "silla", conf: 0.8, caja: [0.45, 0.35, 0.55, 0.65] };

function acompananteFalso(pendientes: Pendiente[] = []) {
  return {
    destino: "Biblioteca <Providencia>",
    largo: 300,
    montar: (i: HTMLElement) => { i.textContent = "El camino sigue de frente."; },
    empezar: vi.fn(),
    pausar: vi.fn(),
    tomarFrase: vi.fn((camaraHablo: boolean) => (camaraHablo ? null : pendientes.shift() ?? null)),
    vigente: () => "El camino sigue de frente.",
    peligros: vi.fn(),
  } satisfies Acompanante;
}

function deps(acompanante: Acompanante, incrustada = true, cambios: Partial<DepsGuia> = {}) {
  const enviar = vi.fn();
  const viaje: ViajeGuia = { acompanante, incrustada, enviar };
  const d: DepsGuia = {
    detector: { detectar: vi.fn(async () => []) },
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Paulina", lang: "es-CL", ocupada: () => false },
    tono: { actualizar: vi.fn(), detener: vi.fn(), preparar: vi.fn() },
    camara: {
      abrir: vi.fn(async () => {}),
      capturar: vi.fn(async () => ({}) as Cuadro),
      mantenerPantalla: vi.fn(async () => () => {}),
      cerrar: vi.fn(),
    },
    viaje,
    ...cambios,
  };
  return { d, enviar };
}

let raiz: HTMLElement;
let pantalla: ReturnType<typeof pantallaGuia> | null = null;
beforeEach(() => {
  document.documentElement.lang = "es";
  document.title = "Rovalia: guía por cámara";
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
});
afterEach(() => {
  pantalla?.pausar();
  pantalla = null;
});
const boton = (nombre: string) =>
  [...raiz.querySelectorAll("button")].find((b) => b.textContent?.trim() === nombre) as HTMLButtonElement;

test("modo recorrido: destino, indicación y botones; sin violaciones de axe", async () => {
  const { d } = deps(acompananteFalso());
  pantalla = pantallaGuia(raiz, d);
  expect(raiz.querySelector("h1")?.textContent).toBe("Hacia Biblioteca <Providencia>"); // escapado, no es HTML
  expect(raiz.querySelector(".indicacion")?.textContent).toBe("El camino sigue de frente.");
  for (const b of ["Empezar recorrido", "Repetir indicación", "Avisar un peligro", "Ver el mapa", "Terminar recorrido"]) {
    expect(boton(b)).toBeTruthy();
  }
  const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("un solo toque enciende la cámara y el trayecto; pausar detiene los dos", async () => {
  const a = acompananteFalso();
  const { d } = deps(a);
  pantalla = pantallaGuia(raiz, d);
  boton("Empezar recorrido").click();
  expect(a.empezar).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(d.camara.capturar).toHaveBeenCalled());
  expect(a.tomarFrase).toHaveBeenCalled();
  boton("Pausar recorrido").click();
  expect(a.pausar).toHaveBeenCalled();
  expect(d.camara.cerrar).toHaveBeenCalled();
});

test("el obstáculo del camino habla primero; la indicación espera el cuadro siguiente", async () => {
  const a = acompananteFalso([{ frase: "En unos 40 metros, el camino dobla a la derecha.", urgente: false, desde: 0 }]);
  let n = 0;
  const { d } = deps(a, true, { detector: { detectar: vi.fn(async () => (n++ === 0 ? [sillaEnElCamino] : [])) } });
  pantalla = pantallaGuia(raiz, d);
  boton("Empezar recorrido").click();
  await vi.waitFor(() => expect(d.voz.decir).toHaveBeenCalledWith("En unos 40 metros, el camino dobla a la derecha.", false), { timeout: 3000 });
  const frases = (d.voz.decir as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
  const silla = frases.findIndex((f) => /silla/i.test(f));
  expect(silla).toBeGreaterThanOrEqual(0);
  expect(frases.indexOf("En unos 40 metros, el camino dobla a la derecha.")).toBeGreaterThan(silla);
});

test("sin permiso de cámara, el recorrido sigue con las indicaciones del camino", async () => {
  const a = acompananteFalso([{ frase: "Aquí el camino dobla a la izquierda.", urgente: true, desde: 0 }]);
  const { d } = deps(a);
  d.camara.abrir = vi.fn(async () => { throw new DOMException("no", "NotAllowedError"); });
  pantalla = pantallaGuia(raiz, d);
  boton("Empezar recorrido").click();
  await vi.waitFor(() => expect(d.voz.decir).toHaveBeenCalledWith("Aquí el camino dobla a la izquierda.", true));
  expect(raiz.querySelector('[aria-live="assertive"]')?.textContent).toMatch(/Sigo con las indicaciones del camino/);
  expect(boton("Pausar recorrido")).toBeTruthy();
});

test("avisar un peligro, ver el mapa y terminar se mandan a Cerca", () => {
  const { d, enviar } = deps(acompananteFalso());
  pantalla = pantallaGuia(raiz, d);
  boton("Avisar un peligro").click();
  expect(boton("Avisar un peligro").getAttribute("aria-expanded")).toBe("true");
  boton("Obra o desvío").click();
  expect(enviar).toHaveBeenCalledWith({ tipo: "cerca-guia-peligro", peligro: "obra" });
  boton("Ver el mapa").click();
  expect(enviar).toHaveBeenCalledWith({ tipo: "cerca-guia-mapa" });
  pantalla.llegada();
  boton("Terminar y valorar el camino").click();
  expect(enviar).toHaveBeenCalledWith({ tipo: "cerca-guia-terminar" });
});

test("abierta sola (sin Cerca): vuelve a Cerca con un enlace y no ofrece avisar peligros", () => {
  const { d } = deps(acompananteFalso(), false);
  pantalla = pantallaGuia(raiz, d);
  expect(raiz.querySelector('a[href="./"]')?.textContent).toBe("Volver a Cerca");
  expect(boton("Avisar un peligro")).toBeUndefined();
});
