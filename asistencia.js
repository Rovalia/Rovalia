"use strict";

const assistance = (() => {
  const get = id => document.getElementById(id);
  const language = "es-CL";
  const browserVoice = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  // Optional adapters supplied by the project. They can call a server-side proxy.
  // detectObjects({ image: Blob, language, signal }) resolves to a description string.
  // synthesizeSpeech({ text, language, signal }) resolves to a Blob with an audio MIME type.
  const api = () => window.cercaAssistApi;
  let currentView;
  let camera;
  let detecting = false;
  let cameraDescription = "";
  let playback;
  let activeAudio;
  let audioUrl;
  let speakingWithBrowser = false;

  function updateCameraControls() {
    const video = get("assist-camera");
    get("camera-start").disabled = Boolean(camera);
    get("camera-stop").disabled = !camera;
    get("camera-detect").disabled = !camera || !video.videoWidth
      || detecting || typeof api()?.detectObjects !== "function";
    get("camera-listen").disabled = !cameraDescription
      || (!browserVoice && typeof api()?.synthesizeSpeech !== "function");
  }

  function stopCamera(message = "") {
    camera?.abort();
    camera = undefined;
    detecting = false;
    cameraDescription = "";
    const video = get("assist-camera");
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    get("camera-result").textContent = message;
    updateCameraControls();
  }

  async function startCamera() {
    if (camera) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      get("camera-result").textContent = "La cámara no está disponible aquí. Prueba en un navegador que permita acceso a la cámara.";
      return;
    }
    const session = new AbortController();
    camera = session;
    cameraDescription = "";
    updateCameraControls();
    get("camera-result").textContent = "Esperando permiso para usar la cámara.";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (session.signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const video = get("assist-camera");
      video.srcObject = stream;
      video.hidden = false;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener("ended", () => {
          if (!session.signal.aborted) stopCamera("La cámara se desconectó.");
        });
      }
      get("camera-result").textContent = "Cámara encendida.";
      updateCameraControls();
    } catch (error) {
      if (!session.signal.aborted) {
        const message = error.name === "NotAllowedError"
          ? "La cámara necesita permiso. Puedes habilitarlo en el navegador y volver a intentar."
          : "No se pudo encender la cámara. Comprueba que esté disponible.";
        stopCamera(message);
      }
    }
  }

  async function detect() {
    const detector = api()?.detectObjects;
    const video = get("assist-camera");
    if (!camera || detecting || !video.videoWidth || typeof detector !== "function") return;
    const { signal } = camera;
    detecting = true;
    cameraDescription = "";
    updateCameraControls();
    get("camera-result").textContent = "Identificando objetos.";
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .82));
      if (signal.aborted) return;
      if (!image) throw new Error("Camera frame unavailable");
      const result = await detector({ image, language, signal });
      if (signal.aborted) return;
      if (typeof result !== "string") throw new Error("Invalid detection result");
      cameraDescription = result.trim() || "El servicio no identificó objetos en esta imagen.";
      get("camera-result").textContent = cameraDescription;
    } catch {
      if (!signal.aborted) get("camera-result").textContent = "No se pudo identificar la imagen. Inténtalo de nuevo.";
    } finally {
      if (!signal.aborted) {
        detecting = false;
        updateCameraControls();
      }
    }
  }

  function stopVoice() {
    playback?.abort();
    playback = undefined;
    if (speakingWithBrowser) window.speechSynthesis.cancel();
    speakingWithBrowser = false;
    if (audioUrl) {
      activeAudio.pause();
      activeAudio.removeAttribute("src");
      activeAudio.load();
      activeAudio.hidden = true;
      URL.revokeObjectURL(audioUrl);
      audioUrl = undefined;
      activeAudio = undefined;
    }
    get("voice-stop").disabled = true;
    get("camera-voice-stop").disabled = true;
  }

  async function say(text, statusId) {
    const message = text.trim();
    const status = get(statusId);
    if (!message) {
      status.textContent = "Escribe un mensaje para decirlo en voz alta.";
      return;
    }
    stopVoice();
    const session = new AbortController();
    playback = session;
    const { signal } = session;
    get("voice-stop").disabled = false;
    get("camera-voice-stop").disabled = false;
    const synthesize = api()?.synthesizeSpeech;
    if (typeof synthesize === "function") {
      status.textContent = "Preparando audio.";
      try {
        const blob = await synthesize({ text: message, language, signal });
        if (signal.aborted) return;
        if (!(blob instanceof Blob) || !blob.type.startsWith("audio/")) throw new Error("Invalid audio");
        const audio = get(statusId === "voice-status" ? "assist-audio" : "camera-audio");
        audioUrl = URL.createObjectURL(blob);
        activeAudio = audio;
        audio.src = audioUrl;
        audio.hidden = false;
        try {
          await audio.play();
          if (!signal.aborted) status.textContent = "Reproduciendo el mensaje.";
          return;
        } catch {
          if (!signal.aborted) status.textContent = "Pulsa Reproducir en el control de audio.";
          return;
        }
      } catch {
        if (signal.aborted) return;
      }
    }
    if (!browserVoice) {
      stopVoice();
      status.textContent = "La voz no está disponible. El mensaje sigue visible en pantalla.";
      return;
    }
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = language;
    speakingWithBrowser = true;
    window.speechSynthesis.cancel();
    utterance.onend = () => {
      if (signal.aborted) return;
      stopVoice();
      status.textContent = "";
    };
    utterance.onerror = () => {
      if (signal.aborted) return;
      stopVoice();
      status.textContent = "No se pudo reproducir la voz del navegador.";
    };
    status.textContent = "";
    window.speechSynthesis.speak(utterance);
  }

  function showView(view) {
    if (currentView === "orientacion" && view !== currentView) stopCamera();
    if (view !== currentView && playback) stopVoice();
    currentView = view;
    if (view === "orientacion") {
      get("camera-service").textContent = typeof api()?.detectObjects === "function"
        ? "Servicio de identificación disponible."
        : "El servicio de identificación aún no está conectado. Puedes probar la cámara.";
      updateCameraControls();
    }
  }

  function bind() {
    get("camera-start").addEventListener("click", startCamera);
    get("camera-stop").addEventListener("click", () => stopCamera("Cámara apagada."));
    get("camera-detect").addEventListener("click", detect);
    get("assist-camera").addEventListener("loadeddata", updateCameraControls);
    get("camera-listen").addEventListener("click", () => say(cameraDescription, "camera-voice-status"));
    get("voice-read-card").addEventListener("click", () => say(get("communication-card").textContent, "voice-status"));
    get("voice-form").addEventListener("submit", event => {
      event.preventDefault();
      return say(get("voice-text").value, "voice-status");
    });
    const finishVoice = () => {
      stopVoice();
      get("voice-status").textContent = "";
      get("camera-voice-status").textContent = "";
    };
    get("voice-stop").addEventListener("click", finishVoice);
    get("camera-voice-stop").addEventListener("click", finishVoice);
    get("assist-audio").addEventListener("ended", finishVoice);
    get("camera-audio").addEventListener("ended", finishVoice);
    window.addEventListener("pagehide", () => {
      if (camera) stopCamera();
      if (playback) stopVoice();
    });
  }

  return { bind, showView };
})();
