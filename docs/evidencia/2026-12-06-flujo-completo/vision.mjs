// Sondeo de visión: en Chrome, con la cámara alimentada por camara.y4m, corre el modelo del celular (guia.onnx,
// onnxruntime-web) y la lógica de la guía (crearGuia().decidir) sobre 12 cuadros seguidos. Uso: node vision.mjs <base> <pw>
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const [, , BASE = "http://127.0.0.1:5287", PW, VIDEO = "camara"] = process.argv;
const { chromium } = createRequire(PW + "/")("playwright-core");
const aqui = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${path.join(aqui, `${VIDEO}.y4m`)}`] });
const ctx = await browser.newContext({ permissions: ["camera"] });
const page = await ctx.newPage();
await page.goto(`${BASE}/campus.html?debug=si`);
const r = await page.evaluate(async () => {
  const { abrirCamara, capturar } = await import("/src/guia/camara.ts");
  const { DetectorLocal } = await import("/src/guia/detectorLocal.ts");
  const { crearGuia } = await import("/src/guia/orientacion.ts");
  const video = document.querySelector("#video");
  await abrirCamara(video, () => true);
  const t = performance.now();
  const det = await DetectorLocal.crear("/modelos/guia.onnx", "/modelos/clases.json");
  const carga = Math.round(performance.now() - t);
  const guia = crearGuia();
  const cuadros = [];
  for (let i = 0; i < 12; i++) {
    const c = await capturar(video);
    const t1 = performance.now();
    const dets = await det.detectar(c);
    const ms = Math.round(performance.now() - t1);
    const m = guia.decidir(dets, performance.now());
    cuadros.push({ i, ms, ancho: c.imagen.width, alto: c.imagen.height,
      detecciones: dets.map((d) => ({ clase: d.clase, conf: +d.conf.toFixed(2), caja: d.caja.map((v) => +v.toFixed(2)) })),
      frase: m.frase ?? null, urgente: m.urgente ?? false, pitido: m.tono ?? null });
    await new Promise((ok) => setTimeout(ok, 250));
  }
  return { carga_modelo_ms: carga, aviso: det.aviso ?? null, cuadros };
});
await page.screenshot({ path: path.join(aqui, "capturas", `05-vision-${VIDEO}.png`) });
await browser.close();
writeFileSync(path.join(aqui, `vision-${VIDEO}.json`), JSON.stringify(r, null, 1));
console.log(JSON.stringify({ carga_modelo_ms: r.carga_modelo_ms, aviso: r.aviso, cuadros: r.cuadros.map((c) => ({ i: c.i, ms: c.ms, clases: c.detecciones.map((d) => `${d.clase} ${d.conf}`).join(", "), frase: c.frase, urgente: c.urgente, pitido: c.pitido })) }, null, 1));
