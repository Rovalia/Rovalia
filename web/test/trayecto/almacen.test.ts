// web/test/trayecto/almacen.test.ts
import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  MAX_TRAYECTOS,
  guardarTrayecto,
  leerTrayecto,
  rutaConRecorrido,
  trayectoDesdeRuta,
  type TrayectoGuardado,
} from "../../src/trayecto/almacen";
import type { Coordenada } from "../../src/cerca/textos";

const a: Coordenada = [-70.61, -33.425];
const b: Coordenada = [-70.609, -33.424];

const ejemplo = (id: string, creadoEn: number): TrayectoGuardado => ({
  id, creadoEn, perfil: "silla", origen: a, origenNombre: "Mi ubicación", destino: b, destinoNombre: "Biblioteca",
  tramos: [[a, b]], largoM: 140,
});

test("guardar y leer", async () => {
  const idb = new IDBFactory();
  await guardarTrayecto(ejemplo("uno", 1), idb);
  expect(await leerTrayecto("uno", idb)).toEqual(ejemplo("uno", 1));
});

test("un id que no existe da null", async () => {
  expect(await leerTrayecto("no-existe", new IDBFactory())).toBeNull();
});

test(`guarda solo los últimos ${MAX_TRAYECTOS}`, async () => {
  const idb = new IDBFactory();
  for (let i = 1; i <= MAX_TRAYECTOS + 2; i++) await guardarTrayecto(ejemplo(`t${i}`, i), idb);
  expect(await leerTrayecto("t1", idb)).toBeNull();
  expect(await leerTrayecto("t2", idb)).toBeNull();
  expect(await leerTrayecto("t3", idb)).not.toBeNull();
  expect(await leerTrayecto(`t${MAX_TRAYECTOS + 2}`, idb)).not.toBeNull();
});

test("guardar con el mismo id reemplaza (recálculo)", async () => {
  const idb = new IDBFactory();
  await guardarTrayecto(ejemplo("uno", 1), idb);
  await guardarTrayecto({ ...ejemplo("uno", 2), largoM: 90 }, idb);
  expect((await leerTrayecto("uno", idb))?.largoM).toBe(90);
});

test("trayectoDesdeRuta guarda los tramos en el orden de la ruta", () => {
  const ruta = {
    perfil: "silla",
    largo_m: 140.4,
    geojson: {
      type: "FeatureCollection" as const,
      features: [
        { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [a, b] }, properties: {} },
        { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: [b, a] }, properties: {} },
      ],
    },
  };
  const t = trayectoDesdeRuta(ruta, { origen: a, origenNombre: "Mi ubicación", destino: b, destinoNombre: "Biblioteca" }, 7, "id-1");
  expect(t).toEqual({
    id: "id-1", creadoEn: 7, perfil: "silla", origen: a, origenNombre: "Mi ubicación", destino: b,
    destinoNombre: "Biblioteca", tramos: [[a, b], [b, a]], largoM: 140.4,
  });
});

test("rutaConRecorrido: una ruta sin tramos (origen y destino en el mismo punto) no se puede guiar", () => {
  const conTramos = (features: { geometry: { coordinates: Coordenada[] } }[]) => ({ geojson: { features } });
  expect(rutaConRecorrido(conTramos([]))).toBe(false);
  expect(rutaConRecorrido(conTramos([{ geometry: { coordinates: [a, b] } }]))).toBe(true);
});
