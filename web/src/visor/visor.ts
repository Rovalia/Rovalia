// Visor de video: solo la cámara, el modelo del celular y sus avisos. Sin trayecto, sin ruta de A a B, sin GPS, sin
// micrófono. Dibuja sobre el video lo que ve el modelo y dice lo que la guía diría (voz y pitido de proximidad).
// Parámetros: ?voz=navegador (la voz del navegador en vez de ElevenLabs) · ?pitido=no (sin el pitido) · ?cajas=no (sin
// dibujar las detecciones) · ?debug=si (bitácora en pantalla).
// Reúsa los módulos de la guía (cámara, detector, orientación, audio) y la voz del salón; no los cambia.
import { precalentarVoz, sintetizarVoz } from "../cerca/voz";
import { contextoPerezoso, crearTono, elegirVoz, sonidoWebAudio } from "../guia/audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "../guia/camara";
import { DetectorLocal } from "../guia/detectorLocal";
import { CAMINO_X, crearGuia } from "../guia/orientacion";
import type { Deteccion } from "../guia/tipos";
import { crearVoz, type AvisosEnunciado } from "../salon/voz";
import { crearSintesisNube, ESPERA_MAXIMA_MS } from "../salon/vozNube";
import { aLienzo, ajusteContain, COLORES, comoDecir, etiqueta, tipoDeteccion } from "./dibujo";

const parametros = new URLSearchParams(location.search);
const VOZ_NAVEGADOR = parametros.get("voz") === "navegador";
const PITIDO = parametros.get("pitido");
// Como en el salón: con la voz del navegador, el pitido la cortaba en el iPhone, así que ahí viene apagado.
const CON_PITIDO = PITIDO ? PITIDO !== "no" : !VOZ_NAVEGADOR;
const CON_CAJAS = parametros.get("cajas") !== "no";
const DEBUG = parametros.get("debug") === "si";

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo, como la guía). */
const CADENCIA_MS = 250;
/** Tras estos cuadros fallidos seguidos, la cámara se apaga y se avisa. */
const FALLOS_PARA_APAGAR = 5;

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";
const CAMARA_NO_FUNCIONA = "La cámara dejó de funcionar. Toca Empezar para volver a intentar.";
const SIN_MODELO = "No pude cargar el modelo de la cámara. Revisa la conexión y vuelve a intentar.";

const boton = document.querySelector<HTMLButtonElement>("#boton")!;
const frase = document.querySelector<HTMLElement>("#frase")!;
const estado = document.querySelector<HTMLElement>("#estado")!;
const video = document.querySelector<HTMLVideoElement>("#video")!;
const lienzo = document.querySelector<HTMLCanvasElement>("#cajas")!;
const bitacora = document.querySelector<HTMLElement>("#bitacora")!;
bitacora.hidden = !DEBUG;

const LINEAS_BITACORA = 10;
const lineas: string[] = [];
function registrar(evento: string) {
  if (!DEBUG) return;
  lineas.push(`${(performance.now() / 1000).toFixed(1).padStart(6)} ${evento}`);
  if (lineas.length > LINEAS_BITACORA) lineas.shift();
  bitacora.textContent = lineas.join("\n");
}

// Voz: la cola del salón (aguanta las rarezas de Safari) con ElevenLabs por Web Audio y la del navegador de respaldo.
let vozSistema: SpeechSynthesisVoice | null = null;
const elegir = () => (vozSistema = elegirVoz(speechSynthesis.getVoices()));
elegir();
speechSynthesis.addEventListener("voiceschanged", elegir);
function enunciadoNavegador(texto: string, avisos: AvisosEnunciado) {
  const u = new SpeechSynthesisUtterance(texto);
  if (vozSistema) u.voice = vozSistema;
  u.lang = vozSistema?.lang ?? "es-CL";
  u.rate = 1.05;
  u.onstart = () => avisos.empezar();
  u.onend = () => avisos.terminar();
  u.onerror = (e) => {
    registrar(`onerror ${e.error}`);
    avisos.fallar();
  };
  return u;
}
const mostrarFrase = (texto: string) => (frase.textContent = texto);
/** Un solo AudioContext para la voz de ElevenLabs y el pitido: así se mezclan en vez de cortarse. */
const contextoAudio = contextoPerezoso();
const nube = VOZ_NAVEGADOR
  ? null
  : crearSintesisNube({
      obtener: async (texto) => (await sintetizarVoz({ text: texto })).arrayBuffer(),
      contexto: contextoAudio,
      respaldo: { sintesis: speechSynthesis, crearEnunciado: enunciadoNavegador },
      registrar,
    });
