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
  muy_lejos: "El origen y el destino están a más de 10 km: es mucho para ir solo a pie. En «Cómo ir», elige «A pie, en Metro y micro».",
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
  coordenadas_invalidas: "Ese punto no es válido. Elige otro en el mapa.",
  peligro_invalido: "Elige qué tipo de peligro quieres avisar.",
  demasiados_avisos: "Ya enviaste muchos avisos hoy. Inténtalo mañana.",
  encuesta_invalida: "Revisa las respuestas de la encuesta.",
  sin_direccion: "No se encontró esa dirección en Providencia ni Las Condes.",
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

export type ParadaEtapa = { id: string; nombre: string; lat: number; lon: number };
export type Afluencia = { indice: number; nivel: "baja" | "media" | "alta" | "muy alta" };
export type EtapaTransporte = {
  modo: "metro" | "bus"; linea: string; linea_nombre: string | null; color: string; direccion: string;
  paradas: number; desde: ParadaEtapa; hasta: ParadaEtapa; espera_min: number; viaje_min: number; minutos: number;
  largo_m: number; afluencia: Afluencia | null;
};
export type Etapa = { modo: "a_pie"; largo_m: number; minutos: number } | EtapaTransporte;

export type RutaRovalia = {
  perfil: string;
  geojson: { type: "FeatureCollection"; features: Linea[] };
  largo_m: number;
  costo: number;
  ruido_medio: number | null;
  tramos_desconocidos: number;
  safepoints: Safepoint[];
  /** Solo `ruta_transporte`: a pie, en Metro o en micro, en orden. */
  etapas?: Etapa[];
  minutos?: number;
  largo_pie_m?: number;
};

const esParada = (p: unknown): p is ParadaEtapa => {
  const x = p as ParadaEtapa | null;
  return Boolean(x) && typeof x!.nombre === "string" && esCoordenada([x!.lon, x!.lat]);
};
const esEtapa = (e: unknown): e is Etapa => {
  const x = e as Etapa | null;
  if (!x) return false;
  if (x.modo === "a_pie") return Number.isFinite(x.largo_m);
  return (x.modo === "metro" || x.modo === "bus") && typeof x.linea === "string" && esParada(x.desde) && esParada(x.hasta);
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
    ...(Array.isArray(r.etapas) ? {
      etapas: r.etapas.filter(esEtapa),
      minutos: Number(r.minutos) || 0,
      largo_pie_m: Number(r.largo_pie_m) || 0,
    } : {}),
  };
}

/** "Línea 1 del Metro" o "la micro 430". */
export function nombreLinea(e: Pick<EtapaTransporte, "modo" | "linea" | "linea_nombre">): string {
  if (e.modo === "metro") return (e.linea_nombre || e.linea.replace(/^L/, "Línea ")) + " del Metro";
  return "la micro " + e.linea;
}

const minutos = (m: number) => (m <= 1 ? "1 minuto" : `${Math.round(m)} minutos`);

