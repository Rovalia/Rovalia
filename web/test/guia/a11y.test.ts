// @vitest-environment jsdom
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Escucha, ResultadoEscucha } from "../../src/guia/escucha";
import { AVISO_SIN_GOLPES, pantallaGuia, type DepsGuia } from "../../src/guia/guia";
import type { Lectura } from "../../src/guia/navegacion";
import type { Cuadro, Deteccion } from "../../src/guia/tipos";

const cuadro = {} as Cuadro;
const ascensorDerecha: Deteccion = { clase: "ascensor", conf: 0.8, caja: [0.75, 0.35, 0.85, 0.65] };
const sillaEnElCamino: Deteccion = { clase: "silla", conf: 0.8, caja: [0.45, 0.35, 0.55, 0.65] };

function depsFalsas(cambios: Partial<DepsGuia> = {}): DepsGuia {
  return {
    detector: { detectar: vi.fn(async () => [ascensorDerecha]) },
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Paulina", lang: "es-CL", hablando: false },
    tono: { actualizar: vi.fn(), detener: vi.fn(), preparar: vi.fn(), avisoEscucha: vi.fn() },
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

test("el botón principal (abajo) se llama 'Empezar guía'; no hay enlace a red.html mientras no exista", () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  expect(boton("Empezar guía")).toBeTruthy();
  expect(raiz.querySelector('a[href="red.html"]')).toBeNull();
  expect(region()).toBeTruthy();
});

test("no pregunta qué buscas: 'Hablar con la guía' y 'Empezar guía', sin botones de objetivo", () => {
  pantalla = pantallaGuia(raiz, depsFalsas());
  expect(raiz.textContent).not.toContain("¿Qué buscas?");
  const visibles = [...raiz.querySelectorAll("button")].filter((b) => !b.hidden);
  expect(visibles.map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim())).toEqual(["Hablar con la guía", "Empezar guía"]);
  // El botón de la cámara existe, pero sin trayecto está oculto.
  expect((raiz.querySelector(".boton-camara") as HTMLButtonElement).hidden).toBe(true);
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
    voz: { decir: vi.fn(), callar: vi.fn(), voz: "Samantha", lang: "en-US", hablando: false },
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
  // Sin esperar nada: dentro del gesto. (Empezar y encender la cámara lo preparan cada uno; repetirlo no hace daño.)
  expect(deps.tono.preparar).toHaveBeenCalled();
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

const trayectoDePrueba = {
  id: "t", creadoEn: 0, perfil: "silla", origen: [-70.61, -33.425] as [number, number], origenNombre: "Inicio",
  destino: [-70.609, -33.424] as [number, number], destinoNombre: "Biblioteca",
  tramos: [[[-70.61, -33.425], [-70.609, -33.424]] as [number, number][]], largoM: 140,
};

test("con trayecto: resumen, 'Empezar trayecto' y la cámara se enciende aparte", async () => {
  const deps = depsFalsas({ trayecto: trayectoDePrueba, posicion: { vigilar: vi.fn(() => () => {}) } });
  pantalla = pantallaGuia(raiz, deps);
  expect(raiz.querySelector(".resumen")?.textContent).toBe("Hacia Biblioteca · 140 m");
  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement;
  expect(principal.textContent).toBe("Empezar trayecto");
  expect(botonCamara.textContent).toBe("Encender cámara");
  expect((botonCamara as HTMLButtonElement).disabled).toBe(true);
  principal.click();
  await Promise.resolve();
  expect(principal.textContent).toBe("Pausar trayecto");
  expect(deps.camara.abrir).not.toHaveBeenCalled();
  expect((botonCamara as HTMLButtonElement).disabled).toBe(false);
  const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("con trayecto: encender la cámara no reinicia el GPS; apagarla detiene el pitido", async () => {
  const vigilar = vi.fn(() => () => {});
  const deps = depsFalsas({ trayecto: trayectoDePrueba, posicion: { vigilar } });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar trayecto").click();
  await vi.waitFor(() => expect(boton("Encender cámara").disabled).toBe(false));
  boton("Encender cámara").click();
  await vi.waitFor(() => expect(deps.camara.abrir).toHaveBeenCalledTimes(1));
  expect(boton("Apagar cámara")).toBeTruthy();
  boton("Apagar cámara").click();
  expect(deps.tono.detener).toHaveBeenCalled();
  expect(deps.camara.cerrar).toHaveBeenCalled();
  expect(boton("Encender cámara")).toBeTruthy();
  expect(vigilar).toHaveBeenCalledTimes(1);
  expect(boton("Pausar trayecto")).toBeTruthy();
});

test("con trayecto: un error de cámara apaga solo la cámara; el trayecto sigue", async () => {
  const deps = depsFalsas({ trayecto: trayectoDePrueba, posicion: { vigilar: vi.fn(() => () => {}) } });
  deps.camara.abrir = vi.fn(async () => { throw Object.assign(new Error("x"), { name: "NotAllowedError" }); });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar trayecto").click();
  await vi.waitFor(() => expect(boton("Encender cámara").disabled).toBe(false));
  boton("Encender cámara").click();
  await vi.waitFor(() => expect(region().textContent).toContain("Necesito permiso para usar la cámara"));
  expect(boton("Encender cámara")).toBeTruthy();
  expect(boton("Pausar trayecto")).toBeTruthy();
  expect(deps.tono.detener).toHaveBeenCalled();
});

test("con trayecto, sin permiso de ubicación: lo dice", async () => {
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn((_leer, fallar) => { fallar({ code: 1 }); return () => {}; }) },
  });
  pantalla = pantallaGuia(raiz, deps);
  (raiz.querySelector(".principal") as HTMLButtonElement).click();
  await Promise.resolve();
  expect(raiz.querySelector(".estado")?.textContent).toBe("Necesito tu ubicación para seguir el trayecto.");
  expect(deps.voz.decir).toHaveBeenCalledWith("Necesito tu ubicación para seguir el trayecto.", true);
});

test("con trayecto: la primera lectura buena dice el inicio", async () => {
  let leer: ((l: Lectura) => void) | undefined;
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn((alLeer) => { leer = alLeer; return () => {}; }) },
  });
  pantalla = pantallaGuia(raiz, deps);
  (raiz.querySelector(".principal") as HTMLButtonElement).click();
  leer!({ punto: trayectoDePrueba.origen, precisionM: 5, rumboMarcha: null, rumboBrujula: null });
  expect(deps.voz.decir).toHaveBeenCalledWith("Ruta de 140 metros hasta Biblioteca.", false);
  expect(fraseVisible().textContent).toBe("Ruta de 140 metros hasta Biblioteca.");
});

