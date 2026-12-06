import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { sinConexion } from "./offline/plugin";

// Proyecto de varias páginas: cada plan agrega la suya a `input`
// (index.html del mapa, red.html, central.html, guia.html).
export default defineConfig({
  // Rutas relativas: el mismo build sirve en Cloudflare Pages y dentro de la app Android (cerca-android),
  // que lo carga desde https://appassets.androidplatform.net/assets/.
  base: "./",
  // dist/sw.js: la guía queda guardada en el celular y abre sin internet.
  plugins: [sinConexion()],
  // `vite preview` detrás de un túnel de Cloudflare, para probar el build (y el modo offline) en el celular.
  preview: { allowedHosts: [".trycloudflare.com"] },
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        guia: resolve(import.meta.dirname, "guia.html"),
        // Herramienta de captura del acelerómetro (golpecitos en la parte de atrás), para diseñar su detección.
        "captura-golpes": resolve(import.meta.dirname, "captura-golpes.html"),
        // Demo del salón de la hackathon (una sola vez): no es parte de la app.
        salon: resolve(import.meta.dirname, "salon.html"),
      },
    },
  },
  // onnxruntime-web carga sus .wasm junto al módulo: no se pre-empaqueta.
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  test: {
    environment: "node",
  },
});
