// Pantalla de la guía. Con cámara: capturar → detectar → decidir → voz y pitido. Con un trayecto (?trayecto=):
// GPS → navegación → voz. Spec del trayecto: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md
import { leerTrayecto, type TrayectoGuardado } from "../trayecto/almacen";
import { crearTono, crearVoz, type ReproductorTono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { DetectorHibrido } from "./hibrido";
import { crearNavegacion, type Lectura } from "./navegacion";
import { crearGuia } from "./orientacion";
import { fuentePosicionNavegador, sinPermiso, type FuentePosicion } from "./posicion";
import { prepararSinConexion } from "./sinConexion";
import type { Cuadro, Detector } from "./tipos";

export type Camara = {
  abrir(video: HTMLVideoElement): Promise<void>;
  capturar(video: HTMLVideoElement): Promise<Cuadro>;
  mantenerPantalla(): Promise<() => void>;
  /** Detiene el stream de la cámara (se apaga el indicador). */
  cerrar(video: HTMLVideoElement): void;
};

export type DepsGuia = {
  detector: Detector;
  voz: Voz;
  tono: ReproductorTono;
  camara: Camara;
  /** Con trayecto, la guía sigue la ruta por GPS (la cámara se suma en otro ticket). */
  trayecto?: TrayectoGuardado | null;
  posicion?: FuentePosicion;
  /** Se pidió un trayecto (?trayecto=) que no está en este celular. */
  trayectoNoEncontrado?: boolean;
};

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";
export const TEXTO_INICIO_TRAYECTO =
  "Rovalia te acompaña por la ruta con el GPS. No reemplaza tu bastón ni tu perro guía. " +
  "Puedes llevar el celular guardado.";
export const AVISO_SIN_UBICACION = "Necesito tu ubicación para seguir el trayecto.";
export const AVISO_SIN_TRAYECTO = "No encontré el trayecto. Prepáralo en Trayectos.";

/** Cada cuánto la navegación revisa la señal y el ritmo, aunque no llegue una lectura. */
const PASO_NAV_MS = 250;

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo). */
const CADENCIA_MS = 250;

