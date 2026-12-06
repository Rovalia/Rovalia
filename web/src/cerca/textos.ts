// Lógica pura de Cerca: valida lo que devuelve el backend y lo convierte en texto para la persona.
// Rovalia describe, nunca ordena: los textos dicen qué hay, no qué hacer.
import { CONF_MINIMA } from "../guia/orientacion";
import type { Deteccion } from "../guia/tipos";

export class ErrorRovalia extends Error {
  constructor(readonly codigo: string) {
    super(mensajeDeError(codigo));
  }
}

const MENSAJES: Record<string, string> = {
  fuera_de_area: "Uno de los puntos está fuera de la zona que cubre Rovalia (Providencia y Las Condes).",
  muy_lejos: "El origen y el destino están a más de 10 km. Rovalia calcula trayectos a pie.",
  sin_ruta: "Rovalia no encontró un trayecto para este perfil.",
  perfil_invalido: "Ese perfil de ruta no está disponible.",
  sin_safepoint: "No hay lugares de pausa a menos de 2 km.",
  no_autenticado: "Para hacer esto hace falta una sesión de Cerca.",
  sesion_no_disponible: "Por ahora Cerca no puede guardar datos en línea.",
  clave_desconocida: "Este lugar no se puede calificar.",
  calificacion_desconocida: "Esa calificación ya no existe.",
  bbox_muy_grande: "Acerca el mapa para ver los lugares.",
  sin_lugar: "No se encontró este lugar.",
  respuesta_invalida: "Rovalia devolvió una respuesta que Cerca no puede mostrar.",
  sin_conexion: "No se pudo conectar con Rovalia. Comprueba la conexión e inténtalo de nuevo.",
  cancelada: "La consulta se canceló o tardó demasiado.",
};

export function mensajeDeError(codigo: string): string {
  return MENSAJES[codigo] ?? "Algo falló al consultar Rovalia. Inténtalo de nuevo.";
}

export type Coordenada = [lon: number, lat: number];

export type Protocolo = {
  sala_calma?: boolean | null;
  personal_capacitado?: boolean | null;
  hora_silenciosa?: { dias?: string; desde?: string; hasta?: string } | null;
} | null;

export type Safepoint = {
  id: number; nombre: string | null; tipo: string; lat: number; lon: number;
  protocolo?: Protocolo; fuente_url?: string | null;
};

export type Linea = { type: "Feature"; geometry: { type: "LineString"; coordinates: Coordenada[] }; properties: Record<string, unknown> };

export type RutaRovalia = {
  perfil: string;
  geojson: { type: "FeatureCollection"; features: Linea[] };
  largo_m: number;
  costo: number;
  ruido_medio: number | null;
  tramos_desconocidos: number;
  safepoints: Safepoint[];
};

const esCoordenada = (p: unknown): p is Coordenada =>
  Array.isArray(p) && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90;

const esLugarValido = (s: unknown): s is Safepoint => {
  const l = s as Safepoint | null;
  return Boolean(l) && esCoordenada([l!.lon, l!.lat]);
};

/** Valida la respuesta de `ruta` (o la `ruta` de `safepoint_cercano`). Lanza ErrorRovalia con el código del backend. */
export function validarRuta(json: unknown): RutaRovalia {
  const r = json as Partial<RutaRovalia> & { error?: string } | null;
  if (r && typeof r.error === "string") throw new ErrorRovalia(r.error);
  const features = r?.geojson?.features;
  if (!r || r.geojson?.type !== "FeatureCollection" || !Array.isArray(features)) {
    throw new ErrorRovalia("respuesta_invalida");
  }
  const validas = features.every(f => f?.geometry?.type === "LineString" && Array.isArray(f.geometry.coordinates)
    && f.geometry.coordinates.length >= 2 && f.geometry.coordinates.every(esCoordenada));
  if (!validas) throw new ErrorRovalia("respuesta_invalida");
  return {
    perfil: String(r.perfil ?? ""),
    geojson: { type: "FeatureCollection", features },
    largo_m: Number(r.largo_m) || 0,
    costo: Number(r.costo) || 0,
    ruido_medio: Number.isFinite(r.ruido_medio) ? Number(r.ruido_medio) : null,
    tramos_desconocidos: Number(r.tramos_desconocidos) || 0,
    safepoints: (Array.isArray(r.safepoints) ? r.safepoints : []).filter(esLugarValido),
  };
}

export function describirProtocolo(p: Protocolo | undefined): string[] {
  if (!p) return [];
  const textos: string[] = [];
  if (p.sala_calma) textos.push("Sala de calma");
  if (p.personal_capacitado) textos.push("Personal capacitado");
  const h = p.hora_silenciosa;
  if (h && typeof h === "object") {
    const horario = h.desde && h.hasta ? `de ${h.desde} a ${h.hasta}` : "";
    textos.push("Hora silenciosa: " + [h.dias, horario].filter(Boolean).join(", "));
  }
  return textos;
}

type Conteo = { si: number; no: number; no_se: number };
export type Resumen = {
  n: number; entrada_silla: Conteo; bano_accesible: Conteo; protocolo_crisis: Conteo;
  ruido_medio: number | null; comentarios: { id: number; texto: string; creado_en: string }[];
};

const decimal = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });

