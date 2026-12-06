import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Proyecto de varias páginas: cada plan agrega la suya a `input`
// (index.html del mapa, red.html, central.html, guia.html).
export default defineConfig({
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
