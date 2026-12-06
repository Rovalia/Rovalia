// web/test/guia/destinos.test.ts
import { expect, test, vi } from "vitest";
import type { LugarEnMapa } from "../../src/cerca/backend";
import { ErrorRovalia, type Coordenada, type RutaRovalia } from "../../src/cerca/textos";
import {
  buscarDestino, cajaAlrededor, FRASE_FUERA_DE_AREA, FRASE_MUY_LEJOS, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_SIN_POSICION,
  fraseSinRuta, fraseTrayectoListo, lugarMasCercano,
  NOMBRE_TIPO, posicionDelNavegador, todasLasFrasesDestinos, type BackendDestinos, type FuenteDestinos,
} from "../../src/guia/destinos";
import { desplazar, distanciaM } from "../../src/guia/trayecto";
import { esperarSinOrdenes } from "./sinOrdenes";

const DESDE: Coordenada = [-70.61, -33.425];
const p = (este: number, norte: number) => desplazar(DESDE, este, norte);

function lugar(tipo: string, punto: Coordenada, nombre: string | null = null, id = 1): LugarEnMapa {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: punto },
    properties: {
      id, clave: `k${id}`, tipo, nombre, es_safepoint: false, wheelchair_boarding: null, google_place_id: null,
      categoria: null, wheelchair: null, toilets_wheelchair: null, estacion: null, estado: null, fuente_url: null,
    },
  };
}

function rutaRecta(o: Coordenada, d: Coordenada, perfil = "normal"): RutaRovalia {
  return {
    perfil,
    geojson: { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "LineString", coordinates: [o, d] }, properties: {} }] },
    largo_m: distanciaM(o, d), costo: 0, ruido_medio: null, tramos_desconocidos: 0, safepoints: [],
  };
}
const rutaVacia = (): RutaRovalia => ({ ...rutaRecta(DESDE, DESDE), geojson: { type: "FeatureCollection", features: [] } });

const BANO = lugar("bano", p(0, 350), "Baño del parque", 1);
const BANO_LEJOS = lugar("bano", p(0, 600), null, 2);
const BANCA = lugar("banca", p(0, 20), null, 3);
const SP = p(0, 350);

function backendFalso(cambios: Partial<BackendDestinos> = {}): BackendDestinos {
  return {
    capas: vi.fn(async () => ({ type: "FeatureCollection" as const, features: [BANO_LEJOS, BANCA, BANO] })),
    ruta: vi.fn(async (o: Coordenada, d: Coordenada, perfil: string) => rutaRecta(o, d, perfil)),
    safepointCercano: vi.fn(async () => ({
      safepoint: { id: 9, nombre: "Biblioteca de Providencia", tipo: "biblioteca", lon: SP[0], lat: SP[1] },
      ruta: rutaRecta(DESDE, SP, "neuro"),
    })),
    ...cambios,
  } as BackendDestinos;
}

function fuente(b: BackendDestinos, cambios: Partial<FuenteDestinos> = {}): FuenteDestinos & { guardar: ReturnType<typeof vi.fn> } {
  return { posicion: async () => DESDE, backend: async () => b, guardar: vi.fn(async () => {}), ahora: () => 42, ...cambios } as never;
}

test("lugarMasCercano: el más cercano del tipo pedido; otros tipos no cuentan; null si no hay", () => {
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "bano", DESDE)).toBe(BANO);
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "banca", DESDE)).toBe(BANCA);
  expect(lugarMasCercano([BANO_LEJOS, BANCA, BANO], "ascensor", DESDE)).toBeNull();
});

test("cajaAlrededor: ~1 km por lado, centrada en la persona", () => {
  const c = cajaAlrededor(DESDE);
  expect(distanciaM([c.min_lon, c.min_lat], [c.min_lon, c.max_lat])).toBeCloseTo(1000, -1);
  expect(distanciaM([c.min_lon, c.min_lat], [c.max_lon, c.min_lat])).toBeCloseTo(1000, -1);
  expect((c.min_lat + c.max_lat) / 2).toBeCloseTo(DESDE[1], 6);
  expect(c.recortada).toBe(false);
});

test("nombres por defecto según el tipo", () => {
  expect(NOMBRE_TIPO).toEqual({ pausa: "Lugar de pausa", bano: "Baño público", ascensor: "Ascensor de Metro", banca: "Banca", parada: "Parada" });
});

