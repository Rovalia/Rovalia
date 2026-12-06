// Corre campus.html (versión UDD) en Chrome real: destino de la landing, ruta por el grafo (RPC `ruta`), GPS simulado
// caminando por esa ruta y la cámara alimentada con una foto real (camara.y4m). Registra lo que dice la guía.
// Uso: node recorrido.mjs <url-base> <ruta-a-playwright-core>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const [, , BASE = "http://127.0.0.1:5287", PW, VIDEO = "camara-persona-al-frente"] = process.argv;
const { chromium } = createRequire(PW + "/")("playwright-core");
const aqui = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
mkdirSync(path.join(aqui, "capturas"), { recursive: true });

// Trayectos (los mismos de rutas.mjs). CASO elige uno; PASO_M es cuánto avanza cada lectura del GPS.
const CASOS = {
  udd_paradero_a_biblioteca: { origen: { lat: -33.3899898, lon: -70.5001639 }, destino: { nombre: "la biblioteca", lat: -33.3919349, lon: -70.5016494 }, paso: 3 },
  providencia_a_las_condes_metro_tobalaba_a_metro_escuela_militar: { origen: { lat: -33.4181, lon: -70.6015 }, destino: { nombre: "Metro Escuela Militar", lat: -33.4139, lon: -70.5837 }, paso: 6 },
};
const CASO = process.env.CASO ?? "udd_paradero_a_biblioteca";
const { origen: ORIGEN, destino: DESTINO, paso: PASO_M } = CASOS[CASO];
const SUF = CASO === "udd_paradero_a_biblioteca" ? "" : "providencia-";

