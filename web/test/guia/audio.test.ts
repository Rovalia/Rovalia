import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { crearTono, crearVoz, elegirVoz, sonidoWebAudio, vozConMemoria, type Sonido, type Voz } from "../../src/guia/audio";

class UtteranceFalsa {
  voice: unknown = null;
  lang = "";
  rate = 1;
  constructor(public text: string) {}
}

let sintesis: {
  speaking: boolean;
  pending: boolean;
  speak: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  getVoices: () => { name: string; lang: string }[];
  addEventListener: () => void;
};

beforeEach(() => {
  sintesis = {
    speaking: false,
    pending: false,
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: () => [
      { name: "Samantha", lang: "en-US" },
      { name: "Paulina", lang: "es-MX" },
      { name: "Chile", lang: "es-CL" },
    ],
    addEventListener: () => {},
  };
  vi.stubGlobal("speechSynthesis", sintesis);
  vi.stubGlobal("SpeechSynthesisUtterance", UtteranceFalsa);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const dichas = () => sintesis.speak.mock.calls.map((c) => (c[0] as UtteranceFalsa).text);

test("prefiere voces instaladas: sin internet, una voz de la red se queda muda", () => {
  const voces = [
    { name: "Google es-CL", lang: "es-CL", localService: false },
    { name: "Mónica", lang: "es-ES", localService: true },
    { name: "Samantha", lang: "en-US", localService: true },
  ];
  expect(elegirVoz(voces)?.name).toBe("Mónica");
  expect(elegirVoz([...voces, { name: "Chile", lang: "es-CL", localService: true }])?.name).toBe("Chile");
  // Sin español instalado: mejor el español de la red que otro idioma.
  expect(elegirVoz([voces[0], voces[2]])?.name).toBe("Google es-CL");
  // Sin español: la primera instalada.
  expect(
    elegirVoz([
      { name: "Red", lang: "en-US", localService: false },
      { name: "Daniel", lang: "en-GB", localService: true },
    ])?.name,
  ).toBe("Daniel");
});

test("elige es-CL, luego es, luego la primera", () => {
  expect(elegirVoz(sintesis.getVoices())?.name).toBe("Chile");
  expect(elegirVoz([{ name: "A", lang: "en-US" }, { name: "B", lang: "es-ES" }])?.name).toBe("B");
  expect(elegirVoz([{ name: "A", lang: "en-US" }])?.name).toBe("A");
});

test("una frase normal no se encola si ya se está hablando: se descarta", () => {
  const voz = crearVoz();
  voz.decir("Puerta al frente, a unos pasos.");
  expect(dichas()).toEqual(["Puerta al frente, a unos pasos."]);
  sintesis.speaking = true;
  voz.decir("Puerta a la derecha, a unos pasos.");
  sintesis.speaking = false;
  sintesis.pending = true;
  voz.decir("Puerta a la derecha, cerca.");
  expect(dichas()).toEqual(["Puerta al frente, a unos pasos."]);
  expect(sintesis.cancel).not.toHaveBeenCalled();
});

test("callar cancela lo que se esté diciendo", () => {
  const voz = crearVoz();
  voz.callar();
  expect(sintesis.cancel).toHaveBeenCalledTimes(1);
});

test("una frase urgente corta la que se está diciendo", () => {
  const voz = crearVoz();
  sintesis.speaking = true;
  voz.decir("Persona al frente, cerca.", true);
  expect(sintesis.cancel).toHaveBeenCalledTimes(1);
  expect(dichas()).toEqual(["Persona al frente, cerca."]);
});

function sonidoFalso() {
  return { pulso: vi.fn(), continuo: vi.fn(), silencio: vi.fn(), preparar: vi.fn(), aviso: vi.fn() } satisfies Sonido;
}

/** Tono con reloj falso: `Date.now()` avanza con `vi.advanceTimersByTime`. */
function tonoFalso() {
  vi.useFakeTimers();
  const s = sonidoFalso();
  return { s, tono: crearTono(s, () => Date.now()) };
}

test("pitido: suena al tiro y luego cada intervalo", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0.2, intervaloMs: 500 });
  expect(s.pulso).toHaveBeenCalledTimes(1);
  expect(s.pulso).toHaveBeenLastCalledWith(0.2);
  vi.advanceTimersByTime(499);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(s.pulso).toHaveBeenCalledTimes(2);
});

test("pitido: actualizarlo en cada cuadro no agrega pitidos; el ritmo lo da el intervalo", () => {
  const { s, tono } = tonoFalso();
  for (let t = 0; t < 2000; t += 250) {
    tono.actualizar({ pan: 0, intervaloMs: 900 });
    vi.advanceTimersByTime(250);
  }
  expect(s.pulso).toHaveBeenCalledTimes(3); // 0, 900 y 1800 ms
});

test("pitido: si se acerca, el próximo pitido se adelanta", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 900 });
  vi.advanceTimersByTime(250);
  tono.actualizar({ pan: 0, intervaloMs: 100 }); // ya pasaron más de 100 ms desde el último
  expect(s.pulso).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(100);
  expect(s.pulso).toHaveBeenCalledTimes(3);
});

test("pitido: usa el paneo más reciente", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0.1, intervaloMs: 500 });
  vi.advanceTimersByTime(250);
  tono.actualizar({ pan: -0.4, intervaloMs: 500 });
  vi.advanceTimersByTime(250);
  expect(s.pulso).toHaveBeenLastCalledWith(-0.4);
});

