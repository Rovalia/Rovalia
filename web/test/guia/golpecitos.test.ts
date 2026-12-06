import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { crearDetectorGolpes, sensorGolpes } from "../../src/guia/golpecitos";

type Muestra = [number, number, number, number];
const grabacion = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "datos/golpes-iphone-20261206.json"), "utf8"),
) as { tramos: { id: string; movimientoLineal: Muestra[] }[] };

/** Pasa una serie por el detector y devuelve en qué momentos detectó un golpecito doble. */
function detectar(serie: Muestra[]): number[] {
  const d = crearDetectorGolpes();
  return serie.filter(([t, x, y, z]) => d.leer(t, x, y, z)).map(([t]) => t);
}
const tramo = (id: string) => grabacion.tramos.find((t) => t.id === id)!.movimientoLineal;

test("grabación real (iPhone al pecho): reconoce los golpecitos dobles, quieto y caminando", () => {
  expect(detectar(tramo("quieto-dobles")).length).toBeGreaterThanOrEqual(11); // 12 hechos, uno muy suave
  expect(detectar(tramo("caminar-dobles")).length).toBeGreaterThanOrEqual(11); // 11 hechos
});

test("grabación real: no confunde pasos, golpes simples ni otros movimientos con un golpecito doble", () => {
  for (const id of ["quieto", "caminar", "caminar-simples", "otro"]) expect(detectar(tramo(id)), id).toEqual([]);
});

/** Una serie a 60 Hz en reposo, con golpes (saltos bruscos de una lectura) en los tiempos dados. */
function serieCon(golpes: { t: number; fuerza: number }[], duracionMs = 3000): Muestra[] {
  const serie: Muestra[] = [];
  for (let t = 0; t <= duracionMs; t += 1000 / 60) {
    const g = golpes.find((x) => t >= x.t && t < x.t + 1000 / 60);
    serie.push([t, 0, 0, g ? g.fuerza : 0]);
  }
  return serie;
}

test("dos golpes fuertes separados por ~250 ms son un golpecito doble, y se avisa una vez", () => {
  expect(detectar(serieCon([{ t: 500, fuerza: 8 }, { t: 750, fuerza: 6 }]))).toHaveLength(1);
});

test("muy juntos (rebote) o muy separados no cuentan", () => {
  expect(detectar(serieCon([{ t: 500, fuerza: 8 }, { t: 550, fuerza: 8 }]))).toEqual([]);
  expect(detectar(serieCon([{ t: 500, fuerza: 8 }, { t: 1200, fuerza: 8 }]))).toEqual([]);
});

test("un primer golpe débil no arma un doble", () => {
  expect(detectar(serieCon([{ t: 500, fuerza: 3.6 }, { t: 750, fuerza: 8 }]))).toEqual([]);
});

test("tras un doble, un tercer golpe no arma otro con el segundo", () => {
  const dets = detectar(serieCon([{ t: 500, fuerza: 8 }, { t: 750, fuerza: 8 }, { t: 1000, fuerza: 8 }]));
  expect(dets).toHaveLength(1);
});

test("sensorGolpes: escucha devicemotion y avisa el golpecito doble; detener lo suelta", () => {
  const oyentes = new Map<string, (e: unknown) => void>();
  const ventana = {
    addEventListener: vi.fn((tipo: string, f: (e: unknown) => void) => oyentes.set(tipo, f)),
    removeEventListener: vi.fn((tipo: string) => oyentes.delete(tipo)),
  };
  const al = vi.fn();
  const s = sensorGolpes({ ventana, ahora: () => reloj, permiso: undefined });
  let reloj = 0;
  const detener = s.vigilar(al);
  for (const [t, , , z] of serieCon([{ t: 500, fuerza: 8 }, { t: 750, fuerza: 8 }])) {
    reloj = t;
    oyentes.get("devicemotion")!({ acceleration: { x: 0, y: 0, z }, accelerationIncludingGravity: null });
  }
  expect(al).toHaveBeenCalledTimes(1);
  detener();
  expect(oyentes.has("devicemotion")).toBe(false);
});

test("sensorGolpes: en iOS pide permiso, y sin permiso no escucha (y lo dice)", async () => {
  const ventana = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const negado = sensorGolpes({ ventana, ahora: () => 0, permiso: async () => "denied" });
  negado.vigilar(() => {});
  expect(await negado.pedirPermiso()).toBe(false);
  expect(ventana.addEventListener).not.toHaveBeenCalled();
  const dado = sensorGolpes({ ventana, ahora: () => 0, permiso: async () => "granted" });
  dado.vigilar(() => {});
  expect(await dado.pedirPermiso()).toBe(true);
  expect(ventana.addEventListener).toHaveBeenCalledWith("devicemotion", expect.any(Function));
  expect(await sensorGolpes({ ventana, ahora: () => 0, permiso: undefined }).pedirPermiso()).toBe(true);
});

/**
 * Con la cámara encendida el modelo ocupa el hilo principal: las lecturas del sensor se atienden en ráfagas, casi
 * todas en el mismo instante. El reloj del detector tiene que reconstruir su separación con `interval`.
 */
test.each([
  ["en ms", 1000 / 60],
  ["en segundos (Safari)", 1 / 60],
])("sensorGolpes: lecturas atendidas en ráfagas, con interval %s, igual arman el doble", (_n, interval) => {
  const oyentes = new Map<string, (e: unknown) => void>();
  const ventana = { addEventListener: vi.fn((t: string, f: (e: unknown) => void) => oyentes.set(t, f)), removeEventListener: vi.fn() };
  let reloj = 0;
  const al = vi.fn();
  sensorGolpes({ ventana, ahora: () => reloj, permiso: undefined }).vigilar(al);
  const serie = serieCon([{ t: 500, fuerza: 8 }, { t: 750, fuerza: 8 }]);
  serie.forEach(([t, , , z], i) => {
    reloj = Math.floor(i / 30) * 500 + 500; // 30 lecturas (500 ms) atendidas juntas: los dos golpes en la misma ráfaga
    oyentes.get("devicemotion")!({ acceleration: { x: 0, y: 0, z }, accelerationIncludingGravity: null, interval, timeStamp: reloj });
    void t;
  });
  expect(al).toHaveBeenCalledTimes(1);
});
