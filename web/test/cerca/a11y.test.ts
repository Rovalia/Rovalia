// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { expect, test } from "vitest";

const html = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");

test("Cerca, con todas las secciones a la vista, no tiene violaciones de axe", async () => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  document.documentElement.lang = doc.documentElement.lang;
  document.title = doc.title;
  document.body.innerHTML = doc.body.innerHTML;
  for (const oculto of document.body.querySelectorAll("[hidden]")) oculto.removeAttribute("hidden");
  // Lo que el JS llena al cargar: un título para la ficha del lugar y opciones en los select vacíos.
  document.getElementById("place-title")!.textContent = "Biblioteca";
  document.getElementById("guardian-person")!.textContent = "Permiso activo para Sam";
  for (const select of document.querySelectorAll("select")) {
    if (!select.options.length) select.append(new Option("Opción", "x"));
  }
  // El marco de la guía por cámara (guia.html) tiene su propio test de accesibilidad.
  const r = await axe.run(document.body, { iframes: false, rules: { "color-contrast": { enabled: false } } });
  expect(r.violations.map(v => `${v.id}: ${v.help} (${v.nodes.map(n => n.target.join(" ")).join(", ")})`)).toEqual([]);
});

test("Cerca abre sin registro: no pide correo ni deja la app detrás de un formulario", () => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.querySelector("input[type=email]")).toBeNull();
  expect(doc.getElementById("registration-form")).toBeNull();
  // Lo simulado (tutor) solo se muestra con ?demo.
  for (const demo of doc.querySelectorAll("[data-demo]")) expect(demo.hasAttribute("hidden")).toBe(true);
});

test("Un peligro se avisa con un toque: cada tipo es un botón que envía", () => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const tipos = [...doc.querySelectorAll<HTMLButtonElement>("#hazard-form .hazard-types button")];
  expect(tipos.length).toBe(8);
  for (const boton of tipos) {
    expect(boton.type).toBe("submit");
    expect(boton.name).toBe("tipo");
  }
  expect(doc.querySelector("#hazard-form input[type=radio]")).toBeNull();
});

test("Trayectos no pide la clave de Supabase ni ofrece el perfil 'ciego'", () => {
  expect(html).not.toContain("backend-key");
  expect(html).not.toContain('value="ciego"');
});
