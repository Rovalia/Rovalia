// Detector que manda cada cuadro al notebook por WebSocket.
// Protocolo: 4 bytes de id (uint32 big-endian) + JPEG → {"id", "ms", "detecciones"} o {"id", "error"}.
import type { Cuadro, Deteccion, Detector } from "./tipos";

const ABIERTO = 1;
const CONECTANDO = 0;

type Opciones = { timeoutMs?: number; crearSocket?: (url: string) => WebSocket };

type Pendiente = {
  id: number;
  socket: WebSocket;
  resolver: (d: Deteccion[]) => void;
  rechazar: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class DetectorRemoto implements Detector {
  private readonly timeoutMs: number;
  private readonly crearSocket: (url: string) => WebSocket;
  private socket: WebSocket | null = null;
  private siguienteId = 1;
  private pendiente: Pendiente | null = null;
  /** Último tiempo de inferencia informado por el servidor (ms). */
  ultimaLatenciaMs: number | null = null;

  constructor(
    private readonly url: string,
    opciones: Opciones = {},
  ) {
    this.timeoutMs = opciones.timeoutMs ?? 1500;
    this.crearSocket = opciones.crearSocket ?? ((u) => new WebSocket(u));
  }

  detectar(cuadro: Cuadro): Promise<Deteccion[]> {
    const socket = this.conectar();
    if (socket.readyState !== ABIERTO && socket.readyState !== CONECTANDO) {
      this.socket = null; // la próxima llamada abre uno nuevo
      return Promise.reject(new Error("desconectado"));
    }
    // Una sola imagen en vuelo: si quedaba una, se abandona.
    this.terminar(new Error("reemplazada"));

    const id = this.siguienteId;
    this.siguienteId = (this.siguienteId % 0xffffffff) + 1;

    return new Promise<Deteccion[]>((resolver, rechazar) => {
      const timer = setTimeout(() => this.terminar(new Error("timeout"), id), this.timeoutMs);
      this.pendiente = { id, socket, resolver, rechazar, timer };
      void this.enviar(socket, id, cuadro.jpeg);
    });
  }

  cerrar(): void {
    this.terminar(new Error("desconectado"));
    const s = this.socket;
    this.socket = null;
    s?.close();
  }

  private conectar(): WebSocket {
    if (this.socket) return this.socket;
    const s = this.crearSocket(this.url);
    s.binaryType = "arraybuffer";
    s.onmessage = (e: MessageEvent) => this.recibir(e.data);
    s.onclose = () => {
      if (this.socket === s) this.socket = null;
      // Solo afecta a la petición enviada por este socket, no a una de un socket nuevo.
      if (this.pendiente?.socket === s) this.terminar(new Error("desconectado"));
    };
    s.onerror = () => {
      /* el cierre llega por onclose */
    };
    this.socket = s;
    return s;
  }

  private async enviar(socket: WebSocket, id: number, jpeg: Blob) {
    const cuerpo = new Uint8Array(await jpeg.arrayBuffer());
    if (socket.readyState === CONECTANDO) {
      await new Promise<void>((listo) => {
        const previo = socket.onopen;
        socket.onopen = (e) => {
          socket.onopen = previo;
          listo();
          void e;
        };
      });
    }
    if (this.pendiente?.id !== id) return; // venció o fue reemplazada mientras tanto
    if (socket.readyState !== ABIERTO) {
      this.terminar(new Error("desconectado"), id);
      return;
    }
    const mensaje = new Uint8Array(4 + cuerpo.length);
    new DataView(mensaje.buffer).setUint32(0, id, false);
    mensaje.set(cuerpo, 4);
    socket.send(mensaje.buffer);
  }

  private recibir(datos: unknown) {
    if (typeof datos !== "string") return;
    let r: { id?: number; ms?: number; detecciones?: Deteccion[]; error?: string };
    try {
      r = JSON.parse(datos);
    } catch {
      return;
    }
    const p = this.pendiente;
    if (!p || r.id !== p.id) return; // respuesta vieja: se descarta
    this.pendiente = null;
    clearTimeout(p.timer);
    if (typeof r.ms === "number") this.ultimaLatenciaMs = r.ms;
    p.resolver(r.error ? [] : (r.detecciones ?? []));
  }

  /** Rechaza la petición pendiente (solo la de `id`, si se indica). */
  private terminar(error: Error, id?: number) {
    const p = this.pendiente;
    if (!p || (id !== undefined && p.id !== id)) return;
    this.pendiente = null;
    clearTimeout(p.timer);
    p.rechazar(error);
  }
}

const CLAVE = "rovalia.servidor";

/** Servidores propios fuera de trycloudflare.com (p. ej. un túnel con nombre). Vacío por ahora. */
const SERVIDORES_PERMITIDOS: readonly string[] = [];

/**
 * Privacidad: la página manda imágenes de la cámara al servidor, así que un enlace preparado
 * no puede llevarlas a cualquier parte. Solo wss:// a *.trycloudflare.com o a la lista,
 * o localhost (desarrollo, ws o wss).
 */
export function servidorPermitido(valor: string): boolean {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") return url.protocol === "wss:" || url.protocol === "ws:";
  if (url.protocol !== "wss:") return false;
  return host.endsWith(".trycloudflare.com") || SERVIDORES_PERMITIDOS.includes(host);
}

/**
 * URL del servidor de desarrollo: `?servidor=wss://...` si es de confianza, solo en esta visita.
 * La guía corre en el celular; el servidor del notebook es solo para probar. No se guarda, y se borra
 * lo que hayan guardado versiones anteriores, para que el celular no siga buscando un túnel viejo.
 */
export function urlServidor(location: Pick<Location, "search">, storage: Storage): string | null {
  try {
    storage.removeItem(CLAVE);
  } catch {
    /* almacenamiento no disponible */
  }
  const desdeUrl = new URLSearchParams(location.search).get("servidor");
  return desdeUrl && servidorPermitido(desdeUrl) ? desdeUrl : null;
}
