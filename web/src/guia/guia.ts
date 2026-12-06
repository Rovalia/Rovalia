// Pantalla de la guía y sus dos ciclos: la cámara (capturar → detectar → decidir → voz y pitido) y, con un
// trayecto, el GPS (lectura → navegación → voz). Spec del trayecto: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md
import type { Perfil } from "../cerca/backend";
import type { Coordenada } from "../cerca/textos";
import { guardarTrayecto, leerTrayecto, rutaConRecorrido, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { crearTono, crearVoz, type ReproductorTono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { AVISO_CAMARA_SIN_FUNCIONAR, AVISO_FALLA, queHacerAnteFalla } from "./fallaCamara";
import { DetectorHibrido } from "./hibrido";
import { crearNavegacion, PRECISION_MAX_M, textoResumen, type Lectura } from "./navegacion";
import { crearGuia } from "./orientacion";
import { fuentePosicionNavegador, pedirPermisoBrujula, sinPermiso, type FuentePosicion } from "./posicion";
import { aplicarRutaNueva, debeRecalcular } from "./recalculo";
import { crearReparto, type Reparto } from "./reparto";
import { prepararSinConexion } from "./sinConexion";
import type { Cuadro, Detector } from "./tipos";

export type Camara = {
  /** `vigente`: si deja de serlo mientras se pide la cámara, el stream se cierra y no se conecta. */
  abrir(video: HTMLVideoElement, vigente: () => boolean): Promise<void>;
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
  /** Con trayecto, la guía sigue la ruta por GPS y la cámara es opcional. */
  trayecto?: TrayectoGuardado | null;
  posicion?: FuentePosicion;
  /** Una ruta nueva desde `desde` hasta el mismo destino; null si no se pudo. */
  recalcular?: (desde: Coordenada, t: TrayectoGuardado) => Promise<TrayectoGuardado | null>;
  enLinea?: () => boolean;
  /** Se pidió un trayecto (?trayecto=) que no está en este celular. */
  trayectoNoEncontrado?: boolean;
};

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";
export const TEXTO_INICIO_TRAYECTO =
  "Rovalia te acompaña por la ruta con el GPS. No reemplaza tu bastón ni tu perro guía. " +
  "Puedes llevar el celular guardado. Enciende la cámara para que te avise de los obstáculos.";
export const AVISO_SIN_UBICACION = "Necesito tu ubicación para seguir el trayecto.";
export const AVISO_SIN_TRAYECTO = "No encontré el trayecto. Prepáralo en Trayectos.";

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo). */
const CADENCIA_MS = 250;
/** Cada cuánto la navegación revisa la señal y el ritmo, aunque no llegue una lectura. */
const PASO_NAV_MS = 250;

export { AVISO_FALLA };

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
  let trayecto = deps.trayecto ?? null;
  const conTrayecto = trayecto !== null;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = `
    <main class="guia">
      <h1>${conTrayecto ? "Guía del trayecto" : "Guía por cámara"}</h1>
      ${conTrayecto ? '<p class="resumen"></p>' : ""}
      <p class="aviso">${conTrayecto ? TEXTO_INICIO_TRAYECTO : TEXTO_INICIO}</p>
      <button type="button" class="principal"></button>
      ${conTrayecto ? '<button type="button" class="boton-camara"></button>' : ""}
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement | null;
  const resumen = raiz.querySelector(".resumen") as HTMLElement | null;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;

  /** Cambia en cada inicio o pausa de la guía: lo que quedó en vuelo de antes se detiene al verlo. */
  let turno = 0;
  let activo = false;
  let soltarPantalla: (() => void) | null = null;

  // Cámara.
  let guia: ReturnType<typeof crearGuia> | null = null;
  let turnoCamara = 0;
  let camaraActiva = false;
  let fallosSeguidos = 0;
  let ultimoAvisoFalla = -Infinity;

  // Trayecto.
  let nav: ReturnType<typeof crearNavegacion> | null = null;
  let reparto: Reparto | null = null;
  let detenerPosicion: (() => void) | null = null;
  let reloj: ReturnType<typeof setInterval> | null = null;
  let ultimaLectura: Lectura | null = null;
  let recalculando = false;
  let ultimoRecalculo = -Infinity;
  /** Ya se dijo "Llegaste…": sin GPS ni reloj; la cámara, si está encendida, sigue. */
  let terminado = false;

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

  /**
   * Avisos del sistema que no responden a un gesto (detector, cámara que falla). Con la navegación en curso pasan por
   * el reparto: no cortan un giro a media frase y no se pierden. Sin ella, como siempre: cortan y se dicen al tiro.
   */
  function avisar(frase: string) {
    if (!reparto) return anunciar(frase);
    reparto.sistema(frase);
    mostrarEstado(frase);
  }

  function ponerResumen() {
    if (resumen && trayecto) resumen.textContent = textoResumen(trayecto);
  }

  function ponerBotones() {
    principal.textContent = conTrayecto
      ? activo ? "Pausar trayecto" : "Empezar trayecto"
      : activo ? "Pausar guía" : "Empezar guía";
    if (botonCamara) {
      botonCamara.disabled = !activo;
      botonCamara.textContent = camaraActiva ? "Apagar cámara" : "Encender cámara";
    }
  }

  /** Frases de la cámara: con trayecto comparten la voz con la navegación. */
  function decirCamara(frase: string, urgente: boolean) {
    if (reparto) {
      const dicha = reparto.camara(frase, urgente, performance.now());
      if (dicha) mostrar(dicha);
    } else {
      voz.decir(frase, urgente);
      mostrar(frase);
    }
  }

  async function ciclo(miTurno: number) {
    while (camaraActiva && turnoCamara === miTurno) {
      const inicio = performance.now();
      try {
        const cuadro = await camara.capturar(video);
        const dets = await detector.detectar(cuadro);
        if (!camaraActiva || turnoCamara !== miTurno || !guia) break;
        const m = guia.decidir(dets, performance.now());
        tono.actualizar(m.tono);
        if (m.frase) decirCamara(m.frase, m.urgente);
        fallosSeguidos = 0;
      } catch {
        // Un cuadro que falla (p. ej. el modelo local no cargó) no detiene la guía, pero no se calla.
        if (!camaraActiva || turnoCamara !== miTurno) break;
        guia?.silenciarTono();
        tono.actualizar(null); // sin detección no se sabe qué hay en el camino
        fallosSeguidos++;
        const ahora = performance.now();
        const que = queHacerAnteFalla({ conRuta: reparto !== null, fallosSeguidos, ahora, ultimoAviso: ultimoAvisoFalla });
        if (que === "avisar") {
          ultimoAvisoFalla = ahora;
          anunciar(AVISO_FALLA);
        } else if (que === "apagar") {
          // Con la ruta, la guía sigue por GPS: se apaga la cámara y se dice una vez, sin cortar la navegación.
          fallosSeguidos = 0;
          apagarCamara();
          avisar(AVISO_CAMARA_SIN_FUNCIONAR);
          break;
        }
      }
      await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
    }
  }

  /** Mantiene la pantalla encendida mientras la guía de este turno siga activa. */
  async function retenerPantalla(miTurno: number) {
    if (soltarPantalla) return;
    const soltar = await camara.mantenerPantalla();
    if (turno !== miTurno || soltarPantalla || (terminado && !camaraActiva)) {
      soltar();
      return;
    }
    soltarPantalla = soltar;
  }

  async function encenderCamara(miTurno: number) {
    tono.preparar(); // dentro del gesto del usuario: algunos navegadores solo dejan sonar desde ahí
    if (conTrayecto) void pedirPermisoBrujula(); // iOS: también dentro del gesto
    guia = crearGuia(); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    camaraActiva = true;
    const miCamara = ++turnoCamara;
    ponerBotones();
    try {
      await camara.abrir(video, () => activo && turno === miTurno && turnoCamara === miCamara);
    } catch (e) {
      if (turno !== miTurno || turnoCamara !== miCamara) return;
      if (conTrayecto) apagarCamara();
      else pausar(); // sin trayecto, sin cámara no hay guía
      anunciar(mensajeDeErrorDeCamara(e));
      return;
    }
    if (turno !== miTurno || turnoCamara !== miCamara) return;
    await retenerPantalla(miTurno);
    if (turno !== miTurno || turnoCamara !== miCamara) return;
    void ciclo(miCamara);
  }

  function apagarCamara() {
    camaraActiva = false;
    turnoCamara++;
    tono.detener();
    camara.cerrar(video);
    // Terminado el trayecto, la pantalla seguía encendida solo por la cámara.
    if (terminado) soltarWakeLock();
    ponerBotones();
  }

  function soltarWakeLock() {
    soltarPantalla?.();
    soltarPantalla = null;
  }

  /**
   * Después de decir "Llegaste…": se apagan el GPS y el reloj de la navegación, y se suelta el Wake Lock (si la
   * cámara está encendida, se mantiene mientras siga: sin pantalla, la cámara se detiene). La cámara, si está
   * encendida, sigue y habla como en la guía sola. "Pausar trayecto" y "Empezar trayecto" siguen funcionando.
   */
  function terminar() {
    terminado = true;
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    reparto = null;
    if (!camaraActiva) soltarWakeLock();
  }

  /** Un paso de la navegación: con una lectura nueva, o sin ella (cada PASO_NAV_MS). */
  function pasoNav(lectura: Lectura | null) {
    if (!activo || !nav || !reparto) return;
    const ahora = performance.now();
    // Solo una lectura buena sirve de origen para una ruta nueva.
    if (lectura && lectura.precisionM <= PRECISION_MAX_M) ultimaLectura = lectura;
    // La navegación suelta una frase solo si la voz puede tomarla; si no, la guarda y la arma más tarde.
    const m = nav.decidir(lectura, ahora, reparto.libre(ahora));
    const dicha = m.frase ? reparto.navegacion(m.frase, ahora) : reparto.avanzar(ahora);
    if (dicha) mostrar(dicha);
    if (nav.llegadaDicha()) {
      // Se termina cuando la voz terminó de decirlo (y los avisos que esperaban).
      if (!voz.hablando && !reparto.pendiente()) terminar();
      return;
    }
    const enLinea = deps.enLinea ?? (() => navigator.onLine);
    const { senalPerdida } = nav.estado();
    if (
      deps.recalcular &&
      debeRecalcular({ alejadaDesde: m.alejadaDesde, ahora, ultimoIntento: ultimoRecalculo, enCurso: recalculando, enLinea: enLinea(), senalPerdida })
    ) {
      void recalcular(ahora);
    }
  }

  async function recalcular(ahora: number) {
    const pedir = deps.recalcular;
    const navAntes = nav;
    if (!pedir || !trayecto || !ultimaLectura || !navAntes) return;
    recalculando = true;
    ultimoRecalculo = ahora;
    try {
      const nuevo = await pedir(ultimaLectura.punto, trayecto);
      // Si mientras tanto se pausó, volvió a la ruta o llegó, la ruta nueva se ignora.
      const ahoraNav = nav ? { navAhora: nav, ...nav.estado() } : { navAhora: null, alejadaDesde: null, llegada: false };
      if (nuevo && activo && aplicarRutaNueva({ navAntes, ...ahoraNav })) {
        trayecto = nuevo;
        nav = crearNavegacion(nuevo, { nueva: true });
        ponerResumen();
      }
    } finally {
      recalculando = false;
    }
  }

  async function empezar() {
    activo = true;
    terminado = false;
    const miTurno = ++turno;
    tono.preparar(); // dentro del gesto del usuario
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    ponerBotones();

    if (trayecto) {
      reparto = crearReparto(voz, () => nav?.pendiente() ?? false);
      nav = crearNavegacion(trayecto);
      voz.decir(TEXTO_INICIO_TRAYECTO + avisoVoz, false);
      mostrar(TEXTO_INICIO_TRAYECTO);
      mostrarEstado(avisoVoz.trim());
      if (deps.posicion) {
        detenerPosicion = deps.posicion.vigilar(
          (l) => pasoNav(l),
          (e) => {
            if (sinPermiso(e) && turno === miTurno) anunciar(AVISO_SIN_UBICACION);
          },
          () => camaraActiva,
        );
      } else {
        anunciar(AVISO_SIN_UBICACION);
      }
      reloj = setInterval(() => pasoNav(null), PASO_NAV_MS);
      await retenerPantalla(miTurno);
      return;
    }

    const sinTrayecto = deps.trayectoNoEncontrado ? ` ${AVISO_SIN_TRAYECTO}` : "";
    voz.decir(TEXTO_INICIO + sinTrayecto + avisoVoz, false);
    mostrar(TEXTO_INICIO);
    mostrarEstado((sinTrayecto + avisoVoz).trim());
    await encenderCamara(miTurno);
  }

  function pausar() {
    activo = false;
    turno++;
    apagarCamara();
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    reparto = null;
    voz.callar();
    soltarWakeLock();
    ponerBotones();
  }

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado(conTrayecto ? "Trayecto en pausa." : "Guía en pausa.");
    } else {
      void empezar();
    }
  });

  botonCamara?.addEventListener("click", () => {
    if (!activo) return;
    if (camaraActiva) {
      apagarCamara();
      mostrarEstado("Cámara apagada.");
    } else {
      void encenderCamara(turno);
    }
  });

  ponerResumen();
  ponerBotones();
  return { anunciar: avisar, informar: mostrarEstado, pausar, empezar };
}

/** Pide una ruta nueva a Rovalia (Supabase), con 10 s de tiempo máximo. El backend se carga solo si hace falta. */
async function recalcularRuta(desde: Coordenada, t: TrayectoGuardado): Promise<TrayectoGuardado | null> {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 10_000);
  try {
    const { ruta } = await import("../cerca/backend");
    const r = await ruta(desde, t.destino, t.perfil as Perfil, control.signal);
    if (!rutaConRecorrido(r)) return null; // sin tramos: se sigue con la ruta guardada
    const lugares = { origen: desde, origenNombre: "Mi ubicación", destino: t.destino, destinoNombre: t.destinoNombre };
    const nuevo = trayectoDesdeRuta(r, lugares, Date.now(), t.id);
    await guardarTrayecto(nuevo).catch(() => {});
    return nuevo;
  } catch {
    return null;
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * Arranque de la página real. `?trayecto=<id>`: la guía sigue ese trayecto guardado por Cerca.
 * El modelo del celular es el detector (el servidor del notebook solo con ?servidor=, para desarrollo).
 */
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
    recalcular: recalcularRuta,
    trayectoNoEncontrado: Boolean(id) && !trayecto,
  });
  if (id && !trayecto) pantalla.informar(AVISO_SIN_TRAYECTO);
}
