// web/src/guia/destinos.ts
// Busca el lugar pedido por voz (el más cercano de su tipo), pide la ruta hasta él y arma el trayecto.
// El backend se pasa como función: la página lo carga recién al buscar (import()).
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §5
import type * as Backend from "../cerca/backend";
import type { LugarEnMapa, Perfil } from "../cerca/backend";
import type { Caja, Coordenada, RutaRovalia } from "../cerca/textos";
import { rutaConRecorrido, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { LUGAR_CON_ARTICULO } from "./atender";
import { largoDelTrayecto, redondearMetros } from "./navegacion";
import type { LugarPedido } from "./pedidos";
import { distanciaM } from "./trayecto";

/** Una lectura del GPS de la guía más nueva que esto sirve de punto de partida. */
export const RECIENTE_MS = 30_000;
/** Tiempo máximo de toda la búsqueda: la posición y las consultas al backend. */
export const BUSQUEDA_MAX_MS = 10_000;
export const LADO_CAJA_M = 1000;

export const NOMBRE_TIPO: Record<LugarPedido, string> = {
  pausa: "Lugar de pausa",
  bano: "Baño público",
  ascensor: "Ascensor de Metro",
  banca: "Banca",
  parada: "Parada",
};
export const FRASE_SIN_POSICION = "No sé dónde estás. Revisa que la ubicación esté activa.";
export const FRASE_SIN_CONEXION_BUSQUEDA = "No pude buscar el lugar. Revisa la conexión.";
export const FRASE_YA_BUSCANDO = "Ya estoy buscando.";
export const FRASE_FUERA_DE_AREA = "Rovalia todavía no cubre esta zona.";
export const FRASE_MUY_LEJOS = "El lugar queda muy lejos para ir a pie.";
export const fraseSinRuta = (nombre: string) => `No encontré una ruta hasta ${nombre}.`;
export const fraseNoEncontre = (lugar: LugarPedido) => `No encontré ${LUGAR_CON_ARTICULO[lugar]} cerca.`;
export const fraseTeLlevo = (nombre: string, m: number) => `Te llevo a ${nombre}, a ${redondearMetros(m)} metros.`;
export const fraseYaEstas = (nombre: string) => `Ya estás en ${nombre}.`;
/** El trayecto llegó con la guía en pausa (se pausó mientras buscaba): queda listo, sin "Te llevo". */
export const fraseTrayectoListo = (nombre: string, m: number) =>
  `Trayecto listo hasta ${nombre}, a ${redondearMetros(m)} metros. La guía está en pausa.`;

export type BackendDestinos = Pick<typeof Backend, "ruta" | "safepointCercano" | "capas">;
export type FuenteDestinos = {
  /** Dónde está la persona; lanza si no se sabe. */
  posicion(): Promise<Coordenada>;
  backend(): Promise<BackendDestinos>;
  guardar(t: TrayectoGuardado): Promise<void>;
  ahora?: () => number;
};
export type ResultadoDestino = { frase: string; trayecto: TrayectoGuardado | null };

/** Una caja de `ladoM` por lado alrededor del punto, para `capas`. */
export function cajaAlrededor([lon, lat]: Coordenada, ladoM = LADO_CAJA_M): Caja {
  const dLat = ladoM / 2 / 111_320;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  return { min_lat: lat - dLat, min_lon: lon - dLon, max_lat: lat + dLat, max_lon: lon + dLon, recortada: false };
}

/** El lugar del tipo pedido más cercano en línea recta; null si no hay ninguno. */
export function lugarMasCercano(lugares: readonly LugarEnMapa[], tipo: Exclude<LugarPedido, "pausa">, desde: Coordenada): LugarEnMapa | null {
  let mejor: LugarEnMapa | null = null;
  let mejorM = Infinity;
  for (const l of lugares) {
    if (l.properties.tipo !== tipo) continue;
    const m = distanciaM(desde, l.geometry.coordinates);
    if (m < mejorM) {
      mejor = l;
      mejorM = m;
    }
  }
  return mejor;
}

/** La posición del GPS del navegador, como [lon, lat]. */
export function posicionDelNavegador(
  geo: Pick<Geolocation, "getCurrentPosition"> | undefined = globalThis.navigator?.geolocation,
): Promise<Coordenada> {
  return new Promise((ok, mal) => {
    if (!geo) return mal(new Error("sin_geolocalizacion"));
    geo.getCurrentPosition(
      (p) => ok([p.coords.longitude, p.coords.latitude]),
      mal,
      { enableHighAccuracy: true, timeout: BUSQUEDA_MAX_MS, maximumAge: RECIENTE_MS },
    );
  });
}

/** Rechaza si la señal se cancela, aunque la promesa no la escuche. */
function conLimite<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((ok, mal) => {
    if (signal.aborted) return mal(new Error("cancelada"));
    signal.addEventListener("abort", () => mal(new Error("cancelada")), { once: true });
    p.then(ok, mal);
  });
}

