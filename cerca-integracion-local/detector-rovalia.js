"use strict";

(() => {
  const imageSize = 320;
  const minimumConfidence = 0.35;
  let loading;

  window.cercaLocalVision = {
    available: location.protocol === "http:" || location.protocol === "https:"
  };
  if (!window.cercaLocalVision.available) return;

  function loadDetector() {
    if (!loading) {
      loading = (async () => {
        const ort = await import("./onnx/ort.wasm.min.mjs");
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmPaths = new URL("./onnx/", document.baseURI).href;
        const metadata = await fetch("./modelos/clases.json");
        if (!metadata.ok) throw new Error("No se encontró el vocabulario del detector.");
        const { clases } = await metadata.json();
        const modelUrl = new URL("./modelos/guia.onnx", document.baseURI).href;
        const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ["wasm"] });
        return { ort, session, clases };
      })().catch(error => {
        loading = undefined;
        throw error;
      });
    }
    return loading;
  }

  async function imageTensor(ort, image, signal) {
    const bitmap = await createImageBitmap(image);
    try {
      signal.throwIfAborted();
      const canvas = document.createElement("canvas");
      canvas.width = imageSize;
      canvas.height = imageSize;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const scale = Math.min(imageSize / bitmap.width, imageSize / bitmap.height);
      const width = Math.round(bitmap.width * scale);
      const height = Math.round(bitmap.height * scale);
      context.fillStyle = "#727272";
      context.fillRect(0, 0, imageSize, imageSize);
      context.drawImage(bitmap, Math.floor((imageSize - width) / 2), Math.floor((imageSize - height) / 2), width, height);
      const rgba = context.getImageData(0, 0, imageSize, imageSize).data;
      const pixels = imageSize * imageSize;
      const rgb = new Float32Array(pixels * 3);
      for (let i = 0, offset = 0; i < pixels; i++, offset += 4) {
        rgb[i] = rgba[offset] / 255;
        rgb[pixels + i] = rgba[offset + 1] / 255;
        rgb[2 * pixels + i] = rgba[offset + 2] / 255;
      }
      return new ort.Tensor("float32", rgb, [1, 3, imageSize, imageSize]);
    } finally {
      bitmap.close();
    }
  }

  function describe(output, classes) {
    const columns = output.dims.at(-1);
    if (output.dims.length !== 3 || columns < 6) throw new Error("Formato de detección incompatible.");
    const byClass = new Map();
    for (let i = 0; i + columns <= output.data.length; i += columns) {
      const confidence = output.data[i + 4];
      const className = classes[Math.round(output.data[i + 5])];
      if (className && confidence >= minimumConfidence && confidence > (byClass.get(className) || 0)) {
        byClass.set(className, confidence);
      }
    }
    const names = [...byClass].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name]) => name);
    if (!names.length) return "No pude identificar objetos en esta imagen.";
    return "Posibles objetos: " + new Intl.ListFormat("es-CL").format(names) + ".";
  }

  async function detectObjects({ image, signal }) {
    const { ort, session, clases } = await loadDetector();
    signal.throwIfAborted();
    const tensor = await imageTensor(ort, image, signal);
    signal.throwIfAborted();
    const outputs = await session.run({ [session.inputNames[0]]: tensor });
    signal.throwIfAborted();
    return describe(outputs[session.outputNames[0]], clases);
  }

  window.cercaAssistApi = { ...window.cercaAssistApi, detectObjects };
})();
