// El trayecto dentro de la guía por cámara. Cerca deja el trayecto en sessionStorage ("cerca.viaje") y abre
// guia.html; la guía, con el mismo toque, enciende la cámara (obstáculos) y este acompañante (GPS y brújula),
// que dice por dónde sigue el camino, los giros, los peligros avisados y la llegada. Una sola voz para todo:
// el obstáculo del camino va primero; la indicación espera a que la voz quede libre, salvo que sea urgente.
import { crearNavegador, type EtapaViaje, type Indicacion, type PeligroEnRuta, type Punto } from "./navegacion";

export const CLAVE_VIAJE = "cerca.viaje";

export type DatosViaje = {
  destino: string;
  puntoDestino: Punto;
  origen?: Punto;
  tramos: Punto[][];
  peligros: PeligroEnRuta[];
  largo_m?: number;
  /** Etapas en Metro o micro, si el trayecto las tiene. */
  etapas?: EtapaViaje[];
};

export const TIPOS_PELIGRO_GUIA: readonly [string, string][] = [
  ["obstaculo", "Obstáculo en la vereda"], ["vereda_rota", "Vereda rota"], ["sin_rampa", "Esquina sin rampa"],
  ["obra", "Obra o desvío"], ["agua", "Agua o barro"], ["poca_luz", "Poca luz"], ["transito", "Cruce peligroso"],
  ["otro", "Otro peligro"],
];

/** Mensajes entre la guía (marco) y Cerca (ventana que la abrió). */
export type MensajeViaje =
  | { tipo: "cerca-peligros"; peligros: PeligroEnRuta[] }
  | { tipo: "cerca-peligro-enviado"; ok: boolean; mensaje: string }
  | { tipo: "cerca-guia-llegada" }
  | { tipo: "cerca-guia-terminar" }
  | { tipo: "cerca-guia-mapa" }
  | { tipo: "cerca-guia-peligro"; peligro: string };

const esPunto = (p: unknown): p is Punto =>
  Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n)) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