const hablante = nube
  ? crearVoz(nube.sintesis, nube.crearEnunciado, mostrarFrase, undefined, registrar, ESPERA_MAXIMA_MS)
  : crearVoz(speechSynthesis, enunciadoNavegador, mostrarFrase, undefined, registrar);
/**
 * Una frase que no viene de la cámara (inicio, errores): corta lo anterior. Prescindible: si un aviso de la cámara la
 * corta, no se repite (sin ruta, repetir la bienvenida tras cada aviso tapaba lo que la cámara tenía que decir).
 */
const anunciar = (texto: string) => {
  nube?.precargar(texto);
  hablante.ruta(texto, { cortar: true, prescindible: true });
};

type ControlTono = Pick<ReturnType<typeof crearTono>, "preparar" | "actualizar" | "detener">;
const tono: ControlTono = CON_PITIDO
  ? crearTono(sonidoWebAudio(contextoAudio))
  : { preparar() {}, actualizar() {}, detener() {} };

// Estado del visor.
let activo = false;
/** Cambia en cada empezar o pausar: un ciclo de un turno anterior se detiene al verlo. */
let turno = 0;
let detector: DetectorLocal | null = null;
let soltarPantalla: (() => void) | null = null;
let ultimas: Deteccion[] = [];
const medidas = { cuadros: 0, msModelo: 0 };

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** El modelo se baja una sola vez (11 MB); se empieza a bajar al abrir la página, mientras hay red. */
let cargaModelo: Promise<DetectorLocal> | null = null;
function cargarModelo(): Promise<DetectorLocal> {
  if (!cargaModelo) {
    const base = import.meta.env.BASE_URL;
    cargaModelo = DetectorLocal.crear(`${base}modelos/guia.onnx`, `${base}modelos/clases.json`);
    cargaModelo.catch(() => (cargaModelo = null)); // un fallo de red se puede reintentar
  }
  return cargaModelo;
}

function ponerEstado() {
  const ms = medidas.cuadros ? Math.round(medidas.msModelo / medidas.cuadros) : 0;
  const modelo = detector ? detector.info.modelo : cargaModelo ? "cargando modelo…" : "modelo sin cargar";
  estado.textContent = activo
    ? `${modelo} · ${ultimas.length} detecciones · ${ms} ms por cuadro · voz ${nube ? "ElevenLabs" : "navegador"}${CON_PITIDO ? " · pitido" : ""}`
    : modelo;
}

/** Ajusta el lienzo al tamaño en pantalla del video y dibuja las cajas del último cuadro. */
function dibujar() {
  const rect = video.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (lienzo.width !== w || lienzo.height !== h) {
    lienzo.width = w;
    lienzo.height = h;
  }
  const ctx = lienzo.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  if (!activo || !CON_CAJAS) return;
  const a = ajusteContain(video.videoWidth, video.videoHeight, w, h);
  if (!a.escala) return;
  // La franja del camino: lo que entra ahí y está cerca hace pitar.
  ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
  ctx.fillRect(a.x0 + CAMINO_X[0] * a.ancho, a.y0, (CAMINO_X[1] - CAMINO_X[0]) * a.ancho, a.alto);
  const grosor = Math.max(2, 3 * dpr);
  const letra = Math.round(14 * dpr);
  ctx.font = `600 ${letra}px system-ui, sans-serif`;
  ctx.textBaseline = "top";
  for (const d of ultimas) {
    const [x, y, cw, ch] = aLienzo(d.caja, a);
    const color = COLORES[tipoDeteccion(d)];
    ctx.lineWidth = grosor;
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, cw, ch);
    const texto = etiqueta(d);
    const anchoTexto = ctx.measureText(texto).width + 8 * dpr;
    const altoTexto = letra + 6 * dpr;
    const ty = y >= altoTexto ? y - altoTexto : y;
    ctx.fillStyle = color;
    ctx.fillRect(x, ty, anchoTexto, altoTexto);
    ctx.fillStyle = "#111";
    ctx.fillText(texto, x + 4 * dpr, ty + 3 * dpr);
  }
}

/** La lógica de la guía; se crea de nuevo en cada inicio, para no arrastrar un "Pasaste" viejo. */
let guia = crearGuia();

