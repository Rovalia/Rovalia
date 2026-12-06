// Pantalla de la guía por cámara y ciclo principal: capturar → detectar → decidir → voz y tono.
import { crearTono, crearVoz, type Tono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { DetectorHibrido } from "./hibrido";
import { crearGuia } from "./orientacion";
import { OBJETIVOS, type Cuadro, type Detector, type Objetivo } from "./tipos";

export type Camara = {
  abrir(video: HTMLVideoElement): Promise<void>;
  capturar(video: HTMLVideoElement): Promise<Cuadro>;
  mantenerPantalla(): Promise<() => void>;
  /** Detiene el stream de la cámara (se apaga el indicador). */
  cerrar(video: HTMLVideoElement): void;
};

export type DepsGuia = { detector: Detector; voz: Voz; tono: Tono; camara: Camara };

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo). */
const CADENCIA_MS = 250;

export const AVISO_FALLA = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
const FALLOS_PARA_AVISAR = 3;
const AVISO_FALLA_CADA_MS = 10_000;

const NOMBRE: Record<Objetivo, string> = {
  puerta: "Puerta",
  escalera: "Escalera",
  ascensor: "Ascensor",
  banca: "Banca",
  salida: "Salida",
};

export function mensajeDeErrorDeCamara(e: unknown): string {
  const nombre = (e as { name?: string } | null)?.name ?? "";
  if (nombre === "NotAllowedError" || nombre === "SecurityError" || nombre === "PermissionDeniedError") {
    return "Necesito permiso para usar la cámara. Actívalo en el navegador y vuelve a intentar.";
  }
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError" || nombre === "DevicesNotFoundError") {
    return "Este dispositivo no tiene cámara disponible.";
  }
  if (nombre === "NotSupportedError") {
    return "Este navegador no permite usar la cámara en esta página. Ábrela con una dirección https.";
  }
  return "No pude abrir la cámara. Vuelve a intentar.";
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function pantallaGuia(raiz: HTMLElement, deps: DepsGuia) {
  const { detector, voz, tono, camara } = deps;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = `
    <main class="guia">
      <h1>Guía por cámara</h1>
      <p class="aviso">${TEXTO_INICIO}</p>
      <h2 id="titulo-objetivo">¿Qué buscas?</h2>
      <div class="objetivos" role="group" aria-labelledby="titulo-objetivo"></div>
      <button type="button" class="principal">Empezar guía</button>
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const grupo = raiz.querySelector(".objetivos") as HTMLElement;
  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;

  let objetivo: Objetivo | null = null;
  let guia: ReturnType<typeof crearGuia> | null = null;
  /** Cambia en cada inicio o pausa: un ciclo viejo se detiene al ver que no es el suyo. */
  let turno = 0;
  let activo = false;
  let soltarPantalla: (() => void) | null = null;
  let fallosSeguidos = 0;
  let ultimoAvisoFalla = -Infinity;

  const botones = OBJETIVOS.map((o) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = NOMBRE[o];
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => elegir(o));
    grupo.append(b);
    return [o, b] as const;
  });

  /** Frases de guía: las dice la voz; aquí solo se ven (no es región viva, para no oírlas dos veces). */
  function mostrar(frase: string) {
    fraseVisible.textContent = frase;
  }

  /** Estado y errores: van a la región aria-live. */
  function mostrarEstado(texto: string) {
    estado.textContent = texto;
  }

  /** Avisos del sistema (modo sin conexión, errores): se dicen cortando lo anterior y van a la región viva. */
  function anunciar(frase: string) {
    voz.decir(frase, true);
    mostrarEstado(frase);
  }

  function elegir(o: Objetivo) {
    objetivo = o;
    for (const [clave, b] of botones) b.setAttribute("aria-pressed", String(clave === o));
    guia = crearGuia(o);
  }

  function ponerBoton() {
    principal.textContent = activo ? "Pausar guía" : "Empezar guía";
  }

  async function ciclo(miTurno: number) {
    while (activo && turno === miTurno) {
      const inicio = performance.now();
      try {
        const cuadro = await camara.capturar(video);
        const dets = await detector.detectar(cuadro);
        if (!activo || turno !== miTurno || !guia) break;
        const m = guia.decidir(dets, performance.now());
        tono.actualizar(m.tono);
        if (m.frase) {
          voz.decir(m.frase, m.urgente ?? false);
          mostrar(m.frase);
        }
        fallosSeguidos = 0;
      } catch {
        // Un cuadro que falla (p. ej. el modelo local no cargó) no detiene la guía, pero no se calla.
        if (!activo || turno !== miTurno) break;
        tono.actualizar(null);
        fallosSeguidos++;
        const ahora = performance.now();
        if (fallosSeguidos >= FALLOS_PARA_AVISAR && ahora - ultimoAvisoFalla >= AVISO_FALLA_CADA_MS) {
          ultimoAvisoFalla = ahora;
          anunciar(AVISO_FALLA);
        }
      }
      await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
    }
  }

  async function empezar() {
    if (!objetivo) {
      anunciar("Elige primero qué buscas: puerta, escalera, ascensor, banca o salida.");
      return;
    }
    guia = crearGuia(objetivo); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    tono.preparar?.(); // dentro del gesto del usuario
    activo = true;
    const miTurno = ++turno;
    ponerBoton();
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    voz.decir(TEXTO_INICIO + avisoVoz, false);
    mostrar(TEXTO_INICIO);
    mostrarEstado(avisoVoz.trim());
    try {
      await camara.abrir(video);
    } catch (e) {
      if (turno === miTurno) {
        pausar();
        anunciar(mensajeDeErrorDeCamara(e));
      }
      return;
    }
    if (turno !== miTurno) return;
    soltarPantalla = await camara.mantenerPantalla();
    if (turno !== miTurno) {
      soltarPantalla();
      soltarPantalla = null;
      return;
    }
    void ciclo(miTurno);
  }

  function pausar() {
    activo = false;
    turno++;
    tono.detener();
    voz.callar();
    camara.cerrar(video);
    soltarPantalla?.();
    soltarPantalla = null;
    ponerBoton();
  }

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado("Guía en pausa.");
    } else {
      void empezar();
    }
  });

  return { anunciar, pausar, empezar };
}

/** Arranque de la página real: el modelo del celular es el detector (el servidor del notebook solo con ?servidor=, para desarrollo), voz, tono y cámara. */
export function iniciar(raiz: HTMLElement): void {
  const url = urlServidor(location, localStorage);
  const remoto = url ? new DetectorRemoto(url) : null;
  let pantalla: ReturnType<typeof pantallaGuia> | null = null;
  const avisar = (frase: string) => pantalla?.anunciar(frase);

  // El aviso del modelo limitado (DetectorLocal.aviso) lo dice el detector al usar el modelo del celular.
  const local = async () => {
    const base = import.meta.env.BASE_URL;
    return DetectorLocal.crear(`${base}modelos/guia.onnx`, `${base}modelos/clases.json`);
  };

  const detector = new DetectorHibrido(remoto, local, avisar);
  // El modelo del celular se descarga ya, mientras hay red: debe servir aunque se corte el wifi.
  void detector.precargar();

  pantalla = pantallaGuia(raiz, {
    detector,
    voz: crearVoz(),
    tono: crearTono(),
    camara: { abrir: abrirCamara, capturar, mantenerPantalla, cerrar: cerrarCamara },
  });
}