test("con trayecto: Wake Lock mientras está activo; pausar detiene el GPS, la voz y la pantalla", async () => {
  const detenerGps = vi.fn();
  const soltar = vi.fn();
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn(() => detenerGps) },
  });
  deps.camara.mantenerPantalla = vi.fn(async () => soltar);
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar trayecto").click();
  await vi.waitFor(() => expect(deps.camara.mantenerPantalla).toHaveBeenCalled());
  boton("Pausar trayecto").click();
  expect(detenerGps).toHaveBeenCalled();
  expect(deps.voz.callar).toHaveBeenCalled();
  await vi.waitFor(() => expect(soltar).toHaveBeenCalled());
  expect(boton("Empezar trayecto")).toBeTruthy();
});

test("un trayecto que no está en el celular: sigue solo con la cámara y lo avisa", async () => {
  const deps = depsFalsas({ trayectoNoEncontrado: true });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  await vi.waitFor(() => expect(region().textContent).toContain("No encontré el trayecto. Prepáralo en Trayectos."));
  expect(deps.camara.abrir).toHaveBeenCalled();
});

// Pedidos hablados (spec voz).

const hablar = () => raiz.querySelector(".hablar") as HTMLButtonElement;
const llamadasVoz = (deps: DepsGuia) => (deps.voz.decir as ReturnType<typeof vi.fn>).mock.calls as [string, boolean?][];

function escuchaFalsa(...resultados: ResultadoEscucha[]): Escucha {
  return {
    escuchar: vi.fn(async () => resultados.shift() ?? { error: "nada" as const }),
    cancelar: vi.fn(),
  };
}

