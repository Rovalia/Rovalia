import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Proyecto de varias páginas: cada plan agrega la suya a `input`
// (index.html del mapa, red.html, central.html, guia.html).
export default defineConfig({
  // Rutas relativas: el mismo build sirve en Cloudflare Pages y dentro de la app Android (cerca-android),
  // que lo carga desde https://appassets.androidplatform.net/assets/.
  base: "./",
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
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
