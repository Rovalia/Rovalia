import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DetectorHibrido } from "../../src/guia/hibrido";
import type { Cuadro, Deteccion, Detector } from "../../src/guia/tipos";

const cuadro = {} as Cuadro;
const DE_REMOTO: Deteccion[] = [{ clase: "ascensor", conf: 0.9, caja: [0, 0, 1, 1] }];
const DE_LOCAL: Deteccion[] = [{ clase: "puerta", conf: 0.8, caja: [0, 0, 1, 1] }];

class RemotoFalso implements Detector {
  sano = true;
  llamadas = 0;
  async detectar() {
    this.llamadas++;
    if (!this.sano) throw new Error("timeout");
    return DE_REMOTO;
  }
}
const local: Detector = { detectar: async () => DE_LOCAL };

let remoto: RemotoFalso;
let avisos: string[];
let hibrido: DetectorHibrido;

beforeEach(() => {
  vi.useFakeTimers();
  remoto = new RemotoFalso();
  avisos = [];
  hibrido = new DetectorHibrido(remoto, async () => local, (f) => avisos.push(f));
});
afterEach(() => vi.useRealTimers());

/** Simula el ciclo de la página: un cuadro cada 500 ms durante `ms`. */
async function correr(ms: number) {
  for (let t = 0; t < ms; t += 500) {
    await hibrido.detectar(cuadro);
    await vi.advanceTimersByTimeAsync(500);
  }
}

test("el remoto responde: modo remoto", async () => {
  await expect(hibrido.detectar(cuadro)).resolves.toBe(DE_REMOTO);
  expect(hibrido.modo).toBe("remoto");
  expect(avisos).toEqual([]);
});

test("el remoto rechaza: el mismo cuadro lo responde el local y avisa una vez", async () => {
  remoto.sano = false;
  await expect(hibrido.detectar(cuadro)).resolves.toBe(DE_LOCAL);
  expect(hibrido.modo).toBe("local");
  await correr(3000);
  expect(avisos).toEqual(["Modo sin conexión"]);
});

test("con el remoto sano otra vez, tras 3 sondeos exitosos (6 s) vuelve", async () => {
  remoto.sano = false;
  await hibrido.detectar(cuadro);
  remoto.sano = true;
  await correr(5000);
  expect(hibrido.modo).toBe("local");
  await correr(1500);
  expect(hibrido.modo).toBe("remoto");
  expect(avisos).toEqual(["Modo sin conexión", "Conexión recuperada"]);
  await expect(hibrido.detectar(cuadro)).resolves.toBe(DE_REMOTO);
});

test("los sondeos se hacen cada 2 s, no en cada cuadro", async () => {
  remoto.sano = false;
  await hibrido.detectar(cuadro);
  const antes = remoto.llamadas;
  await correr(4500); // 9 cuadros, de 0 a 4 s: sondeos a los 2 s y 4 s
  expect(remoto.llamadas - antes).toBe(2);
});

test("2 éxitos y 1 fallo: sigue en local", async () => {
  remoto.sano = false;
  await hibrido.detectar(cuadro);
  remoto.sano = true;
  await correr(4500); // sondeos exitosos a los 2 s y 4 s
  remoto.sano = false;
  await correr(2000); // sondeo fallido a los 6 s
  remoto.sano = true;
  await correr(1000);
  expect(hibrido.modo).toBe("local");
  expect(avisos).toEqual(["Modo sin conexión"]);
});

test("precargar crea el local de antemano (por si después se corta el wifi) y una sola vez", async () => {
  const crear = vi.fn(async () => local);
  const h = new DetectorHibrido(remoto, crear, (f) => avisos.push(f));
  await h.precargar();
  expect(crear).toHaveBeenCalledTimes(1);
  remoto.sano = false;
  await expect(h.detectar(cuadro)).resolves.toBe(DE_LOCAL);
  expect(crear).toHaveBeenCalledTimes(1);
});

test("precargar no falla si el modelo local no carga", async () => {
  const h = new DetectorHibrido(remoto, async () => Promise.reject(new Error("sin modelo")), () => {});
  await expect(h.precargar()).resolves.toBeUndefined();
});

test("si el modelo local no carga, no se reintenta en cada cuadro sino a los 10 s", async () => {
  const crear = vi.fn(async (): Promise<Detector> => Promise.reject(new Error("sin modelo")));
  const h = new DetectorHibrido(null, crear, () => {});
  await expect(h.detectar(cuadro)).rejects.toThrow("sin modelo");
  for (let i = 0; i < 10; i++) {
    await vi.advanceTimersByTimeAsync(500);
    await expect(h.detectar(cuadro)).rejects.toThrow();
  }
  expect(crear).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  await expect(h.detectar(cuadro)).rejects.toThrow();
  expect(crear).toHaveBeenCalledTimes(2);
});

const AVISO_COCO = "En modo sin conexión solo reconozco bancas y obstáculos.";
const localCoco: Detector = { detectar: async () => DE_LOCAL, aviso: AVISO_COCO };

test("respaldo limitado (COCO): el aviso se dice al pasar a local, no al precargar", async () => {
  const h = new DetectorHibrido(remoto, async () => localCoco, (f) => avisos.push(f));
  await h.precargar();
  expect(avisos).toEqual([]);
  remoto.sano = false;
  await h.detectar(cuadro);
  await h.detectar(cuadro);
  expect(avisos).toEqual([`Modo sin conexión. ${AVISO_COCO}`]);
});

test("respaldo limitado sin servidor: el aviso se dice una vez, al primer cuadro", async () => {
  const h = new DetectorHibrido(null, async () => localCoco, (f) => avisos.push(f));
  await h.precargar();
  expect(avisos).toEqual([]);
  await h.detectar(cuadro);
  await h.detectar(cuadro);
  expect(avisos).toEqual([AVISO_COCO]);
});

test("sin servidor configurado: local sin aviso", async () => {
  const h = new DetectorHibrido(null, async () => local, (f) => avisos.push(f));
  expect(h.modo).toBe("local");
  await expect(h.detectar(cuadro)).resolves.toBe(DE_LOCAL);
  expect(avisos).toEqual([]);
});
