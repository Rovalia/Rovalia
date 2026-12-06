import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LARGO_MAXIMO, MODELO, ipDelCliente, leerPedido, limitador, limitadorConTope, origenPermitido, peticionElevenLabs,
} from "./voz.ts";

test("leerPedido limpia espacios y rechaza lo vacío, lo largo y lo que no es texto", () => {
  assert.deepEqual(leerPedido({ texto: "  Necesito   una pausa. \n" }), { texto: "Necesito una pausa." });
  assert.deepEqual(leerPedido({ texto: "   " }), { error: "texto_vacio" });
  assert.deepEqual(leerPedido({ texto: "a".repeat(LARGO_MAXIMO + 1) }), { error: "texto_muy_largo" });
  assert.deepEqual(leerPedido({ texto: 42 }), { error: "texto_invalido" });
  assert.deepEqual(leerPedido(null), { error: "texto_invalido" });
});

test("origenPermitido acepta los orígenes exactos y los comodines https", () => {
  const permitidos = "https://rovalia.pages.dev, *.rovalia.pages.dev";
  assert.equal(origenPermitido("https://rovalia.pages.dev", permitidos), true);
  assert.equal(origenPermitido("https://abc123.rovalia.pages.dev", permitidos), true);
  assert.equal(origenPermitido("http://abc123.rovalia.pages.dev", permitidos), false);
  assert.equal(origenPermitido("https://rovalia.pages.dev.malo.com", permitidos), false);
  assert.equal(origenPermitido("https://otro.com", permitidos), false);
  assert.equal(origenPermitido(null, permitidos), false);
  assert.equal(origenPermitido("no es url", permitidos), false);
});

test("origenPermitido solo acepta localhost si está listado o permitido a propósito", () => {
  const permitidos = "https://rovalia.pages.dev";
  assert.equal(origenPermitido("http://localhost:5173", permitidos), false);
  assert.equal(origenPermitido("http://127.0.0.1:5173", ""), false);
  assert.equal(origenPermitido("http://localhost:5173", `${permitidos},http://localhost:5173`), true);
  assert.equal(origenPermitido("http://localhost:4173", `${permitidos},http://localhost:5173`), false);
  assert.equal(origenPermitido("http://localhost:5173", permitidos, true), true);
  assert.equal(origenPermitido("http://127.0.0.1:4173", permitidos, true), true);
});

test("ipDelCliente usa cf-connecting-ip e ignora x-forwarded-for falsificable", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  assert.equal(ipDelCliente(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4" })), "203.0.113.7");
  assert.equal(ipDelCliente(h({ "cf-connecting-ip": " 2001:DB8::1 " })), "2001:db8::1");
  assert.equal(ipDelCliente(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" })), "desconocida");
  assert.equal(ipDelCliente(h({ "x-real-ip": "1.2.3.4" })), "desconocida");
  assert.equal(ipDelCliente(h({ "cf-connecting-ip": "1.2.3.4, 5.6.7.8" })), "desconocida");
  assert.equal(ipDelCliente(h({ "cf-connecting-ip": "999.1.1.1" })), "desconocida");
  assert.equal(ipDelCliente(h({ "cf-connecting-ip": "hola" })), "desconocida");
  assert.equal(ipDelCliente(h({})), "desconocida");
});

test("limitadorConTope corta por IP y también cuando muchas IPs juntas pasan el tope global", () => {
  const permitir = limitadorConTope(2, 3);
  assert.equal(permitir("1.1.1.1", 0), true);
  assert.equal(permitir("1.1.1.1", 1), true);
  assert.equal(permitir("1.1.1.1", 2), false);
  assert.equal(permitir("2.2.2.2", 3), true);
  assert.equal(permitir("3.3.3.3", 4), false);
  assert.equal(permitir("4.4.4.4", 60_001), true);
});

test("limitador deja pasar hasta el máximo por minuto y vuelve a abrir después", () => {
  const permitir = limitador(2);
  assert.equal(permitir("1.1.1.1", 0), true);
  assert.equal(permitir("1.1.1.1", 10), true);
  assert.equal(permitir("1.1.1.1", 20), false);
  assert.equal(permitir("2.2.2.2", 20), true);
  assert.equal(permitir("1.1.1.1", 60_001), true);
});

test("peticionElevenLabs arma la llamada con el modelo rápido en español y la clave en la cabecera", () => {
  const { url, init } = peticionElevenLabs("Hola", "voz/1", "clave");
  assert.equal(url, "https://api.elevenlabs.io/v1/text-to-speech/voz%2F1?output_format=mp3_44100_128");
  assert.equal((init.headers as Record<string, string>)["xi-api-key"], "clave");
  assert.deepEqual(JSON.parse(init.body as string), { text: "Hola", model_id: MODELO, language_code: "es" });
});
