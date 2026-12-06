// Conexión de Cerca con el backend de Rovalia (Supabase). Todo pasa por las RPC y tablas con RLS:
// la clave publicable es pública por diseño (Supabase la pensó para ir en el navegador).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  type Caja, type Coordenada, type Direccion, ErrorRovalia, type Etiqueta, type EstadoMetro, type Ficha, fichaAFila,
  filaAFicha, type FilaFicha, leerNominatim, type Protocolo, type Resumen, type RutaRovalia, type Safepoint, validarRuta,
  ZONA_ROVALIA,
} from "./textos";

const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL ?? "https://kfysmokfvcqryupexher.supabase.co";
const CLAVE_PUBLICABLE = import.meta.env.VITE_SUPABASE_KEY ?? "sb_publishable_o6QiWer6IxVhgxqA6NgLEQ_TzC8iZ3E";

let cliente: SupabaseClient | undefined;
function supabase(): SupabaseClient {
  cliente ??= createClient(URL_SUPABASE, CLAVE_PUBLICABLE, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "cerca.sesion" },
  });
  return cliente;
}

export const PERFILES = {
  normal: "A pie · referencia",
  silla: "Silla de ruedas o movilidad reducida",
  neuro: "Menos ruido y aglomeración",
  mayor: "Persona mayor (menos pendiente, con bancas)",
} as const;
export type Perfil = keyof typeof PERFILES;

/** Llama una RPC. Un `raise exception 'codigo'` del backend llega como ErrorRovalia(codigo). */
async function rpc<T>(nombre: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  let consulta = supabase().rpc(nombre, args);
  if (signal) consulta = consulta.abortSignal(signal);
  let res;
  try {
    res = await consulta;
  } catch {
    throw new ErrorRovalia(signal?.aborted ? "cancelada" : "sin_conexion");
  }
  if (res.error) {
    if (signal?.aborted) throw new ErrorRovalia("cancelada");
    const codigo = /^[a-z_]+$/.test(res.error.message) ? res.error.message : res.status === 0 ? "sin_conexion" : "otro";
    throw new ErrorRovalia(codigo);
  }
  return res.data as T;
}

export async function ruta(origen: Coordenada, destino: Coordenada, perfil: Perfil, signal?: AbortSignal): Promise<RutaRovalia> {
  const [o_lon, o_lat] = origen;
  const [d_lon, d_lat] = destino;
  return validarRuta(await rpc("ruta", { o_lat, o_lon, d_lat, d_lon, perfil }, signal));
}

/** Como `ruta`, pero puede combinar caminata con Metro y micros (con la afluencia y los ascensores de ahora). */
export async function rutaTransporte(origen: Coordenada, destino: Coordenada, perfil: Perfil, signal?: AbortSignal): Promise<RutaRovalia> {
  const [o_lon, o_lat] = origen;
  const [d_lon, d_lat] = destino;
  return validarRuta(await rpc("ruta_transporte", { o_lat, o_lon, d_lat, d_lon, perfil }, signal));
}

export async function safepointCercano(desde: Coordenada, signal?: AbortSignal): Promise<{ safepoint: Safepoint; ruta: RutaRovalia }> {
  const r = await rpc<{ safepoint?: Safepoint; ruta?: unknown; error?: string }>(
    "safepoint_cercano", { lat: desde[1], lon: desde[0] }, signal);
  if (r?.error) throw new ErrorRovalia(r.error);
  if (!r?.safepoint) throw new ErrorRovalia("respuesta_invalida");
  return { safepoint: r.safepoint, ruta: validarRuta(r.ruta) };
}

export type PropiedadesLugar = {
  id: number; clave: string; tipo: string; nombre: string | null; es_safepoint: boolean;
  wheelchair_boarding: string | null; google_place_id: string | null; categoria: string | null;
  wheelchair: string | null; toilets_wheelchair: string | null; estacion: string | null;
  estado: string | null; fuente_url: string | null;
};
export type LugarEnMapa = { type: "Feature"; geometry: { type: "Point"; coordinates: Coordenada }; properties: PropiedadesLugar };
type Coleccion<F> = { type: "FeatureCollection"; features: F[] };

const argsCaja = ({ min_lat, min_lon, max_lat, max_lon }: Caja) => ({ min_lat, min_lon, max_lat, max_lon });

export const capas = (caja: Caja, signal?: AbortSignal) => rpc<Coleccion<LugarEnMapa>>("capas", argsCaja(caja), signal);
export const puntosFalla = (caja: Caja, signal?: AbortSignal) => rpc<Coleccion<unknown>>("puntos_falla", argsCaja(caja), signal);

export type Lugar = {
  clave: string; nombre: string | null; tipo: string; es_safepoint: boolean; lat: number; lon: number; fuente: string;
  google_place_id: string | null; categoria: string | null; wheelchair: string | null; toilets_wheelchair: string | null;
  wheelchair_boarding: string | null; estacion: string | null; lineas: string[] | null; protocolo: Protocolo;
  accesibilidad: { detalle?: string; [k: string]: unknown } | null; contacto: { telefono?: string; direccion?: string } | null;
  pendiente: string | null; fuente_url: string | null; estado: string | null; verificado_en: string | null;
};

