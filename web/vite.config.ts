import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import { sinConexion } from "./offline/plugin";

// Proyecto de varias páginas: cada plan agrega la suya a `input`
// (index.html del mapa, red.html, central.html, guia.html).
export default defineConfig({
  // dist/sw.js: la guía queda guardada en el celular y abre sin internet.
  plugins: [sinConexion()],
  // `vite preview` detrás de un túnel de Cloudflare, para probar el build (y el modo offline) en el celular.
  preview: { allowedHosts: [".trycloudflare.com"] },
  build: {
    rollupOptions: {
      input: {
        guia: resolve(import.meta.dirname, "guia.html"),
      },
    },
  },
  // onnxruntime-web carga sus .wasm junto al módulo: no se pre-empaqueta.
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  test: {
    environment: "node",
  },
});