test("lugar de pausa: safepoint_cercano, trayecto guardado y 'Te llevo a …'", async () => {
  const b = backendFalso();
  const f = fuente(b);
  const r = await buscarDestino("pausa", "silla", f);
  expect(b.safepointCercano).toHaveBeenCalledWith(DESDE, expect.any(AbortSignal));
  expect(r.frase).toBe("Te llevo a Biblioteca de Providencia, a 350 metros.");
  expect(r.trayecto).toMatchObject({ perfil: "neuro", origen: DESDE, origenNombre: "Mi ubicación", destino: SP, destinoNombre: "Biblioteca de Providencia", creadoEn: 42 });
  expect(f.guardar).toHaveBeenCalledWith(r.trayecto);
});

test("lugar de pausa sin nombre: 'Lugar de pausa'", async () => {
  const b = backendFalso({
    safepointCercano: vi.fn(async () => ({ safepoint: { id: 9, nombre: null, tipo: "biblioteca", lon: SP[0], lat: SP[1] }, ruta: rutaRecta(DESDE, SP, "neuro") })),
  });
  expect((await buscarDestino("pausa", "normal", fuente(b))).frase).toBe("Te llevo a Lugar de pausa, a 350 metros.");
});

test("otro tipo: capas alrededor, el más cercano y la ruta con el perfil dado", async () => {
  const b = backendFalso();
  const r = await buscarDestino("bano", "silla", fuente(b));
  expect(b.capas).toHaveBeenCalledWith(cajaAlrededor(DESDE), expect.any(AbortSignal));
  expect(b.ruta).toHaveBeenCalledWith(DESDE, BANO.geometry.coordinates, "silla", expect.any(AbortSignal));
  expect(r.frase).toBe("Te llevo a Baño del parque, a 350 metros.");
  expect(r.trayecto?.destinoNombre).toBe("Baño del parque");
});

test("un lugar sin nombre toma el nombre de su tipo", async () => {
  const b = backendFalso({ capas: vi.fn(async () => ({ type: "FeatureCollection" as const, features: [BANO_LEJOS] })) });
  expect((await buscarDestino("bano", "normal", fuente(b))).frase).toBe("Te llevo a Baño público, a 600 metros.");
});

test("sin lugar de ese tipo: no encontré, y no pide ruta", async () => {
  const b = backendFalso();
  const r = await buscarDestino("ascensor", "normal", fuente(b));
  expect(r).toEqual({ frase: "No encontré un ascensor cerca.", trayecto: null });
  expect(b.ruta).not.toHaveBeenCalled();
});

test("sin_safepoint del backend: no encontré un lugar de pausa", async () => {
  const b = backendFalso({ safepointCercano: vi.fn(async () => { throw new ErrorRovalia("sin_safepoint"); }) });
  expect(await buscarDestino("pausa", "normal", fuente(b))).toEqual({ frase: "No encontré un lugar de pausa cerca.", trayecto: null });
});

test("ruta vacía: ya está ahí, sin trayecto ni guardado", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => rutaVacia()) });
  const f = fuente(b);
  expect(await buscarDestino("bano", "normal", f)).toEqual({ frase: "Ya estás en Baño del parque.", trayecto: null });
  expect(f.guardar).not.toHaveBeenCalled();
});

test("error de red: no pude buscar", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => { throw new ErrorRovalia("sin_conexion"); }) });
  expect(await buscarDestino("bano", "normal", fuente(b))).toEqual({ frase: FRASE_SIN_CONEXION_BUSQUEDA, trayecto: null });
});

test("pasado el tiempo máximo: no pude buscar, y la consulta se cancela", async () => {
  let senal: AbortSignal | undefined;
  const b = backendFalso({ capas: vi.fn((_c, s?: AbortSignal) => { senal = s; return new Promise<never>(() => {}); }) });
  expect(await buscarDestino("bano", "normal", fuente(b), 20)).toEqual({ frase: FRASE_SIN_CONEXION_BUSQUEDA, trayecto: null });
  expect(senal?.aborted).toBe(true);
});

test("sin_ruta del backend: no encontré una ruta hasta el lugar elegido", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => { throw new ErrorRovalia("sin_ruta"); }) });
  expect(await buscarDestino("bano", "silla", fuente(b))).toEqual({ frase: "No encontré una ruta hasta Baño del parque.", trayecto: null });
  expect(fraseSinRuta("Baño del parque")).toBe("No encontré una ruta hasta Baño del parque.");
});