export async function buscarDestino(
  lugar: LugarPedido,
  perfil: Perfil,
  fuente: FuenteDestinos,
  limiteMs = BUSQUEDA_MAX_MS,
): Promise<ResultadoDestino> {
  const nada = (frase: string): ResultadoDestino => ({ frase, trayecto: null });
  // Un solo reloj para toda la búsqueda, también la posición.
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), limiteMs);
  const { signal } = control;
  /** El lugar elegido; antes de elegirlo (o si lo elige el backend), el nombre de su tipo. */
  let nombre = NOMBRE_TIPO[lugar];
  try {
    let desde: Coordenada;
    try {
      desde = await conLimite(fuente.posicion(), signal);
    } catch {
      return nada(FRASE_SIN_POSICION);
    }
    const b = await conLimite(fuente.backend(), signal);
    let destino: Coordenada;
    let ruta: RutaRovalia;
    if (lugar === "pausa") {
      // El backend elige entre los 10 más cercanos y calcula la ruta con el perfil neuro.
      const r = await conLimite(b.safepointCercano(desde, signal), signal);
      destino = [r.safepoint.lon, r.safepoint.lat];
      nombre = r.safepoint.nombre || NOMBRE_TIPO.pausa;
      ruta = r.ruta;
    } else {
      const capas = await conLimite(b.capas(cajaAlrededor(desde), signal), signal);
      const l = lugarMasCercano(capas.features, lugar, desde);
      if (!l) return nada(fraseNoEncontre(lugar));
      destino = l.geometry.coordinates;
      nombre = l.properties.nombre || NOMBRE_TIPO[lugar];
      ruta = await conLimite(b.ruta(desde, destino, perfil, signal), signal);
    }
    if (!rutaConRecorrido(ruta)) return nada(fraseYaEstas(nombre));
    const lugares = { origen: desde, origenNombre: "Mi ubicación", destino, destinoNombre: nombre };
    const t = trayectoDesdeRuta(ruta, lugares, (fuente.ahora ?? Date.now)());
    await fuente.guardar(t).catch(() => {}); // sin guardarlo igual se guía; solo no queda para después
    return { frase: fraseTeLlevo(nombre, largoDelTrayecto(t)), trayecto: t };
  } catch (e) {
    switch ((e as { codigo?: string } | null)?.codigo) {
      case "sin_safepoint":
        return nada(fraseNoEncontre(lugar));
      case "sin_ruta":
        return nada(fraseSinRuta(nombre));
      case "fuera_de_area":
        return nada(FRASE_FUERA_DE_AREA);
      case "muy_lejos":
        return nada(FRASE_MUY_LEJOS);
      default: // sin_conexion, el tiempo máximo y lo demás
        return nada(FRASE_SIN_CONEXION_BUSQUEDA);
    }
  } finally {
    clearTimeout(reloj);
  }
}

/** Todas las frases de este módulo, para la prueba de que ninguna da órdenes. */
export function todasLasFrasesDestinos(): string[] {
  const lugares = Object.keys(NOMBRE_TIPO) as LugarPedido[];
  return [
    FRASE_SIN_POSICION, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_YA_BUSCANDO, FRASE_FUERA_DE_AREA, FRASE_MUY_LEJOS,
    fraseSinRuta("Biblioteca de Providencia"),
    fraseTeLlevo("Biblioteca de Providencia", 350), fraseYaEstas("Biblioteca de Providencia"),
    fraseTrayectoListo("Biblioteca de Providencia", 350),
    ...lugares.map(fraseNoEncontre),
  ];
}
