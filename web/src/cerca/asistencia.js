import { detectObjects } from "./detector";
import { precalentarVoz, sintetizarVoz } from "./voz";

export const assistance = (() => {
  const get = id => document.getElementById(id);
  const language = "es-CL";
  const browserVoice = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  // detectObjects({ image: Blob, language, signal }) devuelve una descripción (detector.ts, en el dispositivo).
  // synthesizeSpeech({ text, language, signal }) da la voz de ElevenLabs (voz.ts); si falla, se usa la del navegador.
  const api = () => ({ detectObjects, synthesizeSpeech: sintetizarVoz, ...window.cercaAssistApi });
  let currentView;
  let camera;
  let detection;
  let continuous;
  let nextFrame;
  let cameraDescription = "";
  let playback;
  let activeAudio;
  let audioUrl;
  let speakingWithBrowser = false;

  const detectorAvailable = () => typeof api()?.detectObjects === "function";
  const canSpeak = () => browserVoice || typeof api()?.synthesizeSpeech === "function";

  function updateCameraControls() {
    const available = detectorAvailable();
    get("camera-stop").hidden = !camera;
    get("camera-detect").disabled = !available || Boolean(detection) || Boolean(continuous);
    get("camera-photo").disabled = Boolean(detection) || !available || Boolean(continuous);
    const liveButton = get("camera-continuous");
    liveButton.disabled = !available || (!continuous && Boolean(detection));
    liveButton.setAttribute("aria-pressed", Boolean(continuous));
    liveButton.textContent = continuous ? "Dejar de describir" : "Describir sin parar";
    get("camera-live-voice-label").hidden = !canSpeak();
  }

  function stopCamera(message = "") {
    camera?.abort();
    camera = undefined;
    stopContinuous();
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
      get("camera-result").textContent = "La cámara en directo no está disponible aquí. Usa una foto.";
      get("camera-photo-panel").open = true;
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
          ? "La cámara necesita permiso. Puedes habilitarlo en el navegador o usar una foto."
          : "No se pudo encender la cámara. Puedes usar una foto.";
        stopCamera(message);
        get("camera-photo-panel").open = true;
      }
    }
  }

  /** Enciende la cámara si hace falta y espera el primer cuadro. Devuelve si se puede identificar. */
  async function ensureCamera() {
    const video = get("assist-camera");
    if (!camera) await startCamera();
    if (!camera) return false;
    if (!video.videoWidth) {
      // Lo que llegue primero (el cuadro o los 5 s) limpia al otro: no quedan oyentes ni temporizadores sueltos.
      await new Promise(resolve => {
        const listo = () => {
          clearTimeout(espera);
          video.removeEventListener("loadeddata", listo);
          resolve();
        };
        const espera = setTimeout(listo, 5000);
        video.addEventListener("loadeddata", listo);
      });
    }
    return Boolean(camera && video.videoWidth);
  }

  async function identifyImage(getImage, live = false) {
    const detector = api()?.detectObjects;
    if (detection || typeof detector !== "function") return;
    detection = new AbortController();
    const { signal } = detection;
    if (!live) cameraDescription = "";
    updateCameraControls();
    if (!live || !cameraDescription) get("camera-result").textContent = "Identificando objetos.";
    try {
      const image = await getImage();
      if (signal.aborted) return;
      if (!image) throw new Error("Camera frame unavailable");
      const result = await detector({ image, language, signal });
      if (signal.aborted) return;
      if (typeof result !== "string") throw new Error("Invalid detection result");
      const description = result.trim() || "No identifiqué objetos en esta imagen.";
      // En directo solo se anuncian los cambios; una identificación suelta se dice siempre.
      if (!live || description !== cameraDescription) {
        cameraDescription = description;
        get("camera-result").textContent = description;
        if (get("camera-live-voice").checked && canSpeak()) say(description, "camera-voice-status");
      }
      return true;
    } catch {
      if (!signal.aborted) get("camera-result").textContent = "No se pudo identificar la imagen. Inténtalo de nuevo.";
    } finally {
      if (!signal.aborted) {
        detection = undefined;
        updateCameraControls();
      }
    }
  }

  function detect(live = false) {
    const video = get("assist-camera");
    if (!camera || !video.videoWidth) return;
    return identifyImage(() => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      return new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .82));
    }, live);
  }

  function stopContinuous() {
    clearTimeout(nextFrame);
    if (continuous || !camera) {
      detection?.abort();
      detection = undefined;
    }
    if (continuous && playback) stopVoice();
    continuous = undefined;
    updateCameraControls();
  }

  async function identifyNextFrame() {
    const run = continuous;
    if (!run) return;
    const success = await detect(true);
    if (continuous !== run) return;
    if (success) {
      nextFrame = setTimeout(identifyNextFrame, 1100);
    } else {
      stopContinuous();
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
    get("voice-stop").hidden = true;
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
    get("voice-stop").hidden = statusId !== "voice-status";
    const synthesize = api()?.synthesizeSpeech;
    if (typeof synthesize === "function") {
      if (statusId === "voice-status") status.textContent = "Preparando audio.";
      try {
        const blob = await synthesize({ text: message, language, signal });
        if (signal.aborted) return;
        if (!(blob instanceof Blob) || !blob.type.startsWith("audio/")) throw new Error("Invalid audio");
        const audio = get(statusId === "voice-status" ? "assist-audio" : "camera-audio");
        audioUrl = URL.createObjectURL(blob);
        activeAudio = audio;
        audio.src = audioUrl;
        audio.volume = 1;
        audio.muted = false;
        await audio.play();
        if (!signal.aborted) status.textContent = statusId === "voice-status" ? "Hablando." : "";
        return;
      } catch {
        // Sin audio de ElevenLabs o el navegador no lo dejó sonar: sigue con la voz del navegador, sin pedir nada más.
        if (signal.aborted) return;
        if (audioUrl) {
          URL.revokeObjectURL(audioUrl);
          audioUrl = undefined;
          activeAudio = undefined;
        }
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
    status.textContent = statusId === "voice-status" ? "Hablando." : "";
    window.speechSynthesis.speak(utterance);
  }

  function showView(view) {
    if (currentView === "orientacion" && view !== currentView) stopCamera();
    if (view !== currentView && playback) stopVoice();
    currentView = view;
    if (view === "orientacion" || view === "comunicar") precalentarVoz();
    if (view === "orientacion") {
      get("camera-service").textContent = !detectorAvailable()
        ? "El detector no está disponible en esta vista."
        : window.isSecureContext ? "Las imágenes se procesan en este teléfono." : "En esta conexión usa «Usar una foto»: la cámara en directo necesita HTTPS.";
      updateCameraControls();
    }
  }

  function bind() {
    get("camera-stop").addEventListener("click", () => stopCamera("Cámara apagada."));
    get("camera-detect").addEventListener("click", async () => {
      if (detection || continuous) return;
      if (await ensureCamera()) return detect();
    });
    get("camera-continuous").addEventListener("click", async () => {
      if (continuous) {
        stopContinuous();
        return;
      }
      if (get("camera-continuous").disabled || !(await ensureCamera()) || continuous) return;
      continuous = Symbol();
      updateCameraControls();
      return identifyNextFrame();
    });
    get("camera-photo").addEventListener("change", event => {
      const input = event.currentTarget;
      const [photo] = input.files;
      input.value = "";
      if (photo) return identifyImage(() => photo);
    });
    get("assist-camera").addEventListener("loadeddata", updateCameraControls);
    get("camera-live-voice").addEventListener("change", event => {
      if (!event.currentTarget.checked && playback) stopVoice();
    });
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
    get("assist-audio").addEventListener("ended", finishVoice);
    get("camera-audio").addEventListener("ended", finishVoice);
    window.addEventListener("pagehide", () => {
      if (camera || detection) stopCamera();
      if (playback) stopVoice();
    });
  }

  return { bind, showView };
})();
