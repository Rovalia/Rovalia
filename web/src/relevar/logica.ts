// Lógica del relevamiento en terreno que no depende del mapa ni de la red (se prueba sola).

export type Punto = [lon: number, lat: number];

export type PropiedadesTramo = {
  id: number;
  accesible_silla: "si" | "no" | "desconocido";
  motivo_no_accesible?: string | null;
  pendiente_pct?: number | null;
  ruido?: number | null;
  ruido_fuente?: string | null;
  aglomeracion?: number | null;
  banca_cerca?: boolean | null;
  guia_podotactil?: boolean | null;
  relevado_en?: string | null;
  largo_m?: number;
  nuevo?: boolean;
};
export type Tramo = { type: "Feature"; geometry: { type: "LineString"; coordinates: Punto[] }; properties: PropiedadesTramo };

export const MOTIVOS = { escalera: "escalera", peldano: "peldaño", superficie: "superficie (pasto, grava)",
  angosto: "angosto", pendiente: "pendiente", otro: "otro" } as const;
export type Motivo = keyof typeof MOTIVOS;

export type Cambios = {
  accesible_silla?: "si" | "no";
  motivo?: Motivo;
  pendiente?: "plana" | "suave" | "fuerte";
  /** Medida con el teléfono apoyado en el suelo (no se envía junto con `pendiente`). */
  pendiente_pct?: number;
  ruido?: "bajo" | "medio" | "alto";
  gente?: "poca" | "media" | "mucha";
  banca?: boolean;
  podotactil?: boolean;
};

export const PUNTOS = {
  rampa: "Rampa", ascensor: "Ascensor", escalera: "Escalera", entrada_accesible: "Entrada accesible",
  bano_accesible: "Baño accesible", podotactil: "Guía podotáctil", acceso: "Acceso al campus", banca: "Banca",
  pilar: "Pilar", otro: "Otro",
} as const;
export type TipoPunto = keyof typeof PUNTOS;

/** `uid`: identificador creado en el teléfono; si el envío se repite, el backend no duplica la marca. */
export type Operacion = { uid?: string } & (
  | { tipo: "tramo"; tramo_id: number; cambios: Cambios }
  | { tipo: "punto"; lat: number; lon: number; punto: TipoPunto; nota: string }
  | { tipo: "trazo"; coords: Punto[] });

export function nuevoUid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------- Distancias (proyección local: el campus mide menos de 1 km) ----------

const M_POR_GRADO = 111_195;

/** Metros entre dos puntos (equirectangular; error < 0,1 % a esta escala). */
export function metros(a: Punto, b: Punto): number {
  const k = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * k, b[1] - a[1]) * M_POR_GRADO;
}

function aSegmento(p: Punto, a: Punto, b: Punto): number {
  const k = Math.cos(p[1] * Math.PI / 180);
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1];
  const bx = (b[0] - p[0]) * k, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
  return Math.hypot(ax + t * dx, ay + t * dy) * M_POR_GRADO;
}

export function distanciaATramo(p: Punto, t: Tramo): number {
  const c = t.geometry.coordinates;
  let min = Infinity;
  for (let i = 1; i < c.length; i++) min = Math.min(min, aSegmento(p, c[i - 1], c[i]));
  return c.length === 1 ? metros(p, c[0]) : min;
}

export function tramoMasCercano(p: Punto, tramos: Tramo[], radio: number): Tramo | null {
  let mejor: Tramo | null = null;
  let d = radio;
  for (const t of tramos) {
    const x = distanciaATramo(p, t);
    if (x <= d) { d = x; mejor = t; }
  }
  return mejor;
}

// ---------- Cambios ----------

/** Lo mismo que privado.relevamiento_cambios_validos en el backend. */
export function validarCambios(c: Cambios): boolean {
  if (Object.keys(c).length === 0) return false;
  if (c.motivo && c.accesible_silla !== "no") return false;
  if (c.pendiente && c.pendiente_pct !== undefined) return false;
  if (c.pendiente_pct !== undefined && !(c.pendiente_pct >= 0 && c.pendiente_pct <= 60)) return false;
  return true;
}