// La misma ruta que pedirá la página (mismo origen, destino y perfil), encadenada como en src/campus/gps.ts.
const rutas = JSON.parse(readFileSync(path.join(aqui, "rutas.json"), "utf8"));
const caso = rutas.find((r) => r.nombre === CASO && r.perfil === "normal");
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
function encadenar(tramos) {
  const out = [];
  tramos.forEach((t, i) => {
    let c = t;
    if (i === 0 && tramos.length > 1) {
      const s = tramos[1];
      if (Math.min(d2(c[0], s[0]), d2(c[0], s.at(-1))) < Math.min(d2(c.at(-1), s[0]), d2(c.at(-1), s.at(-1)))) c = [...c].reverse();
    } else if (i > 0 && d2(out.at(-1), c.at(-1)) < d2(out.at(-1), c[0])) c = [...c].reverse();
    for (const p of c) if (!out.length || d2(out.at(-1), p) > 1e-14) out.push(p);
  });
  return out;
}
const linea = [[ORIGEN.lon, ORIGEN.lat], ...encadenar(caso.respuesta.geojson.features.map((f) => f.geometry.coordinates)), [DESTINO.lon, DESTINO.lat]];
const M = 111_195, k = Math.cos((ORIGEN.lat * Math.PI) / 180);
const dist = (a, b) => Math.hypot((a[0] - b[0]) * M * k, (a[1] - b[1]) * M);
// Puntos cada PASO_M metros a lo largo de la línea.
const camino = [linea[0]];
for (let i = 1; i < linea.length; i++) {
  const a = linea[i - 1], b = linea[i], L = dist(a, b);
  for (let s = PASO_M; s < L; s += PASO_M) camino.push([a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L]);
  camino.push(b);
}
const rumbo = (a, b) => ((Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180) / Math.PI + 360) % 360;

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${path.join(aqui, `${VIDEO}.y4m`)}`,
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ["geolocation", "camera"],
  geolocation: { latitude: ORIGEN.lat, longitude: ORIGEN.lon, accuracy: 5 },
  recordVideo: { dir: path.join(aqui, "capturas"), size: { width: 390, height: 844 } },
});
// Voz: se registra cada frase (y se simula su duración, sin parlante en headless). Pitido: cada oscilador que suena.
await ctx.addInitScript(() => {
  const t0 = performance.now();
  window.__dichos = [];
  window.__pitidos = 0;
  speechSynthesis.speak = (u) => {
    if (!u.text) return;
    window.__dichos.push({ t: +((performance.now() - t0) / 1000).toFixed(1), texto: u.text });
    console.log("VOZ " + u.text);
    setTimeout(() => u.dispatchEvent(new Event("start")), 30);
    setTimeout(() => u.dispatchEvent(new Event("end")), 300 + u.text.length * 55);
  };
  speechSynthesis.cancel = () => {};
  const osc = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function () { window.__pitidos++; return osc.call(this); };
});
const page = await ctx.newPage();
const consola = [];
page.on("console", (m) => consola.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => consola.push(`[pageerror] ${e.message}`));
const fallidas = [];
page.on("response", (res) => { if (res.status() >= 400) fallidas.push(`${res.status()} ${res.request().method()} ${res.url()}`); });
// La bitácora en pantalla guarda solo 10 líneas: se copia entera cada 300 ms.
const bitacora = new Set();
const copiar = setInterval(() => page.evaluate(() => document.querySelector("#bitacora")?.textContent ?? "").then((t) => t.split(String.fromCharCode(10)).forEach((l) => l && bitacora.add(l)), () => {}), 300);

const q = new URLSearchParams({ destino: DESTINO.nombre, dlat: String(DESTINO.lat), dlon: String(DESTINO.lon), perfil: "normal", voz: "navegador", pitido: "si", debug: "si" });
const url = `${BASE}/campus.html?${q}`;
await page.goto(url);
await page.screenshot({ path: path.join(aqui, "capturas", SUF + "01-inicio.png") });
await page.click("#boton");

const estado = () => page.evaluate(() => ({ estado: document.querySelector("#estado").textContent, bitacora: document.querySelector("#bitacora").textContent, frase: document.querySelector("#frase").textContent }));
const linea_t = [];
// Espera la ruta (la página la pide al RPC `ruta`).
for (let i = 0; i < 40; i++) {
  await page.waitForTimeout(500);
  const e = await estado();
  if (!e.estado.includes("sin ruta")) break;
}
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(aqui, "capturas", SUF + "02-ruta-calculada.png") });
linea_t.push({ paso: "ruta", ...(await estado()) });

// Camina: una lectura de GPS cada 0,8 s, PASO_M metros más adelante (≈ 3,75 m/s: el recorrido acelerado).
let n = 0;
for (let i = 1; i < camino.length; i++) {
  await ctx.setGeolocation({ latitude: camino[i][1], longitude: camino[i][0], accuracy: 5 });
  await page.waitForTimeout(800);
  if (i % 15 === 0 || i === camino.length - 1) {
    n++;
    const e = await estado();
    linea_t.push({ paso: i, de: camino.length - 1, rumbo_gps: Math.round(rumbo(camino[i - 1], camino[i])), ...e });
    await page.screenshot({ path: path.join(aqui, "capturas", SUF + `03-camino-${String(n).padStart(2, "0")}.png`) });
  }
}
await page.waitForTimeout(6000);
await page.screenshot({ path: path.join(aqui, "capturas", SUF + "04-llegada.png") });
linea_t.push({ paso: "fin", ...(await estado()) });
const dichos = await page.evaluate(() => window.__dichos);
const pitidos = await page.evaluate(() => window.__pitidos);
const video = await page.video().path();
clearInterval(copiar);
await ctx.close();
await browser.close();
writeFileSync(path.join(aqui, `recorrido${SUF ? "-providencia" : ""}.json`), JSON.stringify({ caso: CASO, video_camara: VIDEO, url, origen: ORIGEN, destino: DESTINO, puntos_gps: camino.length, largo_ruta_rpc_m: caso.largo_m, dichos, pitidos, estados: linea_t, bitacora: [...bitacora], fallidas, consola, video }, null, 1));
console.log(JSON.stringify({ dichos, pitidos, ultimo: linea_t.at(-1), fallidas, camara: [...bitacora].filter((l) => /cámara|Alto|bloque|desv/i.test(l)) }, null, 1));