export function describirResumen(r: Resumen): string[] {
  if (!r.n) return ["Nadie ha calificado este lugar todavía."];
  const lineas: string[] = [];
  const conteo = (c: Conteo, frase: string) => {
    const respondieron = c.si + c.no;
    if (respondieron) lineas.push(`${c.si} de ${respondieron} ${frase}.`);
  };
  conteo(r.entrada_silla, "pudieron entrar en silla de ruedas");
  conteo(r.bano_accesible, "encontraron baño accesible");
  conteo(r.protocolo_crisis, "dicen que el personal sabe apoyar en una crisis");
  if (r.ruido_medio != null) {
    const nivel = r.ruido_medio < 1.5 ? "bajo" : r.ruido_medio < 2.5 ? "medio" : "alto";
    lineas.push(`Ruido: ${nivel} (${decimal.format(r.ruido_medio)} de 3).`);
  }
  return lineas;
}

const ETIQUETAS: Record<string, string> = {
  entrada_con_escalon: "Entrada con escalón", rampa: "Rampa", bano_accesible: "Baño accesible", ascensor: "Ascensor",
  ruidoso: "Ruidoso", tranquilo: "Tranquilo", sala_calma: "Sala de calma",
  personal_capacitado: "Personal capacitado", hora_silenciosa: "Hora silenciosa",
};

export type Etiqueta = { etiqueta: string; valor: string; evidencia: string };

export function textoEtiqueta(e: Etiqueta): string {
  const nombre = ETIQUETAS[e.etiqueta] ?? e.etiqueta;
  return `${nombre}: ${e.valor === "si" ? "sí" : "no"} («${e.evidencia}»)`;
}

export type EstadoMetro = {
  estacion?: string; abierta?: boolean | null; ascensores_fuera?: number | null; ascensores_total?: number | null;
  error?: string;
};

export function describirEstadoMetro(e: EstadoMetro): string {
  if (e.error || !e.estacion) return "Sin dato del estado de la estación.";
  const estacion = e.abierta == null ? "Estado de la estación sin dato." : e.abierta ? "Estación abierta." : "Estación cerrada.";
  const ascensores = e.ascensores_total == null || e.ascensores_fuera == null
    ? "Sin dato de ascensores."
    : e.ascensores_fuera === 0
      ? `Los ${e.ascensores_total} ascensores funcionan.`
      : `${e.ascensores_fuera} de ${e.ascensores_total} ascensores fuera de servicio.`;
  return `${estacion} ${ascensores}`;
}

/** La ficha tal como la maneja el front (nombres de miru-crami). */
export type Ficha = {
  alias: string; condition: string; communication: string; needs: string; avoid: string;
  directAlertLocation: string; guardianName: string;
  guardianConsent: boolean; directAlert: boolean; startWithOrientation: boolean;
};

export type FilaFicha = {
  alias: string; condicion: string | null; comunicacion: string | null; necesidades: string; evitar: string | null;
  ubicacion_aviso: string | null; permiso_tutor: boolean; nombre_tutor: string | null;
  aviso_directo: boolean; abrir_orientacion: boolean;
};

const nulo = (v: string) => (v.trim() ? v.trim() : null);

export function fichaAFila(f: Ficha): FilaFicha {
  return {
    alias: f.alias.trim(), condicion: nulo(f.condition), comunicacion: nulo(f.communication),
    necesidades: f.needs.trim(), evitar: nulo(f.avoid), ubicacion_aviso: nulo(f.directAlertLocation),
    permiso_tutor: f.guardianConsent, nombre_tutor: f.guardianConsent ? nulo(f.guardianName) : null,
    aviso_directo: f.directAlert, abrir_orientacion: f.startWithOrientation,
  };
}

export function filaAFicha(r: FilaFicha): Ficha {
  return {
    alias: r.alias, condition: r.condicion ?? "", communication: r.comunicacion ?? "", needs: r.necesidades,
    avoid: r.evitar ?? "", directAlertLocation: r.ubicacion_aviso ?? "", guardianName: r.nombre_tutor ?? "",
    guardianConsent: r.permiso_tutor, directAlert: r.aviso_directo, startWithOrientation: r.abrir_orientacion,
  };
}

export type Limites = { oeste: number; sur: number; este: number; norte: number };
export type Caja = { min_lat: number; min_lon: number; max_lat: number; max_lon: number; recortada: boolean };

/** `capas` y `puntos_falla` aceptan cajas de hasta 0,1°; Cerca pide como máximo 0,04° (unas pocas cuadras). */
export function cajaParaCapas(l: Limites, lado = 0.04): Caja {
  if (l.este - l.oeste <= lado && l.norte - l.sur <= lado) {
    return { min_lat: l.sur, min_lon: l.oeste, max_lat: l.norte, max_lon: l.este, recortada: false };
  }
  const lon = (l.este + l.oeste) / 2;
  const lat = (l.norte + l.sur) / 2;
  const m = lado / 2;
  return { min_lat: lat - m, min_lon: lon - m, max_lat: lat + m, max_lon: lon + m, recortada: true };
}

function lado(d: Deteccion): string {
  const x = (d.caja[0] + d.caja[2]) / 2;
  return x < 0.35 ? "a la izquierda" : x > 0.65 ? "a la derecha" : "al centro";
}

/** "Veo puerta a la derecha y persona al centro." Una mención por clase, la más segura; hasta 4. */
export function describirDetecciones(detecciones: Deteccion[]): string {
  const mejor = new Map<string, Deteccion>();
  for (const d of detecciones) {
    if (d.conf < CONF_MINIMA) continue;
    if ((mejor.get(d.clase)?.conf ?? 0) < d.conf) mejor.set(d.clase, d);
  }
  const partes = [...mejor.values()].sort((a, b) => b.conf - a.conf).slice(0, 4).map(d => `${d.clase} ${lado(d)}`);
  if (!partes.length) return "No pude identificar objetos en esta imagen.";
  return "Veo " + new Intl.ListFormat("es-CL", { type: "conjunction" }).format(partes) + ".";
}
