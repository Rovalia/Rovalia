import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { crearVoz, elegirVoz } from "../../src/guia/audio";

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
afterEach(() => vi.unstubAllGlobals());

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
