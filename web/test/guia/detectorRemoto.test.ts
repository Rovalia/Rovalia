import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DetectorRemoto, servidorPermitido, urlServidor } from "../../src/guia/detectorRemoto";
import type { Cuadro } from "../../src/guia/tipos";

class SocketFalso {
  static OPEN = 1;
  readyState = 1;
  binaryType = "blob";
  enviados: ArrayBuffer[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  send(datos: ArrayBuffer) {
    this.enviados.push(datos);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  /** id que trae el último mensaje enviado. */
  ultimoId(): number {
    return new DataView(this.enviados[this.enviados.length - 1]).getUint32(0, false);
  }
  responder(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

const cuadro = (): Cuadro => ({ jpeg: new Blob([new Uint8Array([0xff, 0xd8, 1, 2])]), imagen: {} as ImageData });
const det = { clase: "ascensor", conf: 0.9, caja: [0.1, 0.1, 0.2, 0.2] };

let socket: SocketFalso;
let remoto: DetectorRemoto;

beforeEach(() => {
  socket = new SocketFalso();
  remoto = new DetectorRemoto("wss://x/ws", { crearSocket: () => socket as unknown as WebSocket });
});
afterEach(() => vi.useRealTimers());

/** Espera a que el detector haya enviado su mensaje (la lectura del Blob es asíncrona). */
async function enviado(n = 1) {
  await vi.waitFor(() => expect(socket.enviados.length).toBe(n));
}

test("envía id + jpeg y resuelve con las detecciones de ese id", async () => {
  const p = remoto.detectar(cuadro());
  await enviado();
  const bytes = new Uint8Array(socket.enviados[0]);
  expect(bytes.length).toBe(4 + 4);
  expect(Array.from(bytes.slice(4))).toEqual([0xff, 0xd8, 1, 2]);
  socket.responder({ id: socket.ultimoId(), ms: 40, detecciones: [det] });
  await expect(p).resolves.toEqual([det]);
});

test("ignora una respuesta con un id viejo", async () => {
  const p1 = remoto.detectar(cuadro());
  await enviado(1);
  const idViejo = socket.ultimoId();
  socket.responder({ id: idViejo, ms: 1, detecciones: [] });
  await p1;
  const p2 = remoto.detectar(cuadro());
  await enviado(2);
  socket.responder({ id: idViejo, ms: 1, detecciones: [{ ...det, clase: "persona" }] });
  socket.responder({ id: socket.ultimoId(), ms: 1, detecciones: [det] });
  await expect(p2).resolves.toEqual([det]);
});

test("imagen_invalida resuelve []", async () => {
  const p = remoto.detectar(cuadro());
  await enviado();
  socket.responder({ id: socket.ultimoId(), error: "imagen_invalida" });
  await expect(p).resolves.toEqual([]);
});

test("sin respuesta rechaza timeout a los 1500 ms", async () => {
  vi.useFakeTimers();
  const p = remoto.detectar(cuadro());
  const verificado = expect(p).rejects.toThrow("timeout");
  await vi.advanceTimersByTimeAsync(1499);
  await vi.advanceTimersByTimeAsync(2);
  await verificado;
});

test("el socket se cierra con una petición pendiente: rechaza desconectado", async () => {
  const p = remoto.detectar(cuadro());
  await enviado();
  socket.close();
  await expect(p).rejects.toThrow("desconectado");
});

test("socket cerrado: rechaza desconectado", async () => {
  socket.readyState = 3;
  await expect(remoto.detectar(cuadro())).rejects.toThrow("desconectado");
});

test("socket todavía conectando: espera a que abra y envía", async () => {
  socket.readyState = 0;
  const p = remoto.detectar(cuadro());
  await new Promise((r) => setTimeout(r, 10));
  expect(socket.enviados.length).toBe(0);
  socket.readyState = 1;
  socket.onopen?.({});
  await enviado();
  socket.responder({ id: socket.ultimoId(), ms: 1, detecciones: [det] });
  await expect(p).resolves.toEqual([det]);
});

test("tras desconectarse, la siguiente llamada abre un socket nuevo", async () => {
  const sockets: SocketFalso[] = [];
  const r = new DetectorRemoto("wss://x/ws", {
    crearSocket: () => {
      const s = new SocketFalso();
      sockets.push(s);
      return s as unknown as WebSocket;
    },
  });
  const p = r.detectar(cuadro());
  await vi.waitFor(() => expect(sockets[0].enviados.length).toBe(1));
  sockets[0].close();
  await expect(p).rejects.toThrow("desconectado");
  const p2 = r.detectar(cuadro());
  await vi.waitFor(() => expect(sockets.length).toBe(2));
  await vi.waitFor(() => expect(sockets[1].enviados.length).toBe(1));
  sockets[1].responder({ id: sockets[1].ultimoId(), ms: 1, detecciones: [] });
  await expect(p2).resolves.toEqual([]);
});

test("el cierre tardío de un socket viejo no rechaza la petición en el socket nuevo", async () => {
  const sockets: SocketFalso[] = [];
  const r = new DetectorRemoto("wss://x/ws", {
    crearSocket: () => {
      const s = new SocketFalso();
      sockets.push(s);
      return s as unknown as WebSocket;
    },
  });
  const p1 = r.detectar(cuadro());
  await vi.waitFor(() => expect(sockets[0].enviados.length).toBe(1));
  sockets[0].responder({ id: sockets[0].ultimoId(), ms: 1, detecciones: [] });
  await p1;
  // El socket viejo queda cerrado, pero su evento close llega más tarde.
  sockets[0].readyState = 3;
  await expect(r.detectar(cuadro())).rejects.toThrow("desconectado");
  const p2 = r.detectar(cuadro());
  await vi.waitFor(() => expect(sockets[1]?.enviados.length).toBe(1));
  sockets[0].onclose?.({});
  sockets[1].responder({ id: sockets[1].ultimoId(), ms: 1, detecciones: [det] });
  await expect(p2).resolves.toEqual([det]);
});

function almacenFalso(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  };
}

test("urlServidor lee ?servidor=, lo guarda y luego usa el guardado", () => {
  const almacen = almacenFalso();
  const conParam = { search: "?servidor=wss://x.trycloudflare.com/ws" } as Location;
  expect(urlServidor(conParam, almacen)).toBe("wss://x.trycloudflare.com/ws");
  expect(urlServidor({ search: "" } as Location, almacen)).toBe("wss://x.trycloudflare.com/ws");
});

test("urlServidor rechaza servidores que no son de confianza y no los guarda", () => {
  const almacen = almacenFalso();
  const malas = [
    "wss://atacante.example.com/ws",
    "wss://trycloudflare.com.atacante.com/ws",
    "wss://xtrycloudflare.com/ws",
    "ws://x.trycloudflare.com/ws",
    "https://x.trycloudflare.com/ws",
    "javascript:alert(1)",
    "no es una url",
  ];
  for (const mala of malas) {
    expect(urlServidor({ search: `?servidor=${encodeURIComponent(mala)}` } as Location, almacen)).toBeNull();
  }
  expect(almacen.length).toBe(0);
});

test("urlServidor con una mala en la URL usa la guardada (buena)", () => {
  const almacen = almacenFalso();
  urlServidor({ search: "?servidor=wss://bueno.trycloudflare.com/ws" } as Location, almacen);
  expect(urlServidor({ search: "?servidor=wss://atacante.example.com/ws" } as Location, almacen)).toBe(
    "wss://bueno.trycloudflare.com/ws",
  );
});

test("urlServidor acepta localhost (desarrollo)", () => {
  expect(urlServidor({ search: "?servidor=ws://localhost:8000/ws" } as Location, almacenFalso())).toBe(
    "ws://localhost:8000/ws",
  );
  expect(urlServidor({ search: "?servidor=wss://127.0.0.1:8000/ws" } as Location, almacenFalso())).toBe(
    "wss://127.0.0.1:8000/ws",
  );
});

test("urlServidor ignora un valor guardado que no es de confianza", () => {
  const almacen = almacenFalso();
  almacen.setItem("rovalia.servidor", "wss://atacante.example.com/ws");
  expect(urlServidor({ search: "" } as Location, almacen)).toBeNull();
});

test("servidorPermitido", () => {
  expect(servidorPermitido("wss://a-b-c.trycloudflare.com/ws")).toBe(true);
  expect(servidorPermitido("wss://atacante.example.com/ws")).toBe(false);
});

test("urlServidor sin parámetro ni guardado devuelve null", () => {
  expect(urlServidor({ search: "" } as Location, almacenFalso())).toBeNull();
});