test("toque doble: un click sin pointerdown escucha; calla la voz, detiene el tono y suena el aviso", async () => {
  const escucha = escuchaFalsa({ textos: ["cuánto falta"] });
  const deps = depsFalsas({ escucha, vibrar: vi.fn() });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalledTimes(1));
  expect(deps.voz.callar).toHaveBeenCalled();
  expect(deps.tono.detener).toHaveBeenCalled();
  expect(deps.tono.avisoEscucha).toHaveBeenCalled();
  expect(deps.vibrar).toHaveBeenCalledWith(60);
});

test("dos golpecitos en la parte de atrás escuchan, y otros dos mientras escucha cancelan", async () => {
  let alDoble: (() => void) | null = null;
  const golpes = { vigilar: vi.fn((f: () => void) => ((alDoble = f), () => {})), pedirPermiso: vi.fn(async () => true) };
  let terminar: (r: ResultadoEscucha) => void = () => {};
  const escucha: Escucha = { escuchar: vi.fn(() => new Promise<ResultadoEscucha>((ok) => (terminar = ok))), cancelar: vi.fn(() => terminar({ error: "cancelada" })) };
  const deps = depsFalsas({ escucha, golpes });
  pantalla = pantallaGuia(raiz, deps);
  expect(golpes.vigilar).toHaveBeenCalledTimes(1);
  alDoble!();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalledTimes(1));
  alDoble!();
  expect(escucha.cancelar).toHaveBeenCalledTimes(1);
});

test("empezar pide, dentro del toque, el permiso del sensor de movimiento (iOS)", () => {
  const golpes = { vigilar: vi.fn(() => () => {}), pedirPermiso: vi.fn(async () => true) };
  pantalla = pantallaGuia(raiz, depsFalsas({ golpes }));
  (raiz.querySelector(".principal") as HTMLButtonElement).click();
  expect(golpes.pedirPermiso).toHaveBeenCalledTimes(1);
});

test("sin permiso del sensor de movimiento, la guía lo dice (una vez)", async () => {
  const golpes = { vigilar: vi.fn(() => () => {}), pedirPermiso: vi.fn(async () => false) };
  const deps = depsFalsas({ golpes });
  pantalla = pantallaGuia(raiz, deps);
  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  principal.click();
  await vi.waitFor(() => expect(region().textContent).toBe(AVISO_SIN_GOLPES));
  principal.click(); // pausa
  principal.click(); // empieza otra vez
  await new Promise((r) => setTimeout(r, 0));
  expect(llamadasVoz(deps).filter(([f]) => f === AVISO_SIN_GOLPES)).toHaveLength(1);
});

test("un click con detail 0 escucha aunque llegue tras un pointerdown (VoiceOver); uno de dedo, no", async () => {
  const escucha = escuchaFalsa({ textos: ["repite"] });
  pantalla = pantallaGuia(raiz, depsFalsas({ escucha }));
  hablar().dispatchEvent(new Event("pointerdown"));
  hablar().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  await new Promise((r) => setTimeout(r, 0));
  expect(escucha.escuchar).not.toHaveBeenCalled();
  hablar().dispatchEvent(new Event("pointerdown"));
  hablar().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalledTimes(1));
});

test("con trayecto, '¿cuánto falta?' dice los metros hasta el destino", async () => {
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn(() => () => {}) },
    escucha: escuchaFalsa({ textos: ["¿cuánto falta?"] }),
  });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("Faltan 140 metros hasta Biblioteca.", true));
});

test("después de llegar, '¿cuánto falta?' dice que llegó", async () => {
  let leer: ((l: Lectura) => void) | undefined;
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn((alLeer) => { leer = alLeer; return () => {}; }) },
    escucha: escuchaFalsa({ textos: ["¿cuánto falta?"] }),
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar trayecto").click();
  leer!({ punto: trayectoDePrueba.destino, precisionM: 5, rumboMarcha: null, rumboBrujula: null });
  expect(deps.voz.decir).toHaveBeenCalledWith("Llegaste a Biblioteca.", false);
  hablar().click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("Llegaste a Biblioteca.", true));
});