export const AVISO_FALLA = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
const FALLOS_PARA_AVISAR = 3;
const AVISO_FALLA_CADA_MS = 10_000;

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
  const trayecto = deps.trayecto ?? null;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = `
    <main class="guia">
      <h1>${trayecto ? "Guía del trayecto" : "Guía por cámara"}</h1>
      ${trayecto ? '<p class="resumen"></p>' : ""}
      <p class="aviso">${trayecto ? TEXTO_INICIO_TRAYECTO : TEXTO_INICIO}</p>
      <button type="button" class="principal"></button>
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const resumen = raiz.querySelector(".resumen") as HTMLElement | null;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;

  let guia: ReturnType<typeof crearGuia> | null = null;
  /** Cambia en cada inicio o pausa: un ciclo viejo se detiene al ver que no es el suyo. */
  let turno = 0;
  let activo = false;
  let soltarPantalla: (() => void) | null = null;
  let fallosSeguidos = 0;
  let ultimoAvisoFalla = -Infinity;
  // Trayecto.
  let nav: ReturnType<typeof crearNavegacion> | null = null;
  let detenerPosicion: (() => void) | null = null;
  let reloj: ReturnType<typeof setInterval> | null = null;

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

  function ponerBoton() {
    principal.textContent = trayecto
      ? activo ? "Pausar trayecto" : "Empezar trayecto"
      : activo ? "Pausar guía" : "Empezar guía";
  }

  /** Un paso de la navegación: con una lectura nueva, o sin ella (cada PASO_NAV_MS). */
  function pasoNav(lectura: Lectura | null) {
    if (!activo || !nav) return;
    const m = nav.decidir(lectura, performance.now());
    if (m.frase) {
      voz.decir(m.frase, false);
      mostrar(m.frase);
    }
  }

  async function empezarTrayecto(miTurno: number) {
    nav = crearNavegacion(trayecto!);
    // La frase de inicio llega con la primera lectura: una introducción hablada la dejaría sin decirse (no urgente, voz ocupada).
    mostrar(TEXTO_INICIO_TRAYECTO);
    mostrarEstado(
      voz.lang.toLowerCase().startsWith("es") ? "" : `No encontré una voz en español; usaré ${voz.voz}.`,
    );
    if (deps.posicion) {
      detenerPosicion = deps.posicion.vigilar(
        (l) => pasoNav(l),
        (e) => {
          if (sinPermiso(e) && turno === miTurno) anunciar(AVISO_SIN_UBICACION);
        },
        () => false,
      );
    } else {
      anunciar(AVISO_SIN_UBICACION);
    }
    reloj = setInterval(() => pasoNav(null), PASO_NAV_MS);
    // Wake Lock mientras el trayecto está activo.
    const soltar = await camara.mantenerPantalla();
    if (turno !== miTurno) {
      soltar();
      return;
    }
    soltarPantalla = soltar;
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
          voz.decir(m.frase, m.urgente);
          mostrar(m.frase);
        }
        fallosSeguidos = 0;
      } catch {
        // Un cuadro que falla (p. ej. el modelo local no cargó) no detiene la guía, pero no se calla.
        if (!activo || turno !== miTurno) break;
        guia?.silenciarTono();
        tono.actualizar(null); // sin detección no se sabe qué hay en el camino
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
    if (trayecto) {
      activo = true;
      ponerBoton();
      await empezarTrayecto(++turno);
      return;
    }
    tono.preparar(); // dentro del gesto del usuario: algunos navegadores solo dejan sonar desde ahí
    guia = crearGuia(); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    activo = true;
    const miTurno = ++turno;
    ponerBoton();
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    const sinTrayecto = deps.trayectoNoEncontrado ? ` ${AVISO_SIN_TRAYECTO}` : "";
    voz.decir(TEXTO_INICIO + sinTrayecto + avisoVoz, false);
    mostrar(TEXTO_INICIO);
    mostrarEstado((sinTrayecto + avisoVoz).trim());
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
    voz.callar();
    tono.detener();
    camara.cerrar(video);
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    soltarPantalla?.();
    soltarPantalla = null;
    ponerBoton();
  }

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado(trayecto ? "Trayecto en pausa." : "Guía en pausa.");
    } else {
      void empezar();
    }
  });

  if (resumen && trayecto) resumen.textContent = `Hacia ${trayecto.destinoNombre} · ${Math.round(trayecto.largoM)} m`;
  ponerBoton();
  return { anunciar, informar: mostrarEstado, pausar, empezar };
}

/**
 * Arranque de la página real. `?trayecto=<id>`: la guía sigue ese trayecto guardado por Cerca.
 * El modelo del celular es el detector (el servidor del notebook solo con ?servidor=, para desarrollo), voz, pitido y cámara. */
export function iniciar(raiz: HTMLElement): void {
  void iniciarConTrayecto(raiz);
}

async function iniciarConTrayecto(raiz: HTMLElement) {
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
  // La página, el código y el modelo quedan guardados: la próxima vez abre sin internet.
  // Solo en el build: en desarrollo, un service worker serviría archivos viejos.
  if (import.meta.env.PROD) {
    void prepararSinConexion(`${import.meta.env.BASE_URL}sw.js`, (texto) => pantalla?.informar(texto));
  }

  const id = new URLSearchParams(location.search).get("trayecto");
  const trayecto = id ? await leerTrayecto(id).catch(() => null) : null;

  pantalla = pantallaGuia(raiz, {
    detector,
    voz: crearVoz(),
    tono: crearTono(),
    camara: { abrir: abrirCamara, capturar, mantenerPantalla, cerrar: cerrarCamara },
    trayecto,
    posicion: fuentePosicionNavegador(),
    trayectoNoEncontrado: Boolean(id) && !trayecto,
  });
  if (id && !trayecto) pantalla.informar(AVISO_SIN_TRAYECTO);
}
