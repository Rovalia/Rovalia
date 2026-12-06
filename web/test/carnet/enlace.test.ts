import { describe, expect, it } from "vitest";
import { fragmentoCarnet, leerFragmento, urlCarnet } from "../../src/carnet/enlace";

const texto = "Nombre: Ñandú\nNecesito: hablar despacio 🙂\nPor favor evita: ruidos fuertes";

describe("enlace del carnet", () => {
  it("el fragmento conserva el texto con tildes, ñ y emojis", () => {
    expect(leerFragmento(fragmentoCarnet(texto))).toBe(texto);
  });

  it("el fragmento solo usa caracteres seguros en una URL", () => {
    expect(fragmentoCarnet(texto)).toMatch(/^#t=[A-Za-z0-9_-]+$/);
  });

  it("un fragmento ausente o dañado no da carnet", () => {
    expect(leerFragmento("")).toBeNull();
    expect(leerFragmento("#otra=cosa")).toBeNull();
    expect(leerFragmento("#t=%%%")).toBeNull();
    expect(leerFragmento("#t=_w")).toBeNull(); // byte 0xFF: UTF-8 inválido
  });

  it("apunta a carnet.html junto a la página actual", () => {
    const url = urlCarnet(texto, "https://cerca.pages.dev/index.html?x=1#perfil");
    expect(url).toBe("https://cerca.pages.dev/carnet.html" + fragmentoCarnet(texto));
  });

  it("sin dirección pública no hay enlace (localhost, app Android, archivo)", () => {
    expect(urlCarnet(texto, "http://localhost:5173/")).toBeNull();
    expect(urlCarnet(texto, "https://appassets.androidplatform.net/assets/index.html")).toBeNull();
    expect(urlCarnet(texto, "file:///C:/cerca/index.html")).toBeNull();
  });

  it("VITE_URL_PUBLICA manda sobre la dirección actual", () => {
    const url = urlCarnet(texto, "https://appassets.androidplatform.net/assets/index.html", "https://cerca.example.cl/app");
    expect(url).toBe("https://cerca.example.cl/app/carnet.html" + fragmentoCarnet(texto));
  });
});
