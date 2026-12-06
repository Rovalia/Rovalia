// @vitest-environment jsdom
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pantallaGuia, type DepsGuia } from "../../src/guia/guia";
import type { Cuadro, Deteccion } from "../../src/guia/tipos";

const cuadro = {} as Cuadro;
const ascensorDerecha: Deteccion = { clase: "ascensor", conf: 0.8, caja: [0.75, 0.35, 0.85, 0.65] };
const sillaEnElCamino: Deteccion = { clase: "silla", conf: 0.8, caja: [0.45, 0.35, 0.55, 0.65] };

function depsFalsas(cambios: Partial<DepsGuia> = {}): DepsGuia {
  return {
    detector: { detectar: vi.fn(async () => [ascensorDerecha]) },
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Paulina", lang: "es-CL" },
    tono: { actualizar: vi.fn(), detener: vi.fn(), preparar: vi.fn() },
    camara: {
      abrir: vi.fn(async () => {}),
      capturar: vi.fn(async () => cuadro),
      mantenerPantalla: vi.fn(async () => () => {}),
      cerrar: vi.fn(),
    },
    ...cambios,
  };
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
const region = () => raiz.querySelector('[aria-live="assertive"]') as HTMLElement;
const fraseVisible = () => raiz.querySelector(".frase") as HTMLElement;

test("la pantalla no tiene violaciones de axe", async () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("el botón grande se llama 'Empezar guía'; no hay enlace a red.html mientras no exista", () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  expect(boton("Empezar guía")).toBeTruthy();
  expect(raiz.querySelector('a[href="red.html"]')).toBeNull();
  expect(region()).toBeTruthy();
});

test("no pregunta qué buscas: un solo botón, sin botones de objetivo", () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  expect(raiz.textContent).not.toContain("¿Qué buscas?");
  expect([...raiz.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual(["Empezar guía"]);
  expect(raiz.querySelector("[aria-pressed]")).toBeNull();
});

test("permiso de cámara denegado: mensaje claro en la región aria-live", async () => {
  const deps = depsFalsas();
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotAllowedError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Necesito permiso para usar la cámara"));
  expect(boton("Empezar guía")).toBeTruthy();
});

test("un error de cámara detiene el pitido", async () => {
  const deps = depsFalsas();
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotAllowedError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Necesito permiso para usar la cámara"));
  expect(deps.tono.detener).toHaveBeenCalled();
});

test("sin cámara: lo dice", async () => {
  const deps = depsFalsas();
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotFoundError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Este dispositivo no tiene cámara disponible."));
});

test("un ciclo: el ascensor a la derecha se dice y se muestra", async () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() =>
    expect(deps.voz.decir).toHaveBeenCalledWith("Ascensor a la derecha, a unos pasos.", false),
  );
  // La frase se ve, pero no va a una región viva: la voz ya la dice (si no, el lector la repetiría).
  await vi.waitFor(() => expect(fraseVisible().textContent).toBe("Ascensor a la derecha, a unos pasos."));
  expect(fraseVisible().closest("[aria-live]")).toBeNull();
  expect(region().textContent).not.toContain("Ascensor a la derecha");
  expect(raiz.querySelectorAll("[aria-live]")).toHaveLength(1);
  expect(boton("Pausar guía")).toBeTruthy();
  expect(deps.tono.actualizar).toHaveBeenCalledWith(null); // el ascensor no pita
  expect(deps.voz.decir).toHaveBeenCalledWith(expect.stringContaining("No reemplaza tu bastón ni tu perro guía"), false);
});

test("una sola captura en vuelo", async () => {
  let enVuelo = 0;
  let maximo = 0;
  const deps = depsFalsas({
    detector: {
      detectar: vi.fn(async () => {
        enVuelo++;
        maximo = Math.max(maximo, enVuelo);
        await new Promise((r) => setTimeout(r, 20));
        enVuelo--;
        return [];
      }),
    },
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(deps.detector.detectar).toHaveBeenCalledTimes(2), { timeout: 2000 });
  expect(maximo).toBe(1);
});

test("3 fallos seguidos de detección: lo dice, y no más de una vez cada 10 s", async () => {
  const deps = depsFalsas({ detector: { detectar: vi.fn(async () => Promise.reject(new Error("timeout"))) } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  const aviso = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
  await vi.waitFor(() => expect(region().textContent).toBe(aviso), { timeout: 2000 });
  expect(deps.detector.detectar).toHaveBeenCalledTimes(3);
  // Sigue fallando ~1,5 s más: no se repite antes de 10 s.
  await vi.waitFor(() => expect((deps.detector.detectar as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(8), {
    timeout: 3000,
  });
  const veces = (deps.voz.decir as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[0] === aviso).length;
  expect(veces).toBe(1);
});

test("pausar calla la voz, apaga la cámara y vuelve a 'Empezar guía'", async () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(boton("Pausar guía")).toBeTruthy());
  boton("Pausar guía").click();
  expect(boton("Empezar guía")).toBeTruthy();
  expect(deps.camara.cerrar).toHaveBeenCalled();
  expect(deps.voz.callar).toHaveBeenCalled();
  expect(region().textContent).toBe("Guía en pausa.");
});

test("voz que no es en español: lo avisa", async () => {
  const deps = depsFalsas({
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Samantha", lang: "en-US" },
    detector: { detectar: () => new Promise<Deteccion[]>(() => {}) },
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() =>
    expect(region().textContent).toContain("No encontré una voz en español; usaré Samantha."),
  );
  // Va en la misma frase que el texto de inicio: una segunda frase se descartaría mientras se habla.
  const llamadas = (deps.voz.decir as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
  expect(llamadas.filter((f) => f.includes("No reemplaza tu bastón"))).toEqual([
    expect.stringContaining("No encontré una voz en español; usaré Samantha."),
  ]);
});

test("avisos del detector (modo sin conexión) llegan a la voz y a la región", () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  pantalla.anunciar("Modo sin conexión");
  expect(region().textContent).toBe("Modo sin conexión");
  expect(deps.voz.decir).toHaveBeenCalledWith("Modo sin conexión", true);
});

test("empezar prepara el tono dentro del gesto del usuario", () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  expect(deps.tono.preparar).toHaveBeenCalledTimes(1);
});

test("una silla en el camino: lo dice una vez y el pitido suena", async () => {
  const deps = depsFalsas({ detector: { detectar: vi.fn(async () => [sillaEnElCamino]) } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("Silla en el camino.", false));
  expect(deps.tono.actualizar).toHaveBeenCalledWith({ pan: expect.any(Number), intervaloMs: expect.any(Number) });
});

test("pausar detiene el tono", async () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(boton("Pausar guía")).toBeTruthy());
  boton("Pausar guía").click();
  expect(deps.tono.detener).toHaveBeenCalled();
});
