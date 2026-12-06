// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// La voz de ElevenLabs y el detector del teléfono se reemplazan: aquí se prueba qué hace Cerca con lo que devuelven.
const sintetizarVoz = vi.fn();
const detectObjects = vi.fn();
vi.mock("../../src/cerca/voz", () => ({ sintetizarVoz, precalentarVoz: vi.fn() }));
vi.mock("../../src/cerca/detector", () => ({ detectObjects }));

const html = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// La voz del navegador (jsdom no la trae).
const speechSynthesis = { speak: vi.fn(), cancel: vi.fn() };
class Enunciado {
  lang = "";
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly text: string) {}
}

let urls = 0;
const createObjectURL = vi.fn(() => `blob:audio-${++urls}`);
const revokeObjectURL = vi.fn();
let play: ReturnType<typeof vi.spyOn>;

/** asistencia.js mira al cargar si hay voz del navegador: se importa una copia nueva con el DOM ya listo. */
async function cargarAsistencia() {
  vi.resetModules();
  const { assistance } = await import("../../src/cerca/asistencia.js");
  assistance.bind();
  return assistance;
}

beforeEach(() => {
  urls = 0;
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  Object.assign(window, { speechSynthesis, SpeechSynthesisUtterance: Enunciado });
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  sintetizarVoz.mockReset();
  detectObjects.mockReset();
  delete (window as Partial<typeof window>).speechSynthesis;
  delete (window as Partial<typeof window> & { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
  Reflect.deleteProperty(navigator, "mediaDevices");
});

function decir(texto: string) {
  $<HTMLTextAreaElement>("voice-text").value = texto;
  $("voice-form").dispatchEvent(new Event("submit", { cancelable: true }));
}

const mp3 = () => new Blob(["mp3"], { type: "audio/mpeg" });

// ---- Decir un mensaje ----

test("Con audio de ElevenLabs lo reproduce y no usa la voz del navegador", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockResolvedValueOnce(mp3());
  decir("Necesito ayuda");
  await vi.waitFor(() => expect($("voice-status").textContent).toBe("Hablando."));
  expect(sintetizarVoz).toHaveBeenCalledWith(expect.objectContaining({ text: "Necesito ayuda", language: "es-CL" }));
  expect($<HTMLAudioElement>("assist-audio").getAttribute("src")).toBe("blob:audio-1");
  expect(play).toHaveBeenCalledTimes(1);
  expect(speechSynthesis.speak).not.toHaveBeenCalled();
  expect($("voice-stop").hidden).toBe(false);
});

test("Si ElevenLabs falla, dice el mensaje con la voz del navegador", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockRejectedValueOnce(new Error("voz_fallo"));
  decir("Necesito ayuda");
  await vi.waitFor(() => expect(speechSynthesis.speak).toHaveBeenCalledTimes(1));
  const enunciado = speechSynthesis.speak.mock.calls[0][0] as Enunciado;
  expect(enunciado.text).toBe("Necesito ayuda");
  expect(enunciado.lang).toBe("es-CL");
  expect(createObjectURL).not.toHaveBeenCalled();
  expect($("voice-status").textContent).toBe("Hablando.");

  // Al terminar, se limpia el estado.
  enunciado.onend?.();
  expect($("voice-status").textContent).toBe("");
  expect($("voice-stop").hidden).toBe(true);
});

test("Si llega algo que no es audio, usa la voz del navegador", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockResolvedValueOnce(new Blob(["<html>"], { type: "text/html" }));
  decir("Necesito ayuda");
  await vi.waitFor(() => expect(speechSynthesis.speak).toHaveBeenCalledTimes(1));
  expect(play).not.toHaveBeenCalled();
});

test("Si el navegador no deja sonar el audio, libera la URL y sigue con la voz del navegador", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockResolvedValueOnce(mp3());
  play.mockRejectedValueOnce(new DOMException("sin gesto", "NotAllowedError"));
  decir("Necesito ayuda");
  await vi.waitFor(() => expect(speechSynthesis.speak).toHaveBeenCalledTimes(1));
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:audio-1");
});

test("Sin ElevenLabs ni voz del navegador, avisa que el mensaje sigue en pantalla", async () => {
  delete (window as Partial<typeof window>).speechSynthesis;
  await cargarAsistencia();
  sintetizarVoz.mockRejectedValueOnce(new Error("voz_no_disponible"));
  decir("Necesito ayuda");
  await vi.waitFor(() =>
    expect($("voice-status").textContent).toBe("La voz no está disponible. El mensaje sigue visible en pantalla."));
});

test("Un mensaje vacío no llama a ninguna voz", async () => {
  await cargarAsistencia();
  decir("   ");
  expect($("voice-status").textContent).toBe("Escribe un mensaje para decirlo en voz alta.");
  expect(sintetizarVoz).not.toHaveBeenCalled();
  expect(speechSynthesis.speak).not.toHaveBeenCalled();
});