test("'repite' dice de nuevo, urgente, la última frase dicha", async () => {
  const deps = depsFalsas({ escucha: escuchaFalsa({ textos: ["repite"] }) });
  pantalla = pantallaGuia(raiz, deps);
  pantalla.anunciar("Modo sin conexión");
  hablar().click();
  await vi.waitFor(() =>
    expect(llamadasVoz(deps).filter(([f, u]) => f === "Modo sin conexión" && u === true)).toHaveLength(2),
  );
});

test("sin trayecto y en pausa, 'llévame a un baño' arma el trayecto y la guía lo sigue", async () => {
  const frase = "Te llevo a Baño público, a 140 metros.";
  const buscarDestino = vi.fn(async () => ({ frase, trayecto: trayectoDePrueba }));
  const deps = depsFalsas({
    posicion: { vigilar: vi.fn(() => () => {}) },
    enLinea: () => true,
    ultimoPerfil: () => "normal",
    escucha: escuchaFalsa({ textos: ["llévame a un baño"] }),
    buscarDestino,
  });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith(frase, true));
  expect(buscarDestino).toHaveBeenCalledWith("bano", { reciente: null, perfil: "normal" });
  const dichas = llamadasVoz(deps).map(([f]) => f);
  expect(dichas.indexOf("Buscando un baño.")).toBeGreaterThanOrEqual(0);
  expect(dichas.indexOf("Buscando un baño.")).toBeLessThan(dichas.indexOf(frase));
  expect(raiz.querySelector("h1")?.textContent).toBe("Guía del trayecto");
  expect((raiz.querySelector(".resumen") as HTMLElement).hidden).toBe(false);
  expect((raiz.querySelector(".boton-camara") as HTMLButtonElement).hidden).toBe(false);
  expect((raiz.querySelector(".principal") as HTMLButtonElement).textContent).toBe("Pausar trayecto");
});

test("la búsqueda usa el último perfil de Cerca, no el del trayecto en curso (un lugar de pausa es neuro)", async () => {
  const buscarDestino = vi.fn(async () => ({ frase: "No encontré un baño cerca.", trayecto: null }));
  const deps = depsFalsas({
    trayecto: { ...trayectoDePrueba, perfil: "neuro" },
    posicion: { vigilar: vi.fn(() => () => {}) },
    enLinea: () => true,
    ultimoPerfil: () => "silla",
    escucha: escuchaFalsa({ textos: ["llévame a un baño"] }),
    buscarDestino,
  });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(buscarDestino).toHaveBeenCalledWith("bano", { reciente: null, perfil: "silla" }));
});

test("si la guía se pausa mientras busca, el trayecto queda listo en pausa y no dice 'Te llevo'", async () => {
  let entregar: ((r: { frase: string; trayecto: typeof trayectoDePrueba }) => void) | undefined;
  const buscarDestino = vi.fn(() => new Promise<{ frase: string; trayecto: typeof trayectoDePrueba }>((ok) => { entregar = ok; }));
  const deps = depsFalsas({
    posicion: { vigilar: vi.fn(() => () => {}) },
    enLinea: () => true,
    ultimoPerfil: () => "normal",
    escucha: escuchaFalsa({ textos: ["llévame a un baño"] }),
    buscarDestino,
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar guía").click();
  hablar().click();
  await vi.waitFor(() => expect(buscarDestino).toHaveBeenCalled());
  pantalla.pausar();
  entregar!({ frase: "Te llevo a Biblioteca, a 140 metros.", trayecto: trayectoDePrueba });
  const listo = "Trayecto listo hasta Biblioteca, a 140 metros. La guía está en pausa.";
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith(listo, true));
  expect(llamadasVoz(deps).map(([f]) => f)).not.toContain("Te llevo a Biblioteca, a 140 metros.");
  expect(boton("Empezar trayecto")).toBeTruthy();
});

/** Una escucha que queda abierta hasta que se le entrega un resultado o se cancela. */
function escuchaAbierta() {
  let entregar: ((r: ResultadoEscucha) => void) | null = null;
  const escucha = {
    escuchar: vi.fn(() => new Promise<ResultadoEscucha>((ok) => { entregar = ok; })),
    cancelar: vi.fn(() => entregar?.({ error: "cancelada" })),
  };
  return { escucha, entregar: (r: ResultadoEscucha) => entregar?.(r) };
}

test("si el resultado de la búsqueda llega con el micrófono abierto, cierra la escucha y lo dice", async () => {
  const { escucha, entregar } = escuchaAbierta();
  let resultado: ((r: { frase: string; trayecto: null }) => void) | undefined;
  const buscarDestino = vi.fn(() => new Promise<{ frase: string; trayecto: null }>((ok) => { resultado = ok; }));
  const deps = depsFalsas({ enLinea: () => true, ultimoPerfil: () => "normal", escucha, buscarDestino });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalledTimes(1));
  entregar({ textos: ["llévame a un baño"] });
  await vi.waitFor(() => expect(buscarDestino).toHaveBeenCalled());
  hablar().click(); // vuelve a abrir el micrófono mientras busca
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalledTimes(2));
  resultado!({ frase: "No encontré un baño cerca.", trayecto: null });
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith("No encontré un baño cerca.", true));
  expect(escucha.cancelar).toHaveBeenCalledTimes(1);
});

