import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { sinConexion } from "./offline/plugin.ts";

// Proyecto de varias páginas: cada una se agrega a `input`
// (index.html con el mapa de Cerca, guia.html, carnet.html y relevar.html, la del relevamiento en terreno).
export default defineConfig({
  // Rutas relativas: el mismo build sirve en Cloudflare Pages y dentro de la app Android (cerca-android),
  // que lo carga desde https://appassets.androidplatform.net/assets/.
  base: "./",
  // dist/sw.js: la guía queda guardada en el celular y abre sin internet.
  plugins: [sinConexion()],
  // `vite preview` detrás de un túnel de Cloudflare, para probar el build (y el modo offline) en el celular.
  preview: { allowedHosts: [".trycloudflare.com"] },
  // Con VITE_VOZ_PROXY=si, /voz-dev pasa a la función `voz` de Supabase con Origin localhost (la función acepta localhost
  // para desarrollo): la voz de ElevenLabs suena en el celular abierto por un túnel de Cloudflare. Solo en `vite dev`.
  server: {
    proxy: {
      "/voz-dev": {
        target: process.env.VITE_SUPABASE_URL ?? "https://kfysmokfvcqryupexher.supabase.co",
        changeOrigin: true,
        rewrite: () => "/functions/v1/voz",
        configure: (proxy) => {
          proxy.on("proxyReq", (pedido) => pedido.setHeader("origin", "http://localhost"));
        },
      },
    },
  },
  build: {
    rolldownOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        guia: resolve(import.meta.dirname, "guia.html"),
        carnet: resolve(import.meta.dirname, "carnet.html"),
        relevar: resolve(import.meta.dirname, "relevar.html"),
        // Herramienta de captura del acelerómetro (golpecitos en la parte de atrás), para diseñar su detección.
        "captura-golpes": resolve(import.meta.dirname, "captura-golpes.html"),
        // Demo del salón de la hackathon (una sola vez): no es parte de la app.
        salon: resolve(import.meta.dirname, "salon.html"),
        // Demo exterior en el campus UDD: el visor del salón con GPS.
        campus: resolve(import.meta.dirname, "campus.html"),
        // Solo el video, el modelo y sus avisos: sin trayecto ni ruta de A a B.
        visor: resolve(import.meta.dirname, "visor.html"),
      },
      output: {
        // Las librerías grandes van en archivos aparte: cambian poco, así el navegador (y el
        // service worker) las conserva entre versiones y solo baja de nuevo el código propio.
        // onnxruntime-web no se toca: ya se carga aparte, solo al usar "Identificar objetos".
        codeSplitting: {
          groups: [
            { name: "maplibre", test: /node_modules[\\/]maplibre-gl[\\/]/ },
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
    // maplibre-gl ocupa ~1 MB minificado y no se puede partir más; el aviso no aporta.
    chunkSizeWarningLimit: 1100,
  },
  // onnxruntime-web carga sus .wasm junto al módulo: no se pre-empaqueta.
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  test: {
    environment: "node",
  },
});
