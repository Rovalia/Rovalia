"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { networkInterfaces } = require("node:os");
const { execFile } = require("node:child_process");

const types = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  jpg: "image/jpeg",
  json: "application/json",
  onnx: "application/octet-stream",
  wasm: "application/wasm"
};
const assets = [
  "index.html", "cerca.css", "cerca.js", "asistencia.js", "detector-rovalia.js", "rovalia-backend.js",
  "lugares.js", "route-preview.js", "maplibre-gl.js", "maplibre-gl.css", "qr-creator.min.js", "rio-y-cordillera.jpg",
  "modelos/clases.json", "modelos/guia.onnx", "onnx/ort.wasm.min.mjs",
  "onnx/ort-wasm-simd-threaded.mjs", "onnx/ort-wasm-simd-threaded.wasm"
];
const server = http.createServer((request, response) => {
  const resource = (request.url || "/").split("?")[0].slice(1) || "index.html";
  if (!["GET", "HEAD"].includes(request.method) || !assets.includes(resource)) {
    response.writeHead(404).end();
    return;
  }
  const file = path.join(__dirname, resource);
  const type = types[path.extname(resource).slice(1)];
  const stream = fs.createReadStream(file);
  stream.on("error", () => response.writeHead(404).end());
  stream.on("open", () => {
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    if (request.method === "HEAD") {
      stream.destroy();
      response.end();
    } else {
      stream.pipe(response);
    }
  });
});
if (require.main === module) {
  const lan = process.argv.includes("--lan");
  const android = process.argv.includes("--android");
  const interfaces = Object.entries(networkInterfaces());
  const privateInterfaces = interfaces.flatMap(([name, entries]) => entries
    .filter(entry => !entry.internal && entry.family === "IPv4"
      && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(entry.address))
    .map(entry => ({ name, address: entry.address })));
  const wifi = privateInterfaces.find(entry => /wi-fi|wifi|wireless|wlan/i.test(entry.name));
  const localInterface = wifi || privateInterfaces.find(entry => !/virtual|vethernet|vpn|wsl/i.test(entry.name));
  const host = lan ? localInterface?.address : "127.0.0.1";
  if (!host) {
    console.error("No se encontró una dirección de red privada. Conecta el PC a la misma red Wi-Fi que tu celular.");
    process.exit(1);
  }
  let port = 4174;
  server.on("error", error => {
    if (error.code === "EADDRINUSE" && port < 4184) {
      server.listen(++port, host);
      return;
    }
    console.error("No se pudo abrir la vista local de Cerca (" + error.code + ").");
    process.exitCode = 1;
  });
  server.once("listening", () => {
    const url = "http://" + host + ":" + port + "/";
    console.log((lan ? "Abre en el celular: " : "Cerca listo: ") + url);
    if (lan) console.log("Conecta el celular y este equipo a la misma red Wi-Fi.");
    console.log("Mantén abierta esta ventana mientras usas Cerca.");
    if (android) {
      console.log("En Chrome del PC, abre chrome://inspect/#devices y pulsa Port forwarding.");
      console.log("Usa " + port + " como puerto del celular y 127.0.0.1:" + port + " como destino.");
      console.log("En Chrome del celular, abre http://localhost:" + port + "/");
      const chrome = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter(Boolean)
        .map(folder => path.join(folder, "Google", "Chrome", "Application", "chrome.exe"))
        .find(file => fs.existsSync(file));
      if (chrome) {
        execFile(chrome, [url, "chrome://inspect/#devices"], { windowsHide: true }, error => {
          if (error) console.error("Abre manualmente " + url + " en Chrome para comprobar que Cerca funciona en el PC.");
        });
      }
    }
    if (process.argv.includes("--open") && process.platform === "win32") {
      execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true }, error => {
        if (error) console.error("Abre esta dirección en tu navegador: " + url);
      });
    }
  });
  server.listen(port, host);
}
module.exports = server;
