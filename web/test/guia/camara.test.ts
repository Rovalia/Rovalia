import { afterEach, expect, test, vi } from "vitest";
import { abrirCamara } from "../../src/guia/camara";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** getUserMedia que responde cuando la prueba quiere, y un video de mentira. */
function falsos() {
  const pista = { stop: vi.fn() };
  const stream = { getTracks: () => [pista] };
  let responder: (s: typeof stream) => void = () => {};
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn(() => new Promise((ok) => (responder = ok))) },
  });
  const video = { srcObject: null as unknown, muted: false, playsInline: false, play: vi.fn(async () => {}) };
  return { pista, stream, responder: () => responder(stream), video, comoVideo: video as unknown as HTMLVideoElement };
}

test("si mientras se pedía la cámara se apagó o se pausó, el stream nuevo se cierra y no se conecta", async () => {
  const f = falsos();
  let vigente = true;
  const abriendo = abrirCamara(f.comoVideo, () => vigente);
  vigente = false; // tocaron "Apagar cámara" mientras getUserMedia esperaba
  f.responder();
  await abriendo;
  expect(f.pista.stop).toHaveBeenCalled();
  expect(f.video.srcObject).toBeNull();
  expect(f.video.play).not.toHaveBeenCalled();
});

test("si sigue vigente, el stream se conecta al video", async () => {
  const f = falsos();
  const abriendo = abrirCamara(f.comoVideo, () => true);
  f.responder();
  await abriendo;
  expect(f.pista.stop).not.toHaveBeenCalled();
  expect(f.video.srcObject).toBe(f.stream);
  expect(f.video.play).toHaveBeenCalled();
});
