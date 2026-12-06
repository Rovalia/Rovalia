// Pantalla de la guía y sus dos ciclos: la cámara (capturar → detectar → decidir → voz y pitido) y, con un
// trayecto, el GPS (lectura → navegación → voz). Casi toda la pantalla es un botón "Hablar con la guía": con un toque
// doble, la guía escucha un pedido hablado (cuánto falta, repite, pausa, sigue, llévame a…).
// Spec del trayecto: docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md
// Spec de la voz: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md
import type { Perfil } from "../cerca/backend";
import type { Coordenada } from "../cerca/textos";
import { guardarTrayecto, leerTrayecto, leerUltimoPerfil, rutaConRecorrido, trayectoDesdeRuta, type TrayectoGuardado } from "../trayecto/almacen";
import { atenderPedido, type EstadoPedido } from "./atender";
import { crearTono, crearVoz, vozConMemoria, type ReproductorTono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import {
  buscarDestino, FRASE_SIN_CONEXION_BUSQUEDA, FRASE_YA_BUSCANDO, fraseTrayectoListo, posicionDelNavegador, RECIENTE_MS,
  type ResultadoDestino,
} from "./destinos";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { crearDobleToque } from "./dobleToque";
import { sensorGolpes, type SensorGolpes } from "./golpecitos";
import { crearEscucha, fraseDeErrorEscucha, type Escucha, type ResultadoEscucha } from "./escucha";
import { AVISO_CAMARA_SIN_FUNCIONAR, AVISO_FALLA, queHacerAnteFalla } from "./fallaCamara";
import { DetectorHibrido } from "./hibrido";
import { crearNavegacion, largoDelTrayecto, PRECISION_MAX_M, textoResumen, type Lectura } from "./navegacion";
import { crearGuia } from "./orientacion";
import { entenderPedido, type LugarPedido, type Pedido } from "./pedidos";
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
  /** Reconocimiento de voz para los pedidos hablados; sin él, el toque doble no hace nada. */
  escucha?: Escucha;
  /** Busca el lugar pedido y arma un trayecto. `reciente`: la última lectura buena del GPS (< 30 s), si hay. */
  buscarDestino?: (lugar: LugarPedido, ctx: { reciente: Coordenada | null; perfil: Perfil }) => Promise<ResultadoDestino>;
  /** El último perfil usado en Cerca (por defecto, el de localStorage). */
  ultimoPerfil?: () => Perfil;
  vibrar?: (ms: number) => void;
  /** Dos golpecitos en la parte de atrás del celular (acelerómetro) piden escuchar, sin mirar la pantalla. */
  golpes?: SensorGolpes;
};

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante. " +
  "Con dos golpecitos en la parte de atrás del celular puedes pedirle algo a la guía.";
export const TEXTO_INICIO_TRAYECTO =
  "Rovalia te acompaña por la ruta con el GPS. No reemplaza tu bastón ni tu perro guía. " +
  "Puedes llevar el celular guardado. Enciende la cámara para que te avise de los obstáculos. " +
  "Con dos golpecitos en la parte de atrás del celular puedes pedirle algo a la guía.";