export async function lugar(clave: string, signal?: AbortSignal): Promise<Lugar> {
  const r = await rpc<Lugar & { error?: string }>("lugar", { clave }, signal);
  if (r.error) throw new ErrorRovalia(r.error);
  return r;
}
export const etiquetas = (clave: string, signal?: AbortSignal) => rpc<Etiqueta[]>("etiquetas_de_lugar", { clave }, signal);
export const resumen = (clave: string, signal?: AbortSignal) => rpc<Resumen>("resumen_calificaciones", { clave }, signal);
export const estadoMetro = (estacion: string, signal?: AbortSignal) =>
  rpc<EstadoMetro>("estado_metro_estacion", { estacion }, signal);

// ---- Sesión: anónima, ligada a este navegador. Hace falta para calificar y para guardar la ficha. ----

export async function haySesion(): Promise<boolean> {
  const { data } = await supabase().auth.getSession();
  return Boolean(data.session);
}

async function asegurarSesion(): Promise<void> {
  if (await haySesion()) return;
  const { error } = await supabase().auth.signInAnonymously();
  // Si el proyecto no tiene activadas las sesiones anónimas, Supabase responde con un error de auth.
  if (error) throw new ErrorRovalia(error.status ? "sesion_no_disponible" : "sin_conexion");
}

export type Respuesta = "si" | "no" | "no_se";
export type Calificacion = {
  entrada_silla: Respuesta | null; bano_accesible: Respuesta | null; protocolo_crisis: Respuesta | null;
  ruido: 1 | 2 | 3 | null; comentario: string | null;
};

export async function calificar(clave: string, c: Calificacion): Promise<void> {
  await asegurarSesion();
  await rpc("calificar", { clave, ...c });
}

export async function reportar(id: number): Promise<void> {
  await asegurarSesion();
  await rpc("reportar_calificacion", { id });
}

// ---- Ficha de apoyo (tabla fichas, RLS: solo la dueña). ----

/** La ficha guardada en línea, si este navegador ya tiene sesión. No crea una sesión nueva. */
export async function leerFicha(): Promise<Ficha | null> {
  if (!(await haySesion())) return null;
  const { data, error } = await supabase().from("fichas").select("*").maybeSingle();
  if (error) throw new ErrorRovalia("sin_conexion");
  return data ? filaAFicha(data as FilaFicha) : null;
}

export async function guardarFicha(f: Ficha): Promise<void> {
  await asegurarSesion();
  const { error } = await supabase().from("fichas").upsert(fichaAFila(f), { onConflict: "usuario_id" });
  if (error) throw new ErrorRovalia(error.code === "23514" ? "respuesta_invalida" : "sin_conexion");
}

export async function borrarFicha(): Promise<void> {
  if (!(await haySesion())) return;
  const { error } = await supabase().from("fichas").delete().not("usuario_id", "is", null);
  if (error) throw new ErrorRovalia("sin_conexion");
}

// ---- Peligros en el camino (los ve todo el mundo; quién avisó, no). ----

export type PropiedadesPeligro = { id: number; tipo: string; descripcion: string | null; creado_en: string; propio: boolean };
export type Peligro = { type: "Feature"; geometry: { type: "Point"; coordinates: Coordenada }; properties: PropiedadesPeligro };

export const peligros = (caja: Caja, signal?: AbortSignal) => rpc<Coleccion<Peligro>>("peligros", argsCaja(caja), signal);

export async function avisarPeligro(posicion: Coordenada, tipo: string, descripcion: string): Promise<void> {
  await asegurarSesion();
  await rpc("avisar_peligro", { lat: posicion[1], lon: posicion[0], tipo, descripcion });
}

export async function quitarPeligro(id: number): Promise<boolean> {
  await asegurarSesion();
  return rpc<boolean>("quitar_peligro", { id });
}

// ---- Encuesta al terminar un trayecto. ----

export type Encuesta = {
  perfil: Perfil; origen: Coordenada; destino: Coordenada; destino_clave: string | null; largo_m: number | null;
  llego: "si" | "con_dificultad" | "no"; valoracion: number; accesible: "si" | "en_parte" | "no" | null;
  ruido: 1 | 2 | 3 | null; comentario: string | null;
};

export async function valorarTrayecto(e: Encuesta): Promise<void> {
  await asegurarSesion();
  await rpc("valorar_trayecto", {
    perfil: e.perfil, o_lat: e.origen[1], o_lon: e.origen[0], d_lat: e.destino[1], d_lon: e.destino[0],
    destino_clave: e.destino_clave, largo_m: e.largo_m, llego: e.llego, valoracion: e.valoracion,
    accesible: e.accesible, ruido: e.ruido, comentario: e.comentario,
  });
}

// ---- Direcciones: Nominatim (OpenStreetMap), acotado a la zona de Rovalia. Máximo 1 consulta por segundo. ----

let ultimaBusqueda = 0;
export async function buscarDireccion(texto: string, signal?: AbortSignal): Promise<Direccion[]> {
  const espera = ultimaBusqueda + 1000 - Date.now();
  if (espera > 0) await new Promise(r => setTimeout(r, espera));
  if (signal?.aborted) throw new ErrorRovalia("cancelada");
  ultimaBusqueda = Date.now();
  const { oeste, norte, este, sur } = ZONA_ROVALIA;
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({
    q: texto, format: "jsonv2", limit: "6", countrycodes: "cl", bounded: "1", "accept-language": "es",
    viewbox: [oeste, norte, este, sur].join(","),
  });
  let res: Response;
  try {
    res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  } catch {
    throw new ErrorRovalia(signal?.aborted ? "cancelada" : "sin_conexion");
  }
  if (!res.ok) throw new ErrorRovalia("sin_conexion");
  return leerNominatim(await res.json());
}