test("sin trayecto, un aviso mientras escucha no se dice: se muestra en el estado después de la respuesta", async () => {
  const { escucha, entregar } = escuchaAbierta();
  const deps = depsFalsas({ escucha });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalled());
  pantalla.anunciar("Modo sin conexión");
  expect(llamadasVoz(deps).map(([f]) => f)).not.toContain("Modo sin conexión");
  expect(region().textContent).not.toContain("Modo sin conexión");
  entregar({ textos: ["cuánto falta"] });
  await vi.waitFor(() => expect(region().textContent).toBe("Modo sin conexión"));
  expect(deps.voz.decir).toHaveBeenCalledWith("No hay un trayecto en curso.", true);
  expect(llamadasVoz(deps).map(([f]) => f)).not.toContain("Modo sin conexión");
});

test("con trayecto, un aviso mientras escucha espera en el reparto y se dice al terminar de escuchar", async () => {
  const { escucha, entregar } = escuchaAbierta();
  let fallar: ((e: { code: number }) => void) | undefined;
  const deps = depsFalsas({
    trayecto: trayectoDePrueba,
    posicion: { vigilar: vi.fn((_leer, alFallar) => { fallar = alFallar; return () => {}; }) },
    escucha,
  });
  pantalla = pantallaGuia(raiz, deps);
  boton("Empezar trayecto").click();
  hablar().click();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalled());
  const aviso = "Necesito tu ubicación para seguir el trayecto.";
  fallar!({ code: 1 }); // se quita el permiso de ubicación mientras escucha
  expect(region().textContent).toBe(aviso);
  await new Promise((r) => setTimeout(r, 600)); // pasan pasos de la navegación: mientras escucha, no se dice
  expect(llamadasVoz(deps).map(([f]) => f)).not.toContain(aviso);
  entregar({ error: "cancelada" });
  await vi.waitFor(() => expect(deps.voz.decir).toHaveBeenCalledWith(aviso, false));
});

test("una escucha cancelada no dice nada", async () => {
  const escucha = escuchaFalsa({ error: "cancelada" });
  const deps = depsFalsas({ escucha });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(escucha.escuchar).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  expect(deps.voz.decir).not.toHaveBeenCalled();
});

test("el botón grande se llama siempre 'Hablar con la guía', aunque cambie la frase visible", async () => {
  const deps = depsFalsas({ escucha: escuchaFalsa({ textos: ["algo sin sentido"] }) });
  pantalla = pantallaGuia(raiz, deps);
  hablar().click();
  await vi.waitFor(() => expect(fraseVisible().textContent).toContain("No entendí."));
  expect(hablar().getAttribute("aria-label")).toBe("Hablar con la guía");
  expect(hablar().contains(fraseVisible())).toBe(true);
  expect(fraseVisible().getAttribute("aria-hidden")).toBe("true");
  const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