const PALABRAS = {
  pendiente: { plana: "Plano", suave: "Pendiente suave", fuerte: "Pendiente fuerte" },
  ruido: { bajo: "Tranquilo", medio: "Ruido medio", alto: "Ruidoso" },
  gente: { poca: "Poca gente", media: "Gente media", mucha: "Mucha gente" },
} as const;

export function resumenCambios(c: Cambios): string {
  const partes: string[] = [];
  if (c.accesible_silla === "si") partes.push("Accesible en silla");
  if (c.accesible_silla === "no") partes.push(c.motivo ? `No accesible (${MOTIVOS[c.motivo]})` : "No accesible");
  if (c.pendiente) partes.push(PALABRAS.pendiente[c.pendiente]);
  if (c.pendiente_pct !== undefined) partes.push(`Pendiente ${formatoPct(c.pendiente_pct)} (medida)`);
  if (c.ruido) partes.push(PALABRAS.ruido[c.ruido]);
  if (c.gente) partes.push(PALABRAS.gente[c.gente]);
  if (c.banca !== undefined) partes.push(c.banca ? "Banca cerca" : "Sin banca");
  if (c.podotactil !== undefined) partes.push(c.podotactil ? "Con guía podotáctil" : "Sin guía podotáctil");
  return partes.join(" · ");
}

// ---------- Trazo ----------

/** Precisión mínima (m) para que un punto del GPS entre al trazo, y avance mínimo (m) entre puntos. */
export const PRECISION_TRAZO = 20;
export const PASO_TRAZO = 3;

export function agregarAlTrazo(trazo: Punto[], p: Punto, precision: number): Punto[] {
  if (precision > PRECISION_TRAZO) return trazo;
  const ultimo = trazo[trazo.length - 1];
  if (ultimo && metros(ultimo, p) < PASO_TRAZO) return trazo;
  return [...trazo, p];
}

// ---------- Cola sin conexión ----------

type Almacen = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const CLAVE_COLA = "relevar.cola";

/** Errores tras los que conviene reintentar (la marca sigue en la cola). */
export function esErrorDeRed(e: unknown): boolean {
  const codigo = (e as { codigo?: string } | null)?.codigo;
  return codigo === "sin_conexion" || codigo === "otro" || codigo === undefined;
}

export class Cola {
  constructor(private readonly almacen: Almacen) {}