/** Una etapa del trayecto en palabras, para la lista de la guía y para la voz. */
export function describirEtapa(e: Etapa): string {
  if (e.modo === "a_pie") return `A pie, unos ${Math.max(10, Math.round(e.largo_m / 10) * 10)} metros (${minutos(e.minutos)}).`;
  const linea = nombreLinea(e);
  const tramo = e.modo === "metro" ? (e.paradas === 1 ? "1 estación" : `${e.paradas} estaciones`) : (e.paradas === 1 ? "1 parada" : `${e.paradas} paradas`);
  const espera = e.espera_min >= 1 ? `, más ${e.espera_min <= 1 ? "" : "unos "}${minutos(e.espera_min)} de espera` : "";
  const afluencia = e.afluencia ? ` Afluencia a esta hora: ${e.afluencia.nivel}.` : "";
  return `${linea.charAt(0).toUpperCase() + linea.slice(1)}, dirección ${e.direccion}: de ${e.desde.nombre} a ${e.hasta.nombre}, `
    + `${tramo} (${minutos(e.viaje_min)}${espera}).${afluencia}`;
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
export type Contacto = { nombre: string; telefono: string; relacion: string };
export const PERFILES_RUTA = ["silla", "neuro", "mayor", "normal"] as const;
export type PerfilRuta = typeof PERFILES_RUTA[number];

export type Ficha = {
  alias: string; condition: string; communication: string; needs: string; avoid: string;
  directAlertLocation: string; guardianName: string;
  guardianConsent: boolean; directAlert: boolean; startWithOrientation: boolean;
  contacts: Contacto[]; routeProfile: PerfilRuta;
};

export type FilaFicha = {
  alias: string; condicion: string | null; comunicacion: string | null; necesidades: string; evitar: string | null;
  ubicacion_aviso: string | null; permiso_tutor: boolean; nombre_tutor: string | null;
  aviso_directo: boolean; abrir_orientacion: boolean;
  contactos: { nombre: string; telefono: string; relacion?: string }[]; perfil_ruta: PerfilRuta;
};

const nulo = (v: string) => (v.trim() ? v.trim() : null);

/** Normaliza un teléfono para guardar y para `tel:`: dígitos, espacios y un + inicial. null si no sirve. */
export function normalizarTelefono(t: string): string | null {
  const limpio = t.replace(/[^\d+ ]/g, " ").replace(/(?!^)\+/g, "").replace(/\s+/g, " ").trim();
  return /^\+?[0-9 ]{3,20}$/.test(limpio) && /\d{3}/.test(limpio.replace(/\D/g, "")) ? limpio : null;
}

/** Los contactos completos (nombre y teléfono válido), hasta 5. Los vacíos se descartan; los inválidos dan error. */
export function validarContactos(lista: Partial<Contacto>[]): { contactos: Contacto[]; error?: string } {
  const contactos: Contacto[] = [];
  for (const c of lista) {
    const nombre = (c.nombre ?? "").trim().slice(0, 50);
    const relacion = (c.relacion ?? "").trim().slice(0, 40);
    const crudo = (c.telefono ?? "").trim();
    if (!nombre && !crudo) continue;
    if (!nombre) return { contactos, error: "Escribe el nombre de cada contacto de emergencia." };
    const telefono = normalizarTelefono(crudo);
    if (!telefono) return { contactos, error: `Revisa el teléfono de ${nombre}: usa solo números, espacios y +.` };
    contactos.push({ nombre, telefono, relacion });
  }
  if (contactos.length > 5) return { contactos: contactos.slice(0, 5), error: "Puedes guardar hasta 5 contactos." };
  return { contactos };
}

export function fichaAFila(f: Ficha): FilaFicha {
  return {
    alias: f.alias.trim(), condicion: nulo(f.condition), comunicacion: nulo(f.communication),
    necesidades: f.needs.trim(), evitar: nulo(f.avoid), ubicacion_aviso: nulo(f.directAlertLocation),
    permiso_tutor: f.guardianConsent, nombre_tutor: f.guardianConsent ? nulo(f.guardianName) : null,
    aviso_directo: f.directAlert, abrir_orientacion: f.startWithOrientation,
    contactos: validarContactos(f.contacts ?? []).contactos
      .map(({ nombre, telefono, relacion }) => relacion ? { nombre, telefono, relacion } : { nombre, telefono }),
    perfil_ruta: PERFILES_RUTA.includes(f.routeProfile) ? f.routeProfile : "normal",
  };
}

export function filaAFicha(r: FilaFicha): Ficha {
  return {
    alias: r.alias, condition: r.condicion ?? "", communication: r.comunicacion ?? "", needs: r.necesidades,
    avoid: r.evitar ?? "", directAlertLocation: r.ubicacion_aviso ?? "", guardianName: r.nombre_tutor ?? "",
    guardianConsent: r.permiso_tutor, directAlert: r.aviso_directo, startWithOrientation: r.abrir_orientacion,
    contacts: (Array.isArray(r.contactos) ? r.contactos : [])
      .map(c => ({ nombre: c.nombre, telefono: c.telefono, relacion: c.relacion ?? "" })),
    routeProfile: PERFILES_RUTA.includes(r.perfil_ruta) ? r.perfil_ruta : "normal",
  };
}

/** Mensaje para mandar por SMS o WhatsApp a un contacto de emergencia. */
export function mensajeDeApoyo(alias: string, necesidades: string, posicion: Coordenada | null): string {
  const partes = [`Soy ${alias.trim() || "yo"} y necesito apoyo.`];
  if (necesidades.trim()) partes.push(necesidades.trim());
  partes.push(posicion
    ? `Estoy aquí: https://www.openstreetmap.org/?mlat=${posicion[1].toFixed(5)}&mlon=${posicion[0].toFixed(5)}#map=18/${posicion[1].toFixed(5)}/${posicion[0].toFixed(5)}`
    : "No pude compartir mi ubicación.");
  partes.push("(Enviado desde Cerca)");
  return partes.join(" ");
}

// ---------- Peligros en el camino ----------

export const TIPOS_PELIGRO: Record<string, string> = {
  obstaculo: "Obstáculo en la vereda", vereda_rota: "Vereda rota o desnivel", sin_rampa: "Esquina sin rampa",
  obra: "Obra o desvío", agua: "Agua o barro", poca_luz: "Poca iluminación", transito: "Cruce peligroso", otro: "Otro peligro",
};

/** "Obra o desvío · Vereda cerrada (hace 2 h)". */
export function describirPeligro(p: { tipo: string; descripcion?: string | null; creado_en?: string }, ahora = Date.now()): string {
  const nombre = TIPOS_PELIGRO[p.tipo] ?? "Peligro";
  const texto = p.descripcion?.trim() ? `${nombre} · ${p.descripcion.trim()}` : nombre;
  const t = p.creado_en ? Date.parse(p.creado_en) : NaN;
  if (!Number.isFinite(t)) return texto;
  const min = Math.max(0, Math.round((ahora - t) / 60000));
  const hace = min < 60 ? `hace ${min} min` : min < 48 * 60 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} días`;
  return `${texto} (${hace})`;
}

/** Distancia en metros entre dos puntos (aproximación equirectangular; basta para unas cuadras). */
export function distanciaMetros(a: Coordenada, b: Coordenada): number {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad);
  const y = (b[1] - a[1]) * rad;
  return Math.hypot(x, y) * 6371000;
}

/** Distancia de un punto a la polilínea del trayecto, en metros. */
export function distanciaARuta(p: Coordenada, lineas: Coordenada[][]): number {
  let mejor = Infinity;
  const cos = Math.cos(p[1] * Math.PI / 180);
  const m = (q: Coordenada): [number, number] => [(q[0] - p[0]) * cos * 111320, (q[1] - p[1]) * 110540];
  for (const linea of lineas) {
    for (let i = 1; i < linea.length; i++) {
      const [ax, ay] = m(linea[i - 1]);
      const [bx, by] = m(linea[i]);
      const dx = bx - ax, dy = by - ay;
      const largo2 = dx * dx + dy * dy;
      const t = largo2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo2)) : 0;
      mejor = Math.min(mejor, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return mejor;
}

// ---------- Direcciones (Nominatim, OpenStreetMap) ----------

/** Providencia y Las Condes, la zona de Rovalia (lon oeste, lat norte, lon este, lat sur). */
export const ZONA_ROVALIA = { oeste: -70.64, norte: -33.35, este: -70.47, sur: -33.48 };

export type Direccion = { nombre: string; detalle: string; posicion: Coordenada };

/** Convierte la respuesta `jsonv2` de Nominatim; descarta lo que está fuera de la zona. */
export function leerNominatim(json: unknown): Direccion[] {
  if (!Array.isArray(json)) return [];
  const vistos = new Set<string>();
  const salida: Direccion[] = [];
  for (const r of json as { lat?: string; lon?: string; name?: string; display_name?: string }[]) {
    const posicion: Coordenada = [Number(r.lon), Number(r.lat)];
    if (!esCoordenada(posicion)) continue;
    const [lon, lat] = posicion;
    if (lon < ZONA_ROVALIA.oeste || lon > ZONA_ROVALIA.este || lat < ZONA_ROVALIA.sur || lat > ZONA_ROVALIA.norte) continue;
    const partes = String(r.display_name ?? "").split(",").map(t => t.trim()).filter(Boolean);
    const nombre = (r.name?.trim() || partes.slice(0, 2).join(" ")).slice(0, 120);
    const detalle = partes.filter(t => t !== r.name && !/^\d{7}$/.test(t) && t !== "Chile").slice(0, 4).join(", ");
    const clave = nombre + "|" + detalle;
    if (!nombre || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push({ nombre, detalle, posicion });
  }
  return salida;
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
