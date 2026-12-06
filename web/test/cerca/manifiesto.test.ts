import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const web = resolve(import.meta.dirname, "../..");
const manifiesto = JSON.parse(readFileSync(resolve(web, "public/manifest.webmanifest"), "utf8"));

test("Cerca se puede instalar como webapp: manifiesto con nombre, inicio, modo app e íconos", () => {
  expect(manifiesto.name).toBeTruthy();
  expect(manifiesto.short_name.length).toBeLessThanOrEqual(12);
  expect(manifiesto.start_url).toBe("./index.html");
  expect(manifiesto.display).toBe("standalone");
  const tamanos = manifiesto.icons.map((i: { sizes: string }) => i.sizes);
  expect(tamanos).toContain("192x192");
  expect(tamanos).toContain("512x512");
  expect(manifiesto.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
});

test("Los íconos y accesos directos del manifiesto existen", () => {
  for (const icono of manifiesto.icons) expect(existsSync(resolve(web, "public", icono.src))).toBe(true);
  for (const atajo of manifiesto.shortcuts) expect(existsSync(resolve(web, atajo.url))).toBe(true);
});

test("index.html y guia.html enlazan el manifiesto", () => {
  for (const pagina of ["index.html", "guia.html"]) {
    expect(readFileSync(resolve(web, pagina), "utf8")).toMatch(/<link rel="manifest" href="manifest\.webmanifest"/);
  }
});
