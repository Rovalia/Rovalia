import { expect, test, vi } from "vitest";
import { archivosParaGuardar, codigoDelServiceWorker, version } from "../../offline/plugin";
import { LISTA_SIN_CONEXION, prepararSinConexion } from "../../src/guia/sinConexion";

const contenedor = (controller: unknown, register = vi.fn(async () => ({}))) => ({
  controller: controller as ServiceWorker | null,
  register: register as unknown as ServiceWorkerContainer["register"],
  ready: Promise.resolve({} as ServiceWorkerRegistration),
});

test("la primera vez avisa que quedó lista para usar sin conexión", async () => {
  const informar = vi.fn();
  const c = contenedor(null);
  await prepararSinConexion("/sw.js", informar, c);
  expect(c.register).toHaveBeenCalledWith("/sw.js");
  expect(informar).toHaveBeenCalledWith(LISTA_SIN_CONEXION);
});

test("si ya estaba guardada, no dice nada", async () => {
  const informar = vi.fn();
  await prepararSinConexion("/sw.js", informar, contenedor({}));
  expect(informar).not.toHaveBeenCalled();
});

test("sin service workers o si el registro falla, la guía sigue sin decir nada", async () => {
  const informar = vi.fn();
  await prepararSinConexion("/sw.js", informar, undefined);
  await prepararSinConexion("/sw.js", informar, contenedor(null, vi.fn(async () => Promise.reject(new Error("no")))));
  expect(informar).not.toHaveBeenCalled();
});

test("guarda todo lo del build menos sw.js, los mapas y la configuración de Pages", () => {
  expect(
    archivosParaGuardar([
      "sw.js",
      "guia.html",
      "assets/guia-abc.js",
      "assets/guia-abc.js.map",
      "assets/ort-wasm-simd-threaded.jsep-x.wasm",
      "modelos/guia.onnx",
      "modelos/clases.json",
      "_headers",
      "_redirects",
    ]),
  ).toEqual([
    "assets/guia-abc.js",
    "assets/ort-wasm-simd-threaded.jsep-x.wasm",
    "guia.html",
    "modelos/clases.json",
    "modelos/guia.onnx",
  ]);
});

test("la versión cambia si cambia el contenido de un archivo, no por el orden", () => {
  const a = { nombre: "a.js", contenido: new TextEncoder().encode("uno") };
  const b = { nombre: "modelos/guia.onnx", contenido: new Uint8Array([1, 2, 3]) };
  const b2 = { ...b, contenido: new Uint8Array([1, 2, 4]) };
  expect(version([a, b])).toBe(version([b, a]));
  expect(version([a, b])).not.toBe(version([a, b2]));
});

test("el service worker lleva la versión y la lista al inicio", () => {
  const codigo = codigoDelServiceWorker("abc123", ["guia.html"], "// plantilla");
  expect(codigo).toContain('const VERSION = "abc123";');
  expect(codigo).toContain('"guia.html"');
  expect(codigo.trimEnd().endsWith("// plantilla")).toBe(true);
});