test("Detener la voz pausa el audio y revoca su URL", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockResolvedValueOnce(mp3());
  decir("Necesito ayuda");
  await vi.waitFor(() => expect($("voice-status").textContent).toBe("Hablando."));
  $("voice-stop").click();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:audio-1");
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  expect($<HTMLAudioElement>("assist-audio").hasAttribute("src")).toBe(false);
  expect($("voice-stop").hidden).toBe(true);
  expect($("voice-status").textContent).toBe("");
});

test("Un mensaje nuevo corta el anterior y revoca su URL", async () => {
  await cargarAsistencia();
  sintetizarVoz.mockResolvedValue(mp3());
  decir("Uno");
  await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  decir("Dos");
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:audio-1");
  await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  expect($<HTMLAudioElement>("assist-audio").getAttribute("src")).toBe("blob:audio-2");
});

// ---- Cámara ----

function camaraFalsa(ancho = 640) {
  const pista = { stop: vi.fn(), addEventListener: vi.fn() };
  const stream = { getTracks: () => [pista], getVideoTracks: () => [pista] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => stream) },
  });
  const video = $<HTMLVideoElement>("assist-camera");
  let anchoActual = ancho;
  Object.defineProperty(video, "videoWidth", { configurable: true, get: () => anchoActual });
  Object.defineProperty(video, "videoHeight", { configurable: true, get: () => anchoActual && 480 });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (listo: BlobCallback) {
    listo(new Blob(["jpg"], { type: "image/jpeg" }));
  });
  return { video, ponerAncho: (a: number) => { anchoActual = a; } };
}

test("Describir sin parar solo vuelve a anunciar cuando cambia lo que ve", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  camaraFalsa();
  const asistencia = await cargarAsistencia();
  asistencia.showView("orientacion");
  sintetizarVoz.mockResolvedValue(mp3());
  detectObjects
    .mockResolvedValueOnce("Una silla al centro.")
    .mockResolvedValueOnce("Una silla al centro.")
    .mockResolvedValueOnce("Una puerta a la derecha.")
    .mockResolvedValue("Una puerta a la derecha.");

  $("camera-continuous").click();
  await vi.waitFor(() => expect($("camera-result").textContent).toBe("Una silla al centro."));
  expect($("camera-continuous").getAttribute("aria-pressed")).toBe("true");
  await vi.advanceTimersByTimeAsync(1100);
  await vi.waitFor(() => expect(detectObjects).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(1100);
  await vi.waitFor(() => expect($("camera-result").textContent).toBe("Una puerta a la derecha."));
  await vi.advanceTimersByTimeAsync(1100);
  await vi.waitFor(() => expect(detectObjects).toHaveBeenCalledTimes(4));

  expect(sintetizarVoz.mock.calls.map(([{ text }]) => text)).toEqual(["Una silla al centro.", "Una puerta a la derecha."]);

  $("camera-continuous").click();
  expect($("camera-continuous").getAttribute("aria-pressed")).toBe("false");
  expect(vi.getTimerCount()).toBe(0);
});

test("Sin voz en directo, describe en pantalla pero no habla", async () => {
  camaraFalsa();
  const asistencia = await cargarAsistencia();
  asistencia.showView("orientacion");
  $<HTMLInputElement>("camera-live-voice").checked = false;
  detectObjects.mockResolvedValueOnce("Una mesa a la izquierda.");
  $("camera-detect").click();
  await vi.waitFor(() => expect($("camera-result").textContent).toBe("Una mesa a la izquierda."));
  expect(sintetizarVoz).not.toHaveBeenCalled();
  expect(speechSynthesis.speak).not.toHaveBeenCalled();
});

test("Al esperar el primer cuadro, si llega antes de 5 s no queda el temporizador ni el oyente", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { video, ponerAncho } = camaraFalsa(0);
  const quitar = vi.spyOn(video, "removeEventListener");
  const asistencia = await cargarAsistencia();
  asistencia.showView("orientacion");
  detectObjects.mockResolvedValueOnce("Una escalera al frente.");

  $("camera-detect").click();
  await vi.waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
  await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
  ponerAncho(640);
  video.dispatchEvent(new Event("loadeddata"));
  await vi.waitFor(() => expect($("camera-result").textContent).toBe("Una escalera al frente."));
  expect(vi.getTimerCount()).toBe(0);
  expect(quitar).toHaveBeenCalledWith("loadeddata", expect.any(Function));
});

test("Al esperar el primer cuadro, si pasan 5 s sin imagen se quita el oyente y no identifica", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { video } = camaraFalsa(0);
  const quitar = vi.spyOn(video, "removeEventListener");
  const asistencia = await cargarAsistencia();
  asistencia.showView("orientacion");

  $("camera-detect").click();
  await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
  await vi.advanceTimersByTimeAsync(5000);
  expect(quitar).toHaveBeenCalledWith("loadeddata", expect.any(Function));
  expect(detectObjects).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
