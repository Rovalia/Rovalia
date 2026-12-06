// web/src/trayecto/almacen.ts
// El trayecto que Cerca prepara y la guía sigue, guardado en el celular (IndexedDB): la guía lo lee sin red.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md §2
import type { Perfil } from "../cerca/backend";
import type { Coordenada, RutaRovalia } from "../cerca/textos";

export type TrayectoGuardado = {
  id: string;
  creadoEn: number;
  perfil: string;
  origen: Coordenada;
  origenNombre: string;
  destino: Coordenada;
  destinoNombre: string;
  /** La geometría de cada tramo de la ruta, en el orden de la ruta (cada uno puede venir al revés). */
  tramos: Coordenada[][];
  largoM: number;
};

export const MAX_TRAYECTOS = 5;
const BASE = "rovalia";
const ALMACEN = "trayectos";

export function trayectoDesdeRuta(
  ruta: Pick<RutaRovalia, "perfil" | "geojson" | "largo_m">,
  lugares: { origen: Coordenada; origenNombre: string; destino: Coordenada; destinoNombre: string },
  ahora = Date.now(),
  id: string = crypto.randomUUID(),
): TrayectoGuardado {
  return {
    id,
    creadoEn: ahora,
    perfil: ruta.perfil,
    ...lugares,
    tramos: ruta.geojson.features.map((f) => f.geometry.coordinates),
    largoM: ruta.largo_m,
  };
}

/** Hay un recorrido que guiar. La RPC `ruta` devuelve `features: []` si origen y destino caen en el mismo nodo. */
export function rutaConRecorrido(ruta: { geojson: { features: readonly { geometry: { coordinates: readonly Coordenada[] } }[] } }): boolean {
  return ruta.geojson.features.some((f) => f.geometry.coordinates.length >= 2);
}

function abrir(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const pedido = idb.open(BASE, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(ALMACEN, { keyPath: "id" });
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => mal(pedido.error);
  });
}

/** Guarda (o reemplaza, con el mismo id) y deja solo los últimos MAX_TRAYECTOS. */
export async function guardarTrayecto(t: TrayectoGuardado, idb: IDBFactory = indexedDB): Promise<void> {
  const db = await abrir(idb);
  try {
    await new Promise<void>((ok, mal) => {
      const tx = db.transaction(ALMACEN, "readwrite");
      const almacen = tx.objectStore(ALMACEN);
      almacen.put(t);
      const todos = almacen.getAll();
      todos.onsuccess = () => {
        const viejos = (todos.result as TrayectoGuardado[])
          .sort((x, y) => y.creadoEn - x.creadoEn)
          .slice(MAX_TRAYECTOS);
        for (const v of viejos) almacen.delete(v.id);
      };
      tx.oncomplete = () => ok();
      tx.onerror = () => mal(tx.error);
      tx.onabort = () => mal(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function leerTrayecto(id: string, idb: IDBFactory = indexedDB): Promise<TrayectoGuardado | null> {
  const db = await abrir(idb);
  try {
    return await new Promise((ok, mal) => {
      const pedido = db.transaction(ALMACEN, "readonly").objectStore(ALMACEN).get(id);
      pedido.onsuccess = () => ok((pedido.result as TrayectoGuardado | undefined) ?? null);
      pedido.onerror = () => mal(pedido.error);
    });
  } finally {
    db.close();
  }
}

/** El último perfil que se usó en Cerca: la guía lo usa para la ruta hasta un lugar pedido por voz, sin trayecto. */
export const CLAVE_ULTIMO_PERFIL = "rovalia.ultimo-perfil";
const PERFILES_VALIDOS: readonly Perfil[] = ["normal", "silla", "neuro", "mayor"];

export function guardarUltimoPerfil(perfil: string, almacen: Pick<Storage, "setItem"> = localStorage): void {
  try {
    almacen.setItem(CLAVE_ULTIMO_PERFIL, perfil);
  } catch {
    // Sin almacenamiento (modo privado): la guía usará "normal".
  }
}

export function leerUltimoPerfil(almacen: Pick<Storage, "getItem"> = localStorage): Perfil {
  try {
    const v = almacen.getItem(CLAVE_ULTIMO_PERFIL);
    return PERFILES_VALIDOS.find((p) => p === v) ?? "normal";
  } catch {
    return "normal";
  }
}
