import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { crearVoz, type AvisosEnunciado } from "../../src/salon/voz";
import { crearSintesisNube, ESPERA_MAXIMA_MS, ESPERA_MS, MEMORIA, REANUDAR_MS, type ContextoNube } from "../../src/salon/vozNube";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Fuente = { buffer: unknown; onended: (() => void) | null; connect: () => void; start: () => void; stop: () => void };

/** Web Audio falso: cada fuente queda en `fuentes`; `terminar(i)` simula el fin del audio. `reanuda`: resume() funciona. */
function contextoFalso({ state = "running", reanuda = true } = {}) {
  const fuentes: Fuente[] = [];
  const ctx = {
    state,
    destination: {} as AudioNode,
    resume: vi.fn(() => {
      if (!reanuda) return new Promise<void>(() => {});
      ctx.state = "running";
      return Promise.resolve();
    }),
    decodeAudioData: vi.fn(async (d: ArrayBuffer) => ({ largo: d.byteLength }) as unknown as AudioBuffer),
    createBuffer: vi.fn(() => ({}) as AudioBuffer),
    createBufferSource: vi.fn(() => {
      const f: Fuente = {
        buffer: null,
        onended: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(() => f.onended?.()), // como el navegador: stop() también avisa el fin
      };
      fuentes.push(f);
      return f as unknown as AudioBufferSourceNode;
    }),
  };
  return { ctx: ctx as ContextoNube & typeof ctx, fuentes };
}

/** La voz del navegador falsa: anota lo que dice; `terminar()` avisa el fin de la frase en curso. */
function respaldoFalso() {
  let actual: { texto: string; avisos: AvisosEnunciado } | null = null;
  const dichos: string[] = [];
  const sintesis = {
    speaking: false,
    pending: false,
    speak: vi.fn((u: { texto: string; avisos: AvisosEnunciado }) => {
      actual = u;
      sintesis.speaking = true;
      dichos.push(u.texto);
      u.avisos.empezar();
    }),
    cancel: vi.fn(() => {
      actual = null;
      sintesis.speaking = false;
    }),
  };
  return {
    sintesis,
    crearEnunciado: (texto: string, avisos: AvisosEnunciado) => ({ texto, avisos }),
    dichos,
    terminar() {
      const u = actual;
      actual = null;
      sintesis.speaking = false;
      u?.avisos.terminar();
    },
  };
}

/** Un audio de ElevenLabs por texto; `lento`: textos cuyo audio tarda `ms`; `falla`: textos cuyo pedido falla. */
function montar({ lento = {} as Record<string, number>, falla = [] as string[], ctxOpciones = {} } = {}) {
  const { ctx, fuentes } = contextoFalso(ctxOpciones);
  const respaldo = respaldoFalso();
  const obtener = vi.fn(
    (texto: string) =>
      new Promise<ArrayBuffer>((ok, mal) => {
        const listo = () => (falla.includes(texto) ? mal(new Error("voz_fallo")) : ok(new ArrayBuffer(texto.length)));
        if (lento[texto]) setTimeout(listo, lento[texto]);
        else listo();
      }),
  );
  const registro: string[] = [];
  const nube = crearSintesisNube({ obtener, contexto: () => ctx, respaldo, registrar: (e) => registro.push(e) });
  const avisos = () => ({ empezar: vi.fn(), terminar: vi.fn(), fallar: vi.fn() });
  return { ctx, fuentes, respaldo, obtener, nube, avisos, registro };
}

test("dice la frase con el audio de ElevenLabs por Web Audio y avisa el comienzo y el fin", async () => {
  const { nube, fuentes, avisos, respaldo } = montar();
  const a = avisos();
  nube.sintesis.speak(nube.crearEnunciado("Gira a la derecha.", a));
  expect(nube.sintesis.pending).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(fuentes).toHaveLength(1);
  expect(fuentes[0].start).toHaveBeenCalled();
  expect(a.empezar).toHaveBeenCalledTimes(1);
  expect(nube.sintesis.speaking).toBe(true);
  expect(nube.sintesis.pending).toBe(false);
  fuentes[0].onended!();
  expect(a.terminar).toHaveBeenCalledTimes(1);
  expect(nube.sintesis.speaking).toBe(false);
  expect(respaldo.sintesis.speak).not.toHaveBeenCalled();
});

test("si ElevenLabs no llega a tiempo, esa frase la dice la voz del navegador; el audio que llega tarde no suena", async () => {
  const { nube, fuentes, avisos, respaldo, obtener } = montar({ lento: { "Vas bien.": ESPERA_MS + 1000 } });
  const a = avisos();
  nube.sintesis.speak(nube.crearEnunciado("Vas bien.", a));
  await vi.advanceTimersByTimeAsync(ESPERA_MS);
  expect(respaldo.dichos).toEqual(["Vas bien."]);
  expect(a.empezar).toHaveBeenCalledTimes(1);
  expect(nube.sintesis.speaking).toBe(true);
  await vi.advanceTimersByTimeAsync(2000); // llega el audio: no se superpone
  expect(fuentes).toHaveLength(0);
  respaldo.terminar();
  expect(a.terminar).toHaveBeenCalledTimes(1);
  // ...pero quedó guardado: la próxima vez suena ElevenLabs sin pedirlo otra vez.
  nube.sintesis.speak(nube.crearEnunciado("Vas bien.", avisos()));
  await vi.advanceTimersByTimeAsync(0);
  expect(fuentes).toHaveLength(1);
  expect(obtener).toHaveBeenCalledTimes(1);
});

