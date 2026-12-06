// El QR del carnet lleva un enlace a carnet.html con el texto en el fragmento (#t=…).
// El fragmento no viaja al servidor: la ficha solo existe en el QR y en el teléfono que lo lee.

const PREFIJO = "t=";

function aBase64Url(bytes: Uint8Array): string {
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64Url(texto: string): Uint8Array {
  const base64 = texto.replace(/-/g, "+").replace(/_/g, "/");
  const binario = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binario, caracter => caracter.charCodeAt(0));
}

/** Fragmento (#t=…) con el texto del carnet, en UTF-8 y base64url. */
export function fragmentoCarnet(texto: string): string {
  return "#" + PREFIJO + aBase64Url(new TextEncoder().encode(texto));
}

/** Texto del carnet a partir del fragmento de la URL, o null si falta o está dañado. */
export function leerFragmento(hash: string): string | null {
  const valor = hash.replace(/^#/, "");
  if (!valor.startsWith(PREFIJO)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(deBase64Url(valor.slice(PREFIJO.length)));
  } catch {
    return null;
  }
}

/**
 * Dirección pública de carnet.html para el QR, o null si esta página no se puede abrir desde otro teléfono
 * (localhost, la app Android en appassets…, un archivo local). `publica` es VITE_URL_PUBLICA, si existe.
 */
export function urlCarnet(texto: string, actual: string, publica?: string): string | null {
  const base = publica?.trim() ? new URL(publica.trim().replace(/\/?$/, "/")) : new URL(".", actual);
  const local = /^(localhost|127\.|\[::1\]|appassets\.androidplatform\.net$)/.test(base.hostname);
  if (!/^https?:$/.test(base.protocol) || (local && !publica?.trim())) return null;
  return new URL("carnet.html", base).href + fragmentoCarnet(texto);
}