/** Un cuadro ya detectado: lo dibuja, actualiza el pitido y dice lo que haga falta. */
function procesar(dets: Deteccion[]) {
  ultimas = dets;
  dibujar();
  const m = guia.decidir(dets, performance.now());
  tono.actualizar(m.tono);
  const como = comoDecir(m, hablante.ocupada());
  if (como === "urgente") hablante.urgente(m.frase!);
  else if (como === "ahora") {
    nube?.precargar(m.frase!);
    hablante.siguienteAhora(m.frase!);
  }
  if (como) registrar(`cámara${como === "urgente" ? " (urgente)" : ""}: ${m.frase}`);
}
// Para probar el dibujo y los avisos sin una cámara que vea algo (como `__salon`): solo en desarrollo.
if (import.meta.env.DEV) (window as unknown as { __visor?: unknown }).__visor = { procesar };

async function ciclo(miTurno: number, det: DetectorLocal) {
  guia = crearGuia();
  let fallos = 0;
  while (activo && turno === miTurno) {
    const inicio = performance.now();
    try {
      if (video.paused && video.srcObject) await video.play().catch(() => {});
      const cuadro = await capturar(video);
      const t0 = performance.now();
      const dets = await det.detectar(cuadro);
      if (!activo || turno !== miTurno) break;
      medidas.cuadros += 1;
      medidas.msModelo += performance.now() - t0;
      procesar(dets);
      fallos = 0;
    } catch (e) {
      if (!activo || turno !== miTurno) break;
      registrar(`cuadro falló: ${(e as Error)?.message ?? e}`);
      guia.silenciarTono();
      tono.actualizar(null); // sin detección no se sabe qué hay en el camino
      fallos += 1;
      if (fallos >= FALLOS_PARA_APAGAR) {
        pausar();
        anunciar(CAMARA_NO_FUNCIONA);
        break;
      }
    }
    ponerEstado();
    await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
  }
}

function mensajeDeErrorDeCamara(e: unknown): string {
  const nombre = (e as { name?: string } | null)?.name ?? "";
  if (nombre === "NotAllowedError" || nombre === "SecurityError") {
    return "Necesito permiso para usar la cámara. Actívalo en el navegador y vuelve a intentar.";
  }
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError") return "Este dispositivo no tiene cámara disponible.";
  if (nombre === "NotSupportedError") return "Este navegador no permite usar la cámara aquí. Ábrela con una dirección https.";
  return "No pude abrir la cámara. Vuelve a intentar.";
}

async function empezar() {
  activo = true;
  const miTurno = ++turno;
  boton.textContent = "Pausar";
  // Todo esto dentro del toque: el audio y la cámara solo se habilitan desde un gesto.
  tono.preparar();
  nube?.preparar();
  if (nube) precalentarVoz(); // la función `voz` recién despierta tarda: se despierta ya
  speechSynthesis.speak(new SpeechSynthesisUtterance("")); // el respaldo también, dentro del toque
  anunciar(TEXTO_INICIO);
  medidas.cuadros = 0;
  medidas.msModelo = 0;
  ponerEstado();
  try {
    const [, det] = await Promise.all([abrirCamara(video, () => activo && turno === miTurno), cargarModelo()]);
    if (!activo || turno !== miTurno) return;
    if (!detector && det.aviso) anunciar(det.aviso); // modelo de respaldo con menos clases: se dice una vez
    detector = det;
    soltarPantalla = await mantenerPantalla();
    if (!activo || turno !== miTurno) {
      soltarPantalla();
      soltarPantalla = null;
      return;
    }
    registrar(`empezó: ${det.info.modelo}`);
    void ciclo(miTurno, det);
  } catch (e) {
    if (turno !== miTurno) return;
    const sinCamara = !video.srcObject;
    pausar();
    anunciar(sinCamara ? mensajeDeErrorDeCamara(e) : SIN_MODELO);
  }
}

function pausar() {
  activo = false;
  turno += 1;
  boton.textContent = "Empezar";
  tono.detener();
  hablante.callar();
  cerrarCamara(video);
  soltarPantalla?.();
  soltarPantalla = null;
  ultimas = [];
  dibujar();
  ponerEstado();
}

boton.addEventListener("click", () => {
  if (activo) {
    pausar();
    mostrarFrase("Visor en pausa.");
  } else void empezar();
});
addEventListener("resize", dibujar);

void cargarModelo()
  .then((d) => {
    detector = d;
    ponerEstado();
  })
  .catch(() => ponerEstado());
ponerEstado();