  pendientes(): Operacion[] {
    try {
      const v = JSON.parse(this.almacen.getItem(CLAVE_COLA) ?? "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  private guardar(ops: Operacion[]) {
    this.almacen.setItem(CLAVE_COLA, JSON.stringify(ops));
  }

  agregar(op: Operacion) {
    this.guardar([...this.pendientes(), { ...op, uid: op.uid ?? nuevoUid() }]);
  }

  /** Quita una operación leyendo lo guardado ahora (no una copia vieja: se pueden haber agregado otras). */
  private quitar(op: Operacion) {
    const ops = this.pendientes();
    const i = ops.findIndex(o => (op.uid ? o.uid === op.uid : JSON.stringify(o) === JSON.stringify(op)));
    if (i >= 0) this.guardar([...ops.slice(0, i), ...ops.slice(i + 1)]);
  }

  /** Envía en orden. Para en el primer error de red; lo que el backend rechaza se descarta. */
  async enviar(enviarUna: (op: Operacion) => Promise<unknown>): Promise<{ enviadas: number; descartadas: string[] }> {
    let enviadas = 0;
    const descartadas: string[] = [];
    for (let op = this.pendientes()[0]; op; op = this.pendientes()[0]) {
      try {
        await enviarUna(op);
        enviadas++;
      } catch (e) {
        if (esErrorDeRed(e)) break;
        descartadas.push((e as { codigo: string }).codigo);
      }
      this.quitar(op);
    }
    return { enviadas, descartadas };
  }
}

// ---------- Inclinación del terreno (acelerómetro) ----------
// El teléfono se apoya en el suelo, con la pantalla hacia arriba. La gravedad medida da el ángulo del
// suelo respecto de la horizontal (en cualquier dirección: incluye la pendiente transversal).

export const formatoPct = (pct: number) => `${pct.toLocaleString("es-CL", { maximumFractionDigits: 1 })} %`;

/** Ángulo (grados) entre la normal de la pantalla y la vertical, desde la gravedad (m/s², cualquier escala). */
export function inclinacionGrados(gx: number, gy: number, gz: number): number {
  return Math.atan2(Math.hypot(gx, gy), Math.abs(gz)) * 180 / Math.PI;
}

export const gradosAPct = (grados: number) => Math.tan(grados * Math.PI / 180) * 100;

export function clasificarPendiente(pct: number): { texto: string; pendiente: "plana" | "suave" | "fuerte"; sugerirNoAccesible: boolean } {
  if (pct <= 2) return { texto: "Plano", pendiente: "plana", sugerirNoAccesible: false };
  if (pct <= 8) return { texto: "Suave: se sube en silla", pendiente: "suave", sugerirNoAccesible: false };
  if (pct <= 12) return { texto: "Fuerte: en silla, solo tramos cortos", pendiente: "fuerte", sugerirNoAccesible: false };
  return { texto: "Muy fuerte: difícil en silla", pendiente: "fuerte", sugerirNoAccesible: true };
}

/** Promedia lecturas y dice si el teléfono está quieto (variación < `tolerancia` grados en la ventana). */
export class Inclinometro {
  private lecturas: { t: number; g: number }[] = [];
  constructor(private readonly ventanaMs = 1500, private readonly tolerancia = 0.6) {}

  agregar(t: number, gx: number, gy: number, gz: number) {
    this.lecturas = [...this.lecturas.filter(l => l.t > t - this.ventanaMs), { t, g: inclinacionGrados(gx, gy, gz) }];
  }

  estado(): { grados: number; pct: number; estable: boolean } | null {
    if (!this.lecturas.length) return null;
    const gs = this.lecturas.map(l => l.g);
    const grados = gs.reduce((a, b) => a + b, 0) / gs.length;
    const cubre = this.lecturas[this.lecturas.length - 1].t - this.lecturas[0].t >= this.ventanaMs * 0.8;
    const estable = cubre && Math.max(...gs) - Math.min(...gs) < this.tolerancia;
    return { grados, pct: Math.round(gradosAPct(grados) * 10) / 10, estable };
  }

  reiniciar() {
    this.lecturas = [];
  }
}

// ---------- Objetivos por relevar (mapa interno de la UDD + OpenStreetMap) ----------

export type Objetivo = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: Punto };
  properties: { nombre: string; tipo: string; revisar: string[]; fuente: string; adentro?: string[] };
};
export type MarcaPunto = { p: Punto; punto: TipoPunto };

/** Radio en que una marca cuenta para un objetivo: las posiciones del mapa interno tienen ~11 m de error. */
export const RADIO_OBJETIVO = 30;

/** Las marcas de punto que quedan cerca de un objetivo, contadas por tipo. */
export function marcasCerca(o: Objetivo, marcas: MarcaPunto[], radio = RADIO_OBJETIVO): Partial<Record<TipoPunto, number>> {
  const r: Partial<Record<TipoPunto, number>> = {};
  for (const m of marcas) if (metros(o.geometry.coordinates, m.p) <= radio) r[m.punto] = (r[m.punto] ?? 0) + 1;
  return r;
}

/** Cada objetivo con `hecho` (alguna marca cerca), para pintarlo distinto en el mapa. */
export function estadoObjetivos(os: Objetivo[], marcas: MarcaPunto[]) {
  return os.map(o => ({ ...o, properties: { ...o.properties, hecho: Object.keys(marcasCerca(o, marcas)).length > 0 } }));
}
