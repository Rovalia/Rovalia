// Plugin de Vite: al terminar el build escribe dist/sw.js con la lista de archivos que la guía
// necesita sin internet y una versión que cambia cuando cambia cualquiera de ellos.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

const PLANTILLA = resolve(import.meta.dirname, "sw.js");

/**
 * Qué se guarda en el celular, de todo lo que quedó en dist/: se excluyen el propio sw.js,
 * los mapas de fuente y los archivos de configuración de Cloudflare Pages (_headers, _redirects…).
 */
export function archivosParaGuardar(archivos: readonly string[]): string[] {
  return archivos
    .filter((f) => f !== "sw.js" && !f.endsWith(".map") && !f.split("/").some((parte) => parte.startsWith("_")))
    .sort();
}

/** Versión corta: cambia si cambia el nombre o el contenido de cualquier archivo guardado. */
export function version(archivos: readonly { nombre: string; contenido: Uint8Array }[]): string {
  const hash = createHash("sha256");
  for (const { nombre, contenido } of [...archivos].sort((a, b) => a.nombre.localeCompare(b.nombre))) {
    hash.update(nombre).update("\0").update(contenido).update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}

/** El código del service worker: VERSION y ARCHIVOS, seguidos de la plantilla. */
export function codigoDelServiceWorker(v: string, archivos: readonly string[], plantilla: string): string {
  return `const VERSION = ${JSON.stringify(v)};\nconst ARCHIVOS = ${JSON.stringify(archivos, null, 2)};\n\n${plantilla}`;
}

function listar(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join("/"));
}

export function sinConexion(): Plugin {
  let salida = "";
  return {
    name: "rovalia-sin-conexion",
    apply: "build",
    configResolved(config) {
      salida = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const archivos = archivosParaGuardar(listar(salida));
      const v = version(archivos.map((nombre) => ({ nombre, contenido: readFileSync(join(salida, nombre)) })));
      writeFileSync(join(salida, "sw.js"), codigoDelServiceWorker(v, archivos, readFileSync(PLANTILLA, "utf8")));
    },
  };
}
