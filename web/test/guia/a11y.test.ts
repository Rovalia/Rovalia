// @vitest-environment jsdom
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CLAVE_USAR_LECTOR, pantallaGuia, type DepsGuia } from "../../src/guia/guia";
import type { Cuadro, Deteccion } from "../../src/guia/tipos";

const cuadro = {} as Cuadro;
// Borde inferior en 0,75: "a unos pasos" con la cercanía por el borde inferior (spec §13.4).
const ascensorDerecha: Deteccion = { clase: "ascensor", conf: 0.8, caja: [0.75, 0.45, 0.85, 0.75] };

function depsFalsas(cambios: Partial<DepsGuia> = {}): DepsGuia {
  return {
    detector: { detectar: vi.fn(async () => [ascensorDerecha]) },
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Paulina", lang: "es-CL" },
    tono: { actualizar: vi.fn(), detener: vi.fn() },
    camara: {
      abrir: vi.fn(async () => {}),
      capturar: vi.fn(async () => cuadro),
      mantenerPantalla: vi.fn(async () => () => {}),
      cerrar: vi.fn(),
    },
    ...cambios,
  };
}

const almacen = (inicial: Record<string, string> = {}) => {
  const datos = new Map(Object.entries(inicial));
  return { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v), datos };
};
/** Preferencia "usar mi lector de pantalla" desactivada: los avisos los dice la síntesis de voz. */
const sinLector = () => almacen({ [CLAVE_USAR_LECTOR]: "0" });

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
/** Región de estado y errores (polite). */
const region = () => raiz.querySelector(".estado") as HTMLElement;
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

test("al apretar 'Ascensor' queda aria-pressed=true y los demás false", () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  boton("Ascensor").click();
  for (const nombre of ["Puerta", "Escalera", "Ascensor", "Banca", "Salida"]) {
    expect(boton(nombre).getAttribute("aria-pressed")).toBe(nombre === "Ascensor" ? "true" : "false");
  }
});

test("permiso de cámara denegado: mensaje claro en la región aria-live", async () => {
  const deps = depsFalsas();
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotAllowedError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Necesito permiso para usar la cámara"));
  expect(boton("Empezar guía")).toBeTruthy();
});

test("sin cámara: lo dice", async () => {
  const deps = depsFalsas();
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotFoundError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Puerta").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Este dispositivo no tiene cámara disponible."));
});

test("sin lector: un ciclo, el ascensor a la derecha se dice y se muestra", async () => {
  const deps = depsFalsas({ preferencias: sinLector() });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() =>
    expect(deps.voz.decir).toHaveBeenCalledWith("Ascensor a la derecha, a unos pasos.", false),
  );
  // La frase se ve, pero no va a una región viva: la voz ya la dice (si no, el lector la repetiría).
  await vi.waitFor(() => expect(fraseVisible().textContent).toBe("Ascensor a la derecha, a unos pasos."));
  expect(fraseVisible().closest("[aria-live]")).toBeNull();
  expect(region().textContent).not.toContain("Ascensor a la derecha");
  // Sin lector solo hay dos regiones vivas: estado (polite) y alertas de conexión (assertive).
  expect([...raiz.querySelectorAll("[aria-live]")].map((r) => r.getAttribute("aria-live"))).toEqual(["polite", "assertive"]);
  expect(deps.tono.actualizar).toHaveBeenCalledWith({ pan: expect.closeTo(0.6), intervaloMs: 600 });
  expect(boton("Pausar guía")).toBeTruthy();
  expect(deps.voz.decir).toHaveBeenCalledWith(expect.stringContaining("No reemplaza tu bastón ni tu perro guía"), false);
});

test("sin lector: el texto de inicio pide llevar el celular sin inclinarlo", async () => {
  const deps = depsFalsas({ preferencias: sinLector() });
  pantalla = pantallaGuia(raiz, deps);
  boton("Puerta").click();
  boton("Empezar guía").click();
  await vi.waitFor(() =>
    expect(deps.voz.decir).toHaveBeenCalledWith(expect.stringContaining("sin inclinarlo"), false),
  );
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
  boton("Banca").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(deps.detector.detectar).toHaveBeenCalledTimes(2), { timeout: 2000 });
  expect(maximo).toBe(1);
});

