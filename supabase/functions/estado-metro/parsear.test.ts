import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ESTACIONES,
  abiertaEstacion,
  ascensoresDeFicha,
  ascensoresEstacion,
  estadoEstaciones,
  planificar,
  type Ascensor,
} from "./parsear.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf-8");
const estado = JSON.parse(fx("estadoRedDetalle.json"));
const fichaTB = fx("ficha_TB.html");

test("estadoEstaciones marca SP abierta y lee todas las líneas", () => {
  const m = estadoEstaciones(estado);
  assert.equal(m.get("SP"), true);
  assert.equal(m.get("TOB"), true);
  assert.ok(m.size > 100);
});

test("estadoEstaciones: estado distinto de 1 → cerrada; JSON roto → mapa vacío", () => {
  const m = estadoEstaciones({ l1: { estaciones: [{ codigo: "XX", estado: "0" }] } });
  assert.equal(m.get("XX"), false);
  assert.equal(estadoEstaciones(null).size, 0);
  assert.equal(estadoEstaciones("<html>").size, 0);
});

test("ascensoresDeFicha(ficha_TB): lista sin repetidos, al menos uno fuera de servicio", () => {
  const a = ascensoresDeFicha(fichaTB);
  assert.ok(a && a.length === 6);
  assert.ok(a!.some((x) => !x.disponible));
  assert.ok(a!.some((x) => x.disponible));
  assert.equal(new Set(a!.map((x) => x.descripcion)).size, a!.length);
  assert.ok(a!.every((x) => x.descripcion.startsWith("Ascensor") && !x.descripcion.includes("<")));
  const fuera = a!.find((x) => !x.disponible)!;
  assert.match(fuera.descripcion, /Av\. Tobalaba con Av\. Providencia/);
});

test("ascensoresDeFicha sin bloque → null", () => {
  assert.equal(ascensoresDeFicha("<html></html>"), null);
});

test("ascensoresDeFicha deduplica descripciones repetidas", () => {
  const p = (c: string, t: string) => `<p class="p-left-15"><span class="${c}"><strong><i></i></strong></span> ${t}</p>`;
  const html = `<strong>Ascensores</strong>${p("font-color-verde", "Ascensor X")}${p("font-color-verde", "Ascensor X")}<strong>Escaleras</strong>`;
  assert.deepEqual(ascensoresDeFicha(html), [{ descripcion: "Ascensor X", disponible: true }]);
});

test("ESTACIONES: 33 estaciones del área con sus códigos", () => {
  assert.equal(ESTACIONES.length, 33);
  assert.ok(ESTACIONES.includes("TB-TOB"));
});

test("abiertaEstacion: todas sus líneas abiertas; sin dato → null", () => {
  const m = new Map([["TB", true], ["TOB", false], ["AL", true]]);
  assert.equal(abiertaEstacion("TB-TOB", m), false);
  assert.equal(abiertaEstacion("AL", m), true);
  assert.equal(abiertaEstacion("ZZ", m), null);
});

test("ascensoresEstacion une las fichas de cada código; si una falla → null", () => {
  const a = [{ descripcion: "A", disponible: true }];
  const b = [{ descripcion: "A", disponible: true }, { descripcion: "B", disponible: false }];
  assert.deepEqual(ascensoresEstacion([a, b]), b);
  assert.equal(ascensoresEstacion([a, null]), null);
});

test("ascensoresDeFicha con bloque vacío → null (HTML cambiado, no se escribe vacío)", () => {
  assert.equal(ascensoresDeFicha("<strong>Ascensores</strong>\n<strong>Escaleras</strong>"), null);
});

test("planificar: sin JSON de estado no escribe nada", () => {
  const fichas = new Map([["AL", [{ descripcion: "A", disponible: true }]]]);
  assert.equal(planificar(null, fichas, "T"), null);
  assert.equal(planificar("<html>caído</html>", fichas, "T"), null);
});

test("job no sobrescribe con vacío: ficha null → fila sin ascensores", () => {
  const fichas = new Map<string, Ascensor[] | null>([
    ["AL", null],
    ["TB-TOB", [{ descripcion: "A", disponible: false }]],
  ]);
  const filas = planificar(estado, fichas, "T")!;
  const al = filas.find((f) => f.estacion === "AL")!;
  assert.deepEqual(al, { estacion: "AL", abierta: true, actualizado_en: "T" });
  const tb = filas.find((f) => f.estacion === "TB-TOB")!;
  assert.deepEqual(tb, {
    estacion: "TB-TOB", abierta: true, actualizado_en: "T",
    ascensores: [{ descripcion: "A", disponible: false }], ascensores_actualizado_en: "T",
  });
  assert.equal(filas.length, 2);
});

test("planificar: estación sin dato en el estado no escribe abierta", () => {
  const filas = planificar({ l1: { estaciones: [{ codigo: "SP", estado: "1" }] } },
    new Map([["AL", [{ descripcion: "A", disponible: true }]]]), "T")!;
  assert.deepEqual(filas, [{ estacion: "AL", ascensores: [{ descripcion: "A", disponible: true }], ascensores_actualizado_en: "T" }]);
});

test("ascensoresDeFicha: estación sin escaleras mecánicas (AL) termina el bloque en </div>", () => {
  const a = ascensoresDeFicha(fx("ficha_AL.html"));
  assert.equal(a?.length, 3);
  assert.ok(a!.every((x) => x.descripcion.startsWith("Ascensor") && !x.descripcion.includes("Simbología")));
});