test("si ElevenLabs falla, va la voz del navegador y la próxima vez se vuelve a pedir", async () => {
  const { nube, respaldo, obtener, avisos, registro } = montar({ falla: ["Alto."] });
  nube.sintesis.speak(nube.crearEnunciado("Alto.", avisos()));
  await vi.advanceTimersByTimeAsync(0);
  expect(respaldo.dichos).toEqual(["Alto."]);
  expect(registro.some((e) => e.includes("voz_fallo"))).toBe(true);
  respaldo.terminar();
  nube.sintesis.speak(nube.crearEnunciado("Alto.", avisos()));
  await vi.advanceTimersByTimeAsync(0);
  expect(obtener).toHaveBeenCalledTimes(2);
});

test("cancel corta el audio sin avisar el fin, y lo que llega de un pedido cortado no suena", async () => {
  const { nube, fuentes, avisos } = montar({ lento: { "Después.": 500 } });
  const a = avisos();
  nube.sintesis.speak(nube.crearEnunciado("Primero.", a));
  await vi.advanceTimersByTimeAsync(0);
  nube.sintesis.cancel();
  expect(fuentes[0].stop).toHaveBeenCalled();
  expect(a.terminar).not.toHaveBeenCalled();
  expect(nube.sintesis.speaking).toBe(false);

  const b = avisos();
  nube.sintesis.speak(nube.crearEnunciado("Después.", b));
  nube.sintesis.cancel();
  expect(nube.sintesis.pending).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fuentes).toHaveLength(1);
  expect(b.empezar).not.toHaveBeenCalled();
});

test("cancel también calla la voz del navegador si estaba diciendo la frase", async () => {
  const { nube, respaldo, avisos } = montar({ falla: ["Puerta."] });
  nube.sintesis.speak(nube.crearEnunciado("Puerta.", avisos()));
  await vi.advanceTimersByTimeAsync(0);
  nube.sintesis.cancel();
  expect(respaldo.sintesis.cancel).toHaveBeenCalled();
});

test("precargar baja el audio una sola vez y la memoria se queda con las últimas frases", async () => {
  const { nube, obtener, avisos } = montar();
  nube.precargar("En 5 pasos, a la izquierda.");
  nube.sintesis.speak(nube.crearEnunciado("En 5 pasos, a la izquierda.", avisos()));
  await vi.advanceTimersByTimeAsync(0);
  expect(obtener).toHaveBeenCalledTimes(1);
  for (let i = 0; i <= MEMORIA; i++) nube.precargar(`frase ${i}`);
  await vi.advanceTimersByTimeAsync(0);
  nube.precargar("En 5 pasos, a la izquierda."); // la más vieja ya salió de la memoria
  expect(obtener).toHaveBeenCalledTimes(MEMORIA + 3);
});

test("con el audio suspendido lo reanuda antes de sonar; si no se reanuda, va la voz del navegador", async () => {
  const conReanudar = montar({ ctxOpciones: { state: "interrupted" } });
  conReanudar.nube.sintesis.speak(conReanudar.nube.crearEnunciado("Llegaste.", conReanudar.avisos()));
  await vi.advanceTimersByTimeAsync(0);
  expect(conReanudar.ctx.resume).toHaveBeenCalled();
  expect(conReanudar.fuentes).toHaveLength(1);

  const trabado = montar({ ctxOpciones: { state: "interrupted", reanuda: false } });
  trabado.nube.sintesis.speak(trabado.nube.crearEnunciado("Llegaste.", trabado.avisos()));
  await vi.advanceTimersByTimeAsync(REANUDAR_MS);
  expect(trabado.fuentes).toHaveLength(0);
  expect(trabado.respaldo.dichos).toEqual(["Llegaste."]);
});

test("con la cola del salón: las frases de la ruta suenan en orden y un aviso urgente corta y vuelve a la ruta", async () => {
  const { nube, fuentes } = montar();
  const pantalla: string[] = [];
  const voz = crearVoz(nube.sintesis, nube.crearEnunciado, (t) => pantalla.push(t), undefined, undefined, ESPERA_MAXIMA_MS);
  const sonando = () => (fuentes.at(-1)?.buffer as { largo: number } | undefined)?.largo;

  voz.ruta("Camina recto.");
  voz.ruta("Gira a la derecha.");
  await vi.advanceTimersByTimeAsync(0);
  expect(sonando()).toBe("Camina recto.".length);
  voz.urgente("Silla al frente.");
  await vi.advanceTimersByTimeAsync(200);
  expect(sonando()).toBe("Silla al frente.".length);
  fuentes.at(-1)!.onended!();
  await vi.advanceTimersByTimeAsync(200);
  expect(sonando()).toBe("Camina recto.".length); // la cortada se repite
  fuentes.at(-1)!.onended!();
  await vi.advanceTimersByTimeAsync(200);
  expect(sonando()).toBe("Gira a la derecha.".length);
  fuentes.at(-1)!.onended!();
  expect(voz.ocupada()).toBe(false);
  expect(voz.diagnostico().vencidas).toBe(0);
});

test("con la cola del salón: una frase que espera el audio no se da por dicha antes de sonar", async () => {
  const { nube, fuentes } = montar({ lento: { "Hola.": ESPERA_MS - 100 } });
  const voz = crearVoz(nube.sintesis, nube.crearEnunciado, () => {}, undefined, undefined, ESPERA_MAXIMA_MS);
  voz.ruta("Hola.");
  await vi.advanceTimersByTimeAsync(ESPERA_MS - 100);
  expect(fuentes).toHaveLength(1);
  expect(voz.ocupada()).toBe(true);
  fuentes[0].onended!();
  expect(voz.ocupada()).toBe(false);
  expect(voz.diagnostico()).toMatchObject({ terminadas: 1, vencidas: 0 });
});