test("sin_ruta hasta el lugar de pausa: con el nombre por defecto", async () => {
  const b = backendFalso({ safepointCercano: vi.fn(async () => { throw new ErrorRovalia("sin_ruta"); }) });
  expect(await buscarDestino("pausa", "normal", fuente(b))).toEqual({ frase: "No encontré una ruta hasta Lugar de pausa.", trayecto: null });
});

test("fuera_de_area: Rovalia todavía no cubre esta zona", async () => {
  const b = backendFalso({ capas: vi.fn(async () => { throw new ErrorRovalia("fuera_de_area"); }) });
  expect(FRASE_FUERA_DE_AREA).toBe("Rovalia todavía no cubre esta zona.");
  expect(await buscarDestino("bano", "normal", fuente(b))).toEqual({ frase: FRASE_FUERA_DE_AREA, trayecto: null });
  const sp = backendFalso({ safepointCercano: vi.fn(async () => { throw new ErrorRovalia("fuera_de_area"); }) });
  expect((await buscarDestino("pausa", "normal", fuente(sp))).frase).toBe(FRASE_FUERA_DE_AREA);
});

test("muy_lejos: el lugar queda muy lejos para ir a pie", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => { throw new ErrorRovalia("muy_lejos"); }) });
  expect(FRASE_MUY_LEJOS).toBe("El lugar queda muy lejos para ir a pie.");
  expect(await buscarDestino("bano", "normal", fuente(b))).toEqual({ frase: FRASE_MUY_LEJOS, trayecto: null });
});

test("otros códigos del backend: no pude buscar", async () => {
  const b = backendFalso({ ruta: vi.fn(async () => { throw new ErrorRovalia("perfil_invalido"); }) });
  expect((await buscarDestino("bano", "normal", fuente(b))).frase).toBe(FRASE_SIN_CONEXION_BUSQUEDA);
});

test("si la posición no llega a tiempo: no sé dónde estás, y no carga el backend", async () => {
  const backend = vi.fn(async () => backendFalso());
  const f = fuente(backendFalso(), { posicion: () => new Promise<never>(() => {}), backend });
  expect(await buscarDestino("bano", "normal", f, 20)).toEqual({ frase: FRASE_SIN_POSICION, trayecto: null });
  expect(backend).not.toHaveBeenCalled();
});

test("sin posición: no sé dónde estás, y no carga el backend", async () => {
  const backend = vi.fn(async () => backendFalso());
  const r = await buscarDestino("bano", "normal", fuente(backendFalso(), { posicion: async () => { throw new Error("x"); }, backend }));
  expect(r).toEqual({ frase: FRASE_SIN_POSICION, trayecto: null });
  expect(backend).not.toHaveBeenCalled();
});

test("si no se puede guardar, igual se guía", async () => {
  const r = await buscarDestino("bano", "normal", fuente(backendFalso(), { guardar: vi.fn(async () => { throw new Error("idb"); }) }));
  expect(r.trayecto).not.toBeNull();
});

test("posicionDelNavegador: GPS preciso, 10 s, acepta una lectura de hasta 30 s", async () => {
  const getCurrentPosition = vi.fn((ok: PositionCallback, _mal?: PositionErrorCallback, _opciones?: PositionOptions) => ok({ coords: { longitude: -70.6, latitude: -33.4 } } as GeolocationPosition));
  expect(await posicionDelNavegador({ getCurrentPosition })).toEqual([-70.6, -33.4]);
  expect(getCurrentPosition.mock.calls[0][2]).toEqual({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  await expect(posicionDelNavegador(undefined)).rejects.toThrow();
});

test("trayecto listo con la guía en pausa: lo dice sin 'te llevo', con los metros redondeados", () => {
  expect(fraseTrayectoListo("Baño del parque", 347)).toBe("Trayecto listo hasta Baño del parque, a 350 metros. La guía está en pausa.");
  expect(todasLasFrasesDestinos()).toContain(fraseTrayectoListo("Biblioteca de Providencia", 350));
  expect(todasLasFrasesDestinos()).toEqual(expect.arrayContaining([FRASE_FUERA_DE_AREA, FRASE_MUY_LEJOS, fraseSinRuta("Biblioteca de Providencia")]));
});

test("ninguna frase de la búsqueda da órdenes", () => {
  esperarSinOrdenes(todasLasFrasesDestinos());
});