export const AVISO_SIN_UBICACION = "Necesito tu ubicación para seguir el trayecto.";
export const AVISO_SIN_TRAYECTO = "No encontré el trayecto. Prepáralo en Trayectos.";
export const AVISO_SIN_GOLPES =
  "Sin permiso para el sensor de movimiento, los golpecitos no funcionan. Se puede dar en los ajustes del navegador.";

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
  const { detector, tono, camara } = deps;
  /** La voz recuerda la última frase dicha: "repite" la vuelve a decir, venga de donde venga. */
  const voz = vozConMemoria(deps.voz);
  /** Un trayecto puede llegar después, pedido por voz (ponerTrayecto). */
  let trayecto = deps.trayecto ?? null;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = `
    <main class="guia">
      <h1></h1>
      <p class="resumen" hidden></p>
      <p class="aviso"></p>
      <button type="button" class="hablar" aria-label="Hablar con la guía"><span class="frase" aria-hidden="true"></span></button>
      <div class="controles">
        <button type="button" class="principal"></button>
        <button type="button" class="boton-camara" hidden></button>
      </div>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const titulo = raiz.querySelector("h1") as HTMLElement;
  const avisoInicio = raiz.querySelector(".aviso") as HTMLElement;
  const hablar = raiz.querySelector(".hablar") as HTMLButtonElement;
  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const botonCamara = raiz.querySelector(".boton-camara") as HTMLButtonElement;
  const resumen = raiz.querySelector(".resumen") as HTMLElement;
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
  let ultimaLecturaEn = -Infinity;
  /** Lo que faltaba al pausar: "cuánto falta" en pausa. */
  let restantePausa: number | null = null;
  let recalculando = false;
  let ultimoRecalculo = -Infinity;
  /** Ya se dijo "Llegaste…": sin GPS ni reloj; la cámara, si está encendida, sigue. */
  let terminado = false;

  // Pedidos hablados.
  let escuchando = false;
  let buscando = false;
  /** "Sin permiso para el sensor de movimiento…" se dice una vez por página. */
  let avisoSinGolpesDicho = false;
  /** Un aviso que llegó mientras escuchaba, sin reparto: se muestra en el estado al terminar de escuchar. */
  let avisoEnEspera: string | null = null;

  /** Frases de guía: las dice la voz; aquí solo se ven (no es región viva, para no oírlas dos veces). */
  function mostrar(frase: string) {
    fraseVisible.textContent = frase;
  }

  /** Estado y errores: van a la región aria-live. */
  function mostrarEstado(texto: string) {
    estado.textContent = texto;
  }

  /**
   * Avisos del sistema (modo sin conexión, errores): se dicen cortando lo anterior y van a la región viva. Mientras
   * escucha no se habla encima del micrófono: con el reparto, el aviso espera su turno ahí; sin él, se muestra en el
   * estado al terminar de escuchar (los avisos de la cámara que falla se repiten igual).
   */
  function anunciar(frase: string) {
    if (escuchando) {
      if (!reparto) {
        avisoEnEspera = frase;
        return;
      }
      reparto.sistema(frase);
      return mostrarEstado(frase);
    }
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

  /** Título, texto de inicio, resumen y botón de cámara: dependen de si hay un trayecto. */
  function ponerModo() {
    titulo.textContent = trayecto ? "Guía del trayecto" : "Guía por cámara";
    avisoInicio.textContent = trayecto ? TEXTO_INICIO_TRAYECTO : TEXTO_INICIO;
    resumen.hidden = !trayecto;
    botonCamara.hidden = !trayecto;
    if (trayecto) resumen.textContent = textoResumen(trayecto);
  }

  function ponerBotones() {
    principal.textContent = trayecto
      ? activo ? "Pausar trayecto" : "Empezar trayecto"
      : activo ? "Pausar guía" : "Empezar guía";
    botonCamara.disabled = !activo;
    botonCamara.textContent = camaraActiva ? "Apagar cámara" : "Encender cámara";
  }

  /** Frases de la cámara: con trayecto comparten la voz con la navegación. */
  function decirCamara(frase: string, urgente: boolean) {
    if (reparto) {
      const dicha = reparto.camara(frase, urgente, performance.now());
      if (dicha) mostrar(dicha);
    } else {
      if (escuchando && !urgente) return; // mientras escucha, la voz está ocupada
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
        tono.actualizar(escuchando ? null : m.tono); // el pitido se pausa mientras escucha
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
    if (trayecto) void pedirPermisoBrujula(); // iOS: también dentro del gesto
    guia = crearGuia(); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    camaraActiva = true;
    const miCamara = ++turnoCamara;
    ponerBotones();
    try {
      await camara.abrir(video, () => activo && turno === miTurno && turnoCamara === miCamara);
    } catch (e) {
      if (turno !== miTurno || turnoCamara !== miCamara) return;
      if (trayecto) apagarCamara();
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
    detenerNav();
    if (!camaraActiva) soltarWakeLock();
  }

  /** El GPS y la navegación del trayecto: al empezar, o con un trayecto que llega por voz. */
  function arrancarNav(miTurno: number, opciones: { sinInicio?: boolean } = {}) {
    if (!trayecto) return;
    detenerNav(); // nunca dos GPS ni dos relojes
    reparto = crearReparto(voz, () => nav?.pendiente() ?? false);
    reparto.escuchando(escuchando);
    nav = crearNavegacion(trayecto, opciones);
    restantePausa = null;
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
  }

  function detenerNav() {
    detenerPosicion?.();
    detenerPosicion = null;
    if (reloj) clearInterval(reloj);
    reloj = null;
    nav = null;
    reparto = null;
  }

  /** Un paso de la navegación: con una lectura nueva, o sin ella (cada PASO_NAV_MS). */
  function pasoNav(lectura: Lectura | null) {
    if (!activo || !nav || !reparto) return;
    const ahora = performance.now();
    // Solo una lectura buena sirve de origen para una ruta nueva.
    if (lectura && lectura.precisionM <= PRECISION_MAX_M) {
      ultimaLectura = lectura;
      ultimaLecturaEn = ahora;
    }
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
        ponerModo();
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
    // iOS: el permiso del sensor de movimiento, también dentro del gesto. Sin él los golpecitos no hacen nada: se dice.
    void deps.golpes?.pedirPermiso().then((hay) => {
      if (!hay && !avisoSinGolpesDicho) {
        avisoSinGolpesDicho = true;
        avisar(AVISO_SIN_GOLPES);
      }
    });
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    ponerBotones();

    if (trayecto) {
      voz.decir(TEXTO_INICIO_TRAYECTO + avisoVoz, false);
      mostrar(TEXTO_INICIO_TRAYECTO);
      mostrarEstado(avisoVoz.trim());
      arrancarNav(miTurno);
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
    restantePausa = terminado ? null : nav?.restanteM() ?? restantePausa;
    apagarCamara();
    detenerNav();
    voz.callar();
    soltarWakeLock();
    ponerBotones();
  }

  /**
   * Un trayecto que llega por voz: reemplaza al actual y se sigue sin repetir el inicio (spec voz §6). Si la guía
   * estaba en pausa, la empieza (el toque doble fue el gesto); la cámara queda como estaba. `empezarSiEnPausa` false:
   * queda puesto pero en pausa ("Empezar trayecto" lo sigue).
   */
  function ponerTrayecto(t: TrayectoGuardado, empezarSiEnPausa = true) {
    detenerNav();
    trayecto = t;
    terminado = false;
    restantePausa = null;
    ponerModo();
    if (!activo) {
      if (!empezarSiEnPausa) {
        ponerBotones();
        return;
      }
      activo = true;
      turno++;
      tono.preparar();
    }
    const miTurno = turno;
    arrancarNav(miTurno, { sinInicio: true });
    ponerBotones();
    void retenerPantalla(miTurno);
  }

  /** La respuesta a un pedido hablado: es urgente, corta lo que haya. `recordar`: si "repite" la puede repetir. */
  function responder(frase: string, recordar = true) {
    (recordar ? voz : deps.voz).decir(frase, true);
    mostrar(frase);
  }

  /** Lo que falta para "cuánto falta": 0 si ya llegó ("Llegaste a …"), aunque ya se haya terminado. */
  function restanteParaPedido(): number | null {
    if (!trayecto) return null;
    if (terminado || nav?.estado().llegada) return 0;
    return nav ? nav.restanteM() : restantePausa ?? largoDelTrayecto(trayecto);
  }

  function estadoPedido(): EstadoPedido {
    return {
      activo,
      restanteM: restanteParaPedido(),
      destino: trayecto?.destinoNombre ?? null,
      ultimaFrase: voz.ultimaFrase(),
      enLinea: (deps.enLinea ?? (() => navigator.onLine))(),
    };
  }

  async function buscar(lugar: LugarPedido) {
    if (!deps.buscarDestino) return;
    buscando = true;
    /** Si la guía se pausa (o se pausa y se reanuda) mientras busca, el trayecto no la vuelve a empezar solo. */
    const turnoAlPedir = turno;
    /** Si la persona volvió a abrir el micrófono mientras buscaba, gana el resultado: puede volver a pedir. */
    const decirResultado = (frase: string) => {
      if (escuchando) deps.escucha?.cancelar();
      responder(frase);
    };
    try {
      const reciente = ultimaLectura && performance.now() - ultimaLecturaEn < RECIENTE_MS ? ultimaLectura.punto : null;
      // El perfil que eligió la persona, nunca el del trayecto: el de un lugar de pausa es neuro (lo decide el backend).
      const perfil = (deps.ultimoPerfil ?? leerUltimoPerfil)();
      const r = await deps.buscarDestino(lugar, { reciente, perfil });
      if (r.trayecto) {
        ponerTrayecto(r.trayecto, turno === turnoAlPedir);
        // Se pausó mientras buscaba: el trayecto queda listo, sin "Te llevo a …".
        if (!activo) return decirResultado(fraseTrayectoListo(r.trayecto.destinoNombre, largoDelTrayecto(r.trayecto)));
      }
      decirResultado(r.frase);
    } catch {
      decirResultado(FRASE_SIN_CONEXION_BUSQUEDA);
    } finally {
      buscando = false;
    }
  }

  function atender(pedido: Pedido) {
    const { decir, accion } = atenderPedido(pedido, estadoPedido());
    if (accion === "pausar") {
      pausar(); // calla la voz: "Guía en pausa." se dice después
    } else if (accion === "seguir") {
      void empezar(); // empezar dice su inicio
    } else if (accion) {
      if (buscando) return responder(FRASE_YA_BUSCANDO, false);
      if (decir) responder(decir, false); // "Buscando…" no se recuerda
      void buscar(accion.buscar);
      return;
    }
    // "No entendí…" no se recuerda: "repite" dice lo último que la guía dijo de verdad.
    if (decir) responder(decir, pedido.tipo !== "no_entendi");
  }

  /** Toque doble: escucha un pedido. Otro toque doble mientras escucha lo cancela, sin decir nada. */
  async function escuchar() {
    const escucha = deps.escucha;
    if (!escucha) return;
    if (escuchando) {
      escucha.cancelar();
      return;
    }
    escuchando = true;
    reparto?.escuchando(true);
    voz.callar();
    tono.detener();
    tono.preparar(); // dentro del gesto
    void deps.golpes?.pedirPermiso(); // si vino de un toque en pantalla (iOS); ya concedido, no hace nada
    (deps.vibrar ?? ((ms: number) => navigator.vibrate?.(ms)))(60);
    tono.avisoEscucha();
    let r: ResultadoEscucha;
    try {
      r = await escucha.escuchar();
    } catch {
      r = { error: "otro" };
    } finally {
      escuchando = false;
      reparto?.escuchando(false);
    }
    if ("error" in r) {
      const frase = fraseDeErrorEscucha(r.error);
      if (frase) responder(frase, false);
    } else {
      atender(entenderPedido(r.textos));
    }
    // El aviso que llegó mientras escuchaba (sin reparto), después de la respuesta.
    if (avisoEnEspera !== null) {
      mostrarEstado(avisoEnEspera);
      avisoEnEspera = null;
    }
  }

  // Toque doble con el dedo (pointerup) o el click que manda el lector de pantalla o el teclado (sin dedo).
  const toques = crearDobleToque();
  hablar.addEventListener("pointerdown", (e) => toques.abajo(e.timeStamp));
  hablar.addEventListener("pointerup", (e) => {
    if (toques.arriba(e.timeStamp, e.clientX, e.clientY)) void escuchar();
  });
  hablar.addEventListener("click", (e) => {
    if (toques.click(e.timeStamp, e.detail)) void escuchar();
  });

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado(trayecto ? "Trayecto en pausa." : "Guía en pausa.");
    } else {
      void empezar();
    }
  });

  botonCamara.addEventListener("click", () => {
    if (!activo) return;
    if (camaraActiva) {
      apagarCamara();
      mostrarEstado("Cámara apagada.");
    } else {
      void encenderCamara(turno);
    }
  });

  // Dos golpecitos en la parte de atrás: lo mismo que el toque doble, con el celular pegado al pecho.
  deps.golpes?.vigilar(() => void escuchar());

  ponerModo();
  ponerBotones();
  return { anunciar: avisar, informar: mostrarEstado, pausar, empezar, ponerTrayecto, escuchar };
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
    escucha: crearEscucha(),
    golpes: sensorGolpes(),
    buscarDestino: (lugar, { reciente, perfil }) =>
      buscarDestino(lugar, perfil, {
        posicion: () => (reciente ? Promise.resolve(reciente) : posicionDelNavegador()),
        backend: () => import("../cerca/backend"),
        guardar: (t) => guardarTrayecto(t),
      }),
  });
  if (id && !trayecto) pantalla.informar(AVISO_SIN_TRAYECTO);
}