/** Lee y valida el trayecto que dejó Cerca. null si no hay o no sirve. */
export function leerViaje(guardado: string | null): DatosViaje | null {
  if (!guardado) return null;
  try {
    const v = JSON.parse(guardado) as Partial<DatosViaje>;
    if (typeof v.destino !== "string" || !esPunto(v.puntoDestino) || !Array.isArray(v.tramos)) return null;
    const tramos = v.tramos.filter((t): t is Punto[] => Array.isArray(t) && t.length >= 2 && t.every(esPunto));
    const peligros = (Array.isArray(v.peligros) ? v.peligros : []).filter(
      (p): p is PeligroEnRuta => Boolean(p) && esPunto(p.punto) && typeof p.texto === "string");
    const etapas = (Array.isArray(v.etapas) ? v.etapas : []).filter(
      (e): e is EtapaViaje => Boolean(e) && (e.modo === "metro" || e.modo === "bus") && typeof e.linea === "string"
        && typeof e.direccion === "string" && esPunto(e.desde?.punto) && esPunto(e.hasta?.punto)
        && typeof e.desde.nombre === "string" && typeof e.hasta.nombre === "string");
    return {
      destino: v.destino, puntoDestino: v.puntoDestino, origen: esPunto(v.origen) ? v.origen : undefined, tramos, peligros,
      largo_m: Number(v.largo_m) || undefined, ...(etapas.length ? { etapas } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Hacia dónde mira la cámara trasera, en grados desde el norte, a partir de la orientación del celular.
 * Sirve con el celular de pie, al pecho (la brújula "de la parte de arriba" no sirve en esa postura).
 */
export function rumboDeCamara(alpha: number, beta: number, gamma: number): number | null {
  const r = Math.PI / 180;
  const [cA, sA, cB, sB, cG, sG] = [Math.cos(alpha * r), Math.sin(alpha * r), Math.cos(beta * r), Math.sin(beta * r), Math.cos(gamma * r), Math.sin(gamma * r)];
  // Eje −z del celular (sale por la cámara trasera) en coordenadas este-norte.
  const este = -(cA * sG + cG * sA * sB);
  const norte = -(sA * sG - cA * cG * sB);
  if (Math.hypot(este, norte) < 0.3) return null; // celular casi horizontal: la cámara mira al suelo o al cielo
  return (Math.atan2(este, norte) / r + 360) % 360;
}

/** Suaviza el rumbo (promedio circular) para que la brújula no salte. */
export function suavizar(previo: number | null, nuevo: number, peso = 0.25): number {
  if (previo == null) return nuevo;
  const d = ((nuevo - previo + 540) % 360) - 180;
  return (previo + d * peso + 360) % 360;
}

export type Pendiente = { frase: string; urgente: boolean; desde: number };
/** Una indicación no urgente que no se pudo decir en este tiempo ya no sirve (describiría algo pasado). Alcanza para el aviso inicial (~10 s). */
export const PENDIENTE_MS = 20_000;

/**
 * Turno de palabra entre la cámara y el trayecto. Si este cuadro la cámara dijo algo, la indicación espera;
 * una indicación urgente (giro ahora, peligro, salida del trayecto, llegada) habla aunque la voz esté ocupada;
 * una no urgente, solo con la voz libre.
 */
export function turnoDePalabra(pendiente: Pendiente | null, camaraHablo: boolean, vozOcupada: boolean, ahora: number):
  { decir: Pendiente | null; pendiente: Pendiente | null } {
  if (!pendiente) return { decir: null, pendiente: null };
  if (!pendiente.urgente && ahora - pendiente.desde > PENDIENTE_MS) return { decir: null, pendiente: null };
  if (camaraHablo) return { decir: null, pendiente };
  if (pendiente.urgente || !vozOcupada) return { decir: pendiente, pendiente: null };
  return { decir: null, pendiente };
}

/** Lo que la guía por cámara necesita del trayecto. */
export interface Acompanante {
  readonly destino: string;
  readonly largo: number;
  /** Pinta la indicación del camino en la pantalla de la guía. */
  montar(indicacion: HTMLElement, detalle: HTMLElement): void;
  /** Llamar dentro del gesto del usuario (la brújula de iOS pide permiso ahí). */
  empezar(): void;
  pausar(): void;
  /** En cada cuadro: la indicación a decir ahora, si le toca. */
  tomarFrase(camaraHablo: boolean, vozOcupada: boolean, ahora: number): Pendiente | null;
  /** La indicación vigente, para "Repetir indicación". */
  vigente(): string;
  /** Cambia los peligros avisados (Cerca los manda cuando alguien avisa uno nuevo). */
  peligros(lista: PeligroEnRuta[]): void;
}

type DepsAcompanante = {
  geolocalizacion?: Geolocation;
  ahora?: () => number;
  alLlegar?: () => void;
};

export function crearAcompanante(datos: DatosViaje, deps: DepsAcompanante = {}): Acompanante {
  const geo = deps.geolocalizacion ?? (typeof navigator !== "undefined" ? navigator.geolocation : undefined);
  const ahora = deps.ahora ?? (() => performance.now());
  const nav = crearNavegador(datos.tramos, {
    destino: datos.destino, puntoDestino: datos.puntoDestino, origen: datos.origen, peligros: datos.peligros,
    etapas: datos.etapas,
  });
  let indicacion: HTMLElement | null = null;
  let detalle: HTMLElement | null = null;
  let activo = false;
  let watch: number | undefined;
  let intervalo: ReturnType<typeof setInterval> | undefined;
  let posicion: Punto | null = null;
  let rumboBrujula: number | null = null;
  let rumboGps: number | null = null;
  let ultimaBrujula = -Infinity;
  let ultima: Indicacion | null = null;
  let pendiente: Pendiente | null = null;
  let llego = false;
  let texto = `Trayecto hacia ${datos.destino}: unos ${Math.round(datos.largo_m ?? nav.total)} metros. Pulsa «Empezar recorrido».`;

  const pintar = () => {
    if (!indicacion) return;
    indicacion.textContent = texto;
    indicacion.classList.toggle("fuera", Boolean(ultima?.fuera));
    indicacion.classList.toggle("llegada", Boolean(ultima?.llegada));
  };
  const avisar = (t: string, urgente = true) => {
    texto = t;
    pintar();
    pendiente = { frase: t, urgente, desde: ahora() };
  };
  const rumbo = () => (ahora() - ultimaBrujula < 3000 ? rumboBrujula : rumboGps);

  function evaluar() {
    if (!activo || !posicion) return;
    const r = nav.actualizar(posicion, rumbo(), ahora());
    ultima = r;
    texto = r.texto;
    pintar();
    if (r.frase) pendiente = { frase: r.frase, urgente: r.urgente, desde: ahora() };
    if (r.llegada && !llego) {
      llego = true;
      deps.alLlegar?.();
    }
  }

  function alPosicion(p: GeolocationPosition) {
    const { latitude, longitude, accuracy, heading, speed } = p.coords;
    if (detalle) detalle.textContent = `Ubicación con ±${Math.round(accuracy)} m de precisión.`;
    if (accuracy > 50) {
      if (detalle) detalle.textContent = `Ubicación imprecisa (±${Math.round(accuracy)} m). Buscando una más precisa.`;
      return;
    }
    posicion = [longitude, latitude];
    if (heading != null && Number.isFinite(heading) && (speed ?? 0) > 0.7) rumboGps = heading;
    evaluar();
  }

  function alOrientacion(e: DeviceOrientationEvent & { webkitCompassHeading?: number }) {
    let r: number | null = null;
    if (typeof e.webkitCompassHeading === "number") r = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null && e.beta != null && e.gamma != null) r = rumboDeCamara(e.alpha, e.beta, e.gamma);
    if (r == null) return;
    rumboBrujula = suavizar(rumboBrujula, r);
    ultimaBrujula = ahora();
  }

  return {
    destino: datos.destino,
    largo: datos.largo_m ?? nav.total,
    montar(i, d) {
      indicacion = i;
      detalle = d;
      pintar();
    },
    empezar() {
      if (activo) return;
      activo = true;
      // iOS pide permiso para la brújula dentro del gesto, antes de cualquier await.
      const permiso = (globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
      if (permiso) void permiso().catch(() => "denied");
      window.addEventListener("deviceorientationabsolute", alOrientacion as EventListener);
      window.addEventListener("deviceorientation", alOrientacion as EventListener);
      if (!geo) {
        avisar("Este navegador no comparte la ubicación: no puedo darte indicaciones del camino.");
        return;
      }
      if (!posicion) {
        texto = "Buscando tu ubicación para el trayecto.";
        pintar();
      }
      watch = geo.watchPosition(alPosicion, () => {
        if (!posicion) avisar("No pude obtener tu ubicación. Revisa que el GPS y el permiso de ubicación estén activos.");
      }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
      intervalo = setInterval(evaluar, 4000);
    },
    pausar() {
      activo = false;
      if (watch != null) geo?.clearWatch(watch);
      watch = undefined;
      clearInterval(intervalo);
      window.removeEventListener("deviceorientationabsolute", alOrientacion as EventListener);
      window.removeEventListener("deviceorientation", alOrientacion as EventListener);
      pendiente = null;
    },
    tomarFrase(camaraHablo, vozOcupada, t) {
      const r = turnoDePalabra(pendiente, camaraHablo, vozOcupada, t);
      pendiente = r.pendiente;
      return r.decir;
    },
    vigente: () => texto,
    peligros(lista) {
      nav.peligros(lista.filter((p) => esPunto(p.punto) && typeof p.texto === "string"));
    },
  };
}
