// Service worker de la guía: guarda en el celular la página, el código, el modelo y onnxruntime,
// para que la guía abra y funcione sin internet.
// No se usa tal cual: el build (offline/plugin.ts) le antepone VERSION y ARCHIVOS y lo escribe en dist/sw.js.
/* global VERSION, ARCHIVOS */

const PREFIJO = "rovalia-guia-";
const CACHE = PREFIJO + VERSION;
/** Si la red no responde en este tiempo al abrir la página, se usa la copia guardada. */
const ESPERA_RED_MS = 4000;

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        ARCHIVOS.map(async (archivo) => {
          const url = new URL(archivo, self.location.href).href;
          // no-cache: revalida con el servidor (si el navegador ya lo tiene, no lo baja de nuevo).
          const respuesta = await fetch(url, { cache: "no-cache" });
          if (!respuesta.ok) throw new Error(`${archivo}: ${respuesta.status}`);
          await cache.put(url, await sinRedireccion(respuesta));
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      for (const nombre of await caches.keys()) {
        if (nombre.startsWith(PREFIJO) && nombre !== CACHE) await caches.delete(nombre);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  if (pedido.method !== "GET" || new URL(pedido.url).origin !== self.location.origin) return;
  evento.respondWith(pedido.mode === "navigate" ? pagina(pedido) : archivo(pedido));
});

// ignoreVary: el servidor puede responder "Vary: Origin" y los scripts de módulo mandan Origin;
// sin esto, la copia guardada no coincide y sin internet la página queda en blanco.
const BUSQUEDA = { ignoreVary: true };

/** Código, modelo y wasm: la copia guardada (es de esta misma versión); si no está, la red. */
async function archivo(pedido) {
  const guardado = await caches.match(pedido, { ...BUSQUEDA, cacheName: CACHE });
  return guardado ?? fetch(pedido);
}

/**
 * La página: primero la red, para ver la versión nueva. Sin red, si tarda más de ESPERA_RED_MS
 * o si responde con error (p. ej. el túnel caído), la copia guardada.
 */
async function pagina(pedido) {
  const copia = await copiaDePagina(new URL(pedido.url));
  if (!copia) return fetch(pedido);
  try {
    const respuesta = await Promise.race([
      fetch(pedido),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error("la red tarda")), ESPERA_RED_MS)),
    ]);
    return respuesta.ok ? respuesta : copia;
  } catch {
    return copia;
  }
}

/** Busca la página sin el ?servidor= y con o sin ".html" (Cloudflare Pages sirve /guia.html como /guia). */
async function copiaDePagina(url) {
  const cache = await caches.open(CACHE);
  const ruta = url.origin + url.pathname;
  const candidatas = [ruta, ruta.endsWith("/") ? `${ruta}index.html` : `${ruta}.html`, ruta.replace(/\.html$/, "")];
  for (const candidata of candidatas) {
    const r = await cache.match(candidata, BUSQUEDA);
    if (r) return r;
  }
  return null;
}

/** Una respuesta que vino de una redirección no puede responder una navegación: se copia sin esa marca. */
async function sinRedireccion(respuesta) {
  if (!respuesta.redirected) return respuesta;
  return new Response(await respuesta.blob(), {
    status: respuesta.status,
    statusText: respuesta.statusText,
    headers: respuesta.headers,
  });
}