test("sin lector: 3 fallos seguidos de detección, lo dice, y no más de una vez cada 10 s", async () => {
  const deps = depsFalsas({ preferencias: sinLector(), detector: { detectar: vi.fn(async () => Promise.reject(new Error("timeout"))) } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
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

test("pausar detiene el tono y vuelve a 'Empezar guía'", async () => {
  const deps = depsFalsas();
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(boton("Pausar guía")).toBeTruthy());
  boton("Pausar guía").click();
  expect(boton("Empezar guía")).toBeTruthy();
  expect(deps.tono.detener).toHaveBeenCalled();
  expect(deps.camara.cerrar).toHaveBeenCalled();
  expect(deps.voz.callar).toHaveBeenCalled();
  expect(region().textContent).toBe("Guía en pausa.");
});

test("sin lector, voz que no es en español: lo avisa", async () => {
  const deps = depsFalsas({
    preferencias: sinLector(),
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Samantha", lang: "en-US" },
    detector: { detectar: () => new Promise<Deteccion[]>(() => {}) },
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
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

// --- Un solo canal de voz (ticket 08, spec §13.4) -----------------------------

test("por defecto, las frases de guía las lee el lector de pantalla y no la síntesis de voz", async () => {
  const deps = depsFalsas({ preferencias: almacen() });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(fraseVisible().textContent).toBe("Ascensor a la derecha, a unos pasos."));
  expect(fraseVisible().getAttribute("aria-live")).toBe("polite");
  expect(deps.voz.decir).not.toHaveBeenCalledWith("Ascensor a la derecha, a unos pasos.", expect.anything());
});

test("con lector, la síntesis de voz no dice nada: el texto de inicio también va a una región viva", async () => {
  const deps = depsFalsas({ preferencias: almacen() });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(fraseVisible().textContent).toBe("Ascensor a la derecha, a unos pasos."));
  expect(deps.voz.decir).not.toHaveBeenCalled();
  const vivas = [...raiz.querySelectorAll("[aria-live]")].map((r) => r.textContent).join(" ");
  expect(vivas).toContain("sin inclinarlo");
});

test("errores y estados van en una región polite; con lector, sin síntesis de voz", async () => {
  const deps = depsFalsas({ preferencias: almacen() });
  deps.camara.abrir = vi.fn(async () => {
    throw new DOMException("no", "NotAllowedError");
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  const polite = () => [...raiz.querySelectorAll('[aria-live="polite"]')].map((r) => r.textContent).join(" ");
  const assertive = () => [...raiz.querySelectorAll('[aria-live="assertive"]')].map((r) => r.textContent).join(" ");
  await vi.waitFor(() => expect(polite()).toContain("Necesito permiso para usar la cámara"));
  expect(assertive()).not.toContain("Necesito permiso");
  expect(deps.voz.decir).not.toHaveBeenCalled();
});

const interruptor = () =>
  [...raiz.querySelectorAll("input[type=checkbox]")].find(
    (i) => (i as HTMLInputElement).labels?.[0]?.textContent?.trim() === "Usar mi lector de pantalla para los avisos",
  ) as HTMLInputElement | undefined;

test("el interruptor del lector viene activado y la elección se recuerda", async () => {
  const prefs = almacen();
  pantalla = pantallaGuia(raiz, depsFalsas({ preferencias: prefs }));
  expect(interruptor()?.checked).toBe(true);
  interruptor()!.click();
  expect(prefs.datos.get(CLAVE_USAR_LECTOR)).toBe("0");

  // Al volver a abrir la página, la guía usa la síntesis de voz.
  pantalla.pausar();
  const deps = depsFalsas({ preferencias: prefs });
  pantalla = pantallaGuia(raiz, deps);
  expect(interruptor()?.checked).toBe(false);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("Ascensor a la derecha, a unos pasos.", false));
});

const alerta = () => raiz.querySelector('[aria-live="assertive"]') as HTMLElement;

test("con lector: 'Modo sin conexión' va a la región assertive y la síntesis calla", () => {
  const deps = depsFalsas({ preferencias: almacen() });
  pantalla = pantallaGuia(raiz, deps);
  pantalla.alertar("Modo sin conexión");
  expect(alerta().textContent).toBe("Modo sin conexión");
  expect(region().textContent).not.toContain("Modo sin conexión");
  expect(deps.voz.decir).not.toHaveBeenCalled();
});

test("sin lector: 'Modo sin conexión' se dice cortando lo anterior y también va a la región assertive", () => {
  const deps = depsFalsas({ preferencias: sinLector() });
  pantalla = pantallaGuia(raiz, deps);
  pantalla.alertar("Modo sin conexión");
  expect(alerta().textContent).toBe("Modo sin conexión");
  expect(deps.voz.decir).toHaveBeenCalledWith("Modo sin conexión", true);
});

test("con lector, un obstáculo urgente va a la región assertive (no espera su turno)", async () => {
  const persona: Deteccion = { clase: "persona", conf: 0.9, caja: [0.4, 0.3, 0.6, 0.95] };
  const deps = depsFalsas({ preferencias: almacen(), detector: { detectar: vi.fn(async () => [persona]) } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Ascensor").click();
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(alerta().textContent).toBe("Persona al frente, cerca."));
  expect(deps.voz.decir).not.toHaveBeenCalled();
  // Una sola región viva la lleva: si no, el lector la leería dos veces.
  const conLaFrase = [...raiz.querySelectorAll("[aria-live]")].filter((r) => r.textContent === "Persona al frente, cerca.");
  expect(conLaFrase).toHaveLength(1);
});