test("pitido: intervalo 0 es un tono continuo; al volver a pitidos se corta", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: -0.3, intervaloMs: 0 });
  expect(s.continuo).toHaveBeenLastCalledWith(-0.3);
  vi.advanceTimersByTime(1000);
  expect(s.pulso).not.toHaveBeenCalled();
  tono.actualizar({ pan: 0, intervaloMs: 300 });
  expect(s.silencio).toHaveBeenCalledTimes(1);
  expect(s.pulso).toHaveBeenCalledTimes(1);
});

test("pitido: null y detener lo callan", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 300 });
  tono.actualizar(null);
  vi.advanceTimersByTime(1000);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  expect(s.silencio).toHaveBeenCalledTimes(1);
  tono.actualizar({ pan: 0, intervaloMs: 0 });
  tono.detener();
  expect(s.silencio).toHaveBeenCalledTimes(2);
});

test("pitido: preparar habilita el audio", () => {
  const { s, tono } = tonoFalso();
  tono.preparar();
  expect(s.preparar).toHaveBeenCalledTimes(1);
});

test("pitido: de pitidos a continuo no quedan pitidos pendientes", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 300 });
  tono.actualizar({ pan: 0, intervaloMs: 0 });
  vi.advanceTimersByTime(1000);
  expect(s.pulso).toHaveBeenCalledTimes(1);
});

test("pitido: un corte breve (null) no reinicia el ritmo", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 500 });
  vi.advanceTimersByTime(100);
  tono.actualizar(null);
  vi.advanceTimersByTime(100);
  tono.actualizar({ pan: 0, intervaloMs: 500 });
  expect(s.pulso).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(299);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(s.pulso).toHaveBeenCalledTimes(2);
});

test("pitido: si se aleja, el próximo pitido se atrasa", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: 100 });
  vi.advanceTimersByTime(50);
  tono.actualizar({ pan: 0, intervaloMs: 900 });
  vi.advanceTimersByTime(849);
  expect(s.pulso).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(s.pulso).toHaveBeenCalledTimes(2);
});

test("pitido: un intervalo negativo o NaN calla en vez de pitar", () => {
  const { s, tono } = tonoFalso();
  tono.actualizar({ pan: 0, intervaloMs: -5 });
  tono.actualizar({ pan: 0, intervaloMs: NaN });
  vi.advanceTimersByTime(1000);
  expect(s.pulso).not.toHaveBeenCalled();
  expect(s.silencio).toHaveBeenCalledTimes(2);
});

function contextoFalso(state: string) {
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const nodo = (extra: object = {}) => {
    const n: Record<string, unknown> = { connect: (x: unknown) => x, ...extra };
    return n;
  };
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    createOscillator: vi.fn(() => nodo({ frequency: param(), start: vi.fn(), stop: vi.fn() })),
    createGain: vi.fn(() => nodo({ gain: param() })),
    createStereoPanner: vi.fn(() => nodo({ pan: param() })),
  };
  vi.stubGlobal("AudioContext", function () {
    return ctx;
  });
  return ctx;
}

test("sonido: con el audio suspendido solo intenta reanudar, sin acumular pitidos", () => {
  const ctx = contextoFalso("suspended");
  const sonido = sonidoWebAudio();
  sonido.pulso(0);
  sonido.continuo(0);
  expect(ctx.resume).toHaveBeenCalledTimes(2);
  expect(ctx.createOscillator).not.toHaveBeenCalled();
});

test("sonido: con el audio andando crea el oscilador", () => {
  const ctx = contextoFalso("running");
  sonidoWebAudio().pulso(0);
  expect(ctx.createOscillator).toHaveBeenCalledTimes(1);
});

test("tono 'escuchando': suena el aviso, no el pitido de proximidad", () => {
  const { s, tono } = tonoFalso();
  tono.avisoEscucha();
  expect(s.aviso).toHaveBeenCalledTimes(1);
  expect(s.pulso).not.toHaveBeenCalled();
});

test("vozConMemoria: recuerda la última frase dicha y delega todo lo demás", () => {
  const base: Voz = { decir: vi.fn(), callar: vi.fn(), hablando: false, voz: "Paulina", lang: "es-CL" };
  const v = vozConMemoria(base);
  expect(v.ultimaFrase()).toBeNull();
  v.decir("Silla en el camino.", true);
  v.decir("Puerta a la derecha, lejos.");
  expect(v.ultimaFrase()).toBe("Puerta a la derecha, lejos.");
  expect(base.decir).toHaveBeenNthCalledWith(1, "Silla en el camino.", true);
  expect(base.decir).toHaveBeenNthCalledWith(2, "Puerta a la derecha, lejos.", undefined);
  v.callar();
  expect(base.callar).toHaveBeenCalledTimes(1);
  expect([v.hablando, v.voz, v.lang]).toEqual([false, "Paulina", "es-CL"]);
});

test("vozConMemoria: una frase no urgente con la voz ocupada se descarta, y no se recuerda", () => {
  const base = { decir: vi.fn(), callar: vi.fn(), hablando: false, voz: "Paulina", lang: "es-CL" };
  const v = vozConMemoria(base);
  v.decir("Ruta de 190 metros hasta Biblioteca.");
  base.hablando = true;
  v.decir("Puerta a la derecha, lejos."); // crearVoz la descarta: nunca se oyó
  expect(v.ultimaFrase()).toBe("Ruta de 190 metros hasta Biblioteca.");
  v.decir("Silla en el camino.", true); // la urgente corta y se dice
  expect(v.ultimaFrase()).toBe("Silla en el camino.");
});
