// RPC del relevamiento (migración 20261206000021_relevamiento.sql). Sin sesión: el código de equipo
// va en cada llamada de escritura y lo valida el backend.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CLAVE_PUBLICABLE, URL_SUPABASE } from "../cerca/config";
import type { Cambios, Operacion, PropiedadesTramo, Punto, Tramo } from "./logica";

export class ErrorRelevamiento extends Error {
  constructor(readonly codigo: string) {
    super(MENSAJES[codigo] ?? "Algo falló en el servidor.");
  }
}

const MENSAJES: Record<string, string> = {
  sin_conexion: "Sin conexión. La marca quedó guardada en el teléfono y se enviará sola.",
  codigo_invalido: "El código de equipo no es válido.",
  cambios_invalidos: "Esa combinación no se puede guardar.",
  tramo_desconocido: "Ese tramo ya no existe (se recargó el grafo). Toca el mapa de nuevo.",
  trazo_muy_corto: "El camino grabado mide menos de 5 m.",
  trazo_invalido: "El camino grabado tiene puntos fuera de la zona.",
  coordenadas_invalidas: "Tu posición está fuera de la zona de Rovalia.",
  marca_desconocida: "Esa marca ya se había deshecho.",
  bbox_muy_grande: "Acerca el mapa para ver los tramos.",
};

let cliente: SupabaseClient | undefined;
function supabase(): SupabaseClient {
  cliente ??= createClient(URL_SUPABASE, CLAVE_PUBLICABLE, { auth: { persistSession: false } });
  return cliente;
}

async function rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
  let res;
  try {
    res = await supabase().rpc(nombre, args);
  } catch {
    throw new ErrorRelevamiento("sin_conexion");
  }
  if (res.error) {
    const m = res.error.message;
    throw new ErrorRelevamiento(/^[a-z_]+$/.test(m) ? m : res.status === 0 ? "sin_conexion" : "otro");
  }
  return res.data as T;
}

export type Caja = { minLat: number; minLon: number; maxLat: number; maxLon: number };
const bbox = (c: Caja) => ({ min_lat: c.minLat, min_lon: c.minLon, max_lat: c.maxLat, max_lon: c.maxLon });

export type Marca = {
  id: number; tipo: "tramo" | "punto" | "trazo"; autor: string | null;
  cambios: Cambios & { punto?: string; nota?: string }; creado_en: string; centro: Punto;
};
export type Marcas = {
  mapa: { type: "FeatureCollection"; features: unknown[] };
  ultimas: Marca[];
};

export const entrar = (codigo: string) => rpc<{ ok: boolean; equipo: string | null }>("relevamiento_entrar", { codigo });

export const tramos = (c: Caja) =>
  rpc<{ type: "FeatureCollection"; features: Tramo[] }>("relevamiento_tramos", bbox(c));

export const marcas = (codigo: string, c: Caja) => rpc<Marcas>("relevamiento_marcas", { codigo, ...bbox(c) });

export const deshacer = (codigo: string, marca_id: number) => rpc<{ ok: true }>("relevamiento_deshacer", { codigo, marca_id });

export type Respuesta = { id: number; tramo?: PropiedadesTramo; tramo_id?: number };

const uid = (op: Operacion) => (op.uid ? { cliente_uid: op.uid } : {});

export function enviar(codigo: string, autor: string, op: Operacion): Promise<Respuesta> {
  switch (op.tipo) {
    // Sin uid (marcas en cola de antes del 2026-12-06 11:05) se envía como antes.
    case "tramo":
      return rpc("relevamiento_marcar_tramo", { codigo, tramo_id: op.tramo_id, cambios: op.cambios, autor, ...uid(op) });
    case "punto":
      return rpc("relevamiento_marcar_punto", { codigo, lat: op.lat, lon: op.lon, tipo: op.punto, nota: op.nota, autor, ...uid(op) });
    case "trazo":
      return rpc("relevamiento_trazo", { codigo, coords: op.coords, autor, ...uid(op) });
  }
}
