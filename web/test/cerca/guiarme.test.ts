// web/test/cerca/guiarme.test.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const html = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");
const js = readFileSync(resolve(import.meta.dirname, "../../src/cerca/cerca.js"), "utf8");

test("'Guiarme' está dentro del resultado del trayecto (solo aparece con un resultado)", () => {
  const inicio = html.indexOf('id="backend-route-result"');
  const fin = html.indexOf("</section>", inicio);
  expect(inicio).toBeGreaterThan(-1);
  expect(html.slice(inicio, fin)).toMatch(/<button type="button" class="primary" id="guide-route">Guiarme<\/button>/);
});

test("'Guiarme' guarda el trayecto y abre la guía con su id", () => {
  expect(js).toContain('from "../trayecto/almacen"');
  expect(js).toMatch(/guardarTrayecto\(/);
  expect(js).toContain('"guia.html?trayecto="');
});

test("'Guiarme' no se ofrece si la ruta no tiene tramos", () => {
  expect(js).toMatch(/rutaConRecorrido\(/);
  expect(js).toMatch(/byId\("guide-route"\)\.hidden = /);
});

test("'Guiarme' recuerda el perfil que eligió la persona (no el de la ruta: la de pausa siempre es neuro)", () => {
  expect(js).toMatch(/guardarUltimoPerfil\(profileSelect\.value\)/);
  expect(js).not.toMatch(/guardarUltimoPerfil\(backendRoute\.perfil\)/);
});
