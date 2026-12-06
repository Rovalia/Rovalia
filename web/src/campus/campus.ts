// Demo exterior en el campus UDD: el visor del salón (dos golpecitos para hablar, pasos, cámara), guiado con GPS.
// Copia de src/salon/salon.ts: la ruta viene de `ruta` (Supabase) desde la posición del GPS y el GPS corrige el avance.
// Demo del salón (una sola vez, en la hackathon): de un punto fijo a varios destinos, con pasos y rumbo sobre la ruta,
// y la cámara siempre encendida para avisar obstáculos.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md. No toca la guía: solo importa sus módulos.
// Parámetros: ?desde=R1 (o un puesto) · ?perfil=normal|neuro|silla|mayor|ciego · ?paso=0.65 (m) · ?brujula=no ·
// ?audio=parlante (tras escuchar, pide a Safari volver la sesión de audio a reproducción: parlante, no auricular) ·
// ?pitido=no (sin el pitido de proximidad) · ?voz=navegador (la voz del navegador en vez de ElevenLabs) · ?camara=no (sin
// cámara). La voz es la de ElevenLabs (función `voz` de Supabase) y suena por Web Audio, el mismo contexto que el pitido:
// con la voz del navegador, el pitido la cortaba en el iPhone (séptima prueba del salón), así que con ?voz=navegador el
// pitido vuelve a venir apagado (?pitido=si lo enciende). Si ElevenLabs no llega a tiempo, esa frase va con la voz del
// navegador (salon/vozNube.ts).
import { contextoPerezoso, crearTono, elegirVoz, sonidoWebAudio } from "../guia/audio";
import { precalentarVoz, sintetizarVoz } from "../cerca/voz";
import { abrirCamara, capturar, cerrarCamara } from "../guia/camara";
import { DetectorLocal } from "../guia/detectorLocal";
import { crearEscucha, entornoNavegador, fraseDeErrorEscucha, INICIO_MAX_MS, type ClaseReconocedor, type ResultadoEscucha } from "../guia/escucha";
import { crearRelojLecturas, intervaloMs, sensorGolpes } from "../guia/golpecitos";
import { crearGuia, FRASE_TAPA } from "../guia/orientacion";
import type { Mensaje } from "../guia/tipos";
import { destinoDe, EJEMPLOS, type DestinoCampus as Destino } from "./lugares";
import { vigilarGolpesCampus } from "./golpes";
import { aLocal, cardinal, FRASES_ERROR_GPS, pedirRutaGps, proyectar, type Geo, type Marco } from "./gps";
import { crearDetectorPasos } from "../salon/pasos";
import { cierre, crearVigia } from "../salon/bloqueo";
import { desvio, nodosCercanos, type Plano } from "../salon/grafo";
import { crearExtravio } from "../salon/extravio";
import { conA, crearRecorrido, esPrescindible, paraVoz, type RutaSalon } from "../salon/recorrido";
import { direccion, normalizar, promedioCircular, rumboDelCelular, rumboTramo } from "../salon/rumbo";
import { pedirPlano, pedirRuta } from "../salon/ruta";
import { crearVoz, duracionEstimada, type AvisosEnunciado, type OpcionesRuta } from "../salon/voz";
import { crearSintesisNube, ESPERA_MAXIMA_MS } from "../salon/vozNube";
import { encendidas, huella, mismoCamino, pedirZonas, tramoComun, type Zona } from "../salon/zonas";

const parametros = new URLSearchParams(location.search);
/** Qué versión corre en el celular (se ve en la línea del presentador): se cambia a mano en cada despliegue con cambios. */
const VERSION = "campus-v2";
const PERFIL = parametros.get("perfil") ?? "normal";
const LARGO_PASO = Number(parametros.get("paso")) || 0.65;
// Afuera no hay «el fondo del salón» como referencia: sin brújula por defecto (el GPS corrige el rumbo).
const CON_BRUJULA = parametros.get("brujula") === "si";
const AUDIO_PARLANTE = parametros.get("audio") === "parlante";
const VOZ_NAVEGADOR = parametros.get("voz") === "navegador";
const PITIDO = parametros.get("pitido");
const CON_PITIDO = PITIDO ? PITIDO !== "no" : !VOZ_NAVEGADOR;
const CON_CAMARA = parametros.get("camara") !== "no";
const DESDE = (parametros.get("desde") ?? "R1").toUpperCase();
/** El rumbo promedia las lecturas de este último lapso. */
const VENTANA_RUMBO_MS = 500;
/** La cámara mira un cuadro cada esto (como la guía). */
const CADENCIA_MS = 250;
/** Tras estos cuadros fallidos seguidos, la cámara se apaga. */
const FALLOS_PARA_APAGAR = 5;
/** Con cuadros idénticos durante esto, la imagen está congelada (iOS la corta al abrir el micrófono): se reabre. */
const VIDEO_QUIETO_MS = 2000;
/** Si iOS no avisa el fin de la bienvenida, la referencia del rumbo se toma a los tantos ms de empezarla. */
const RESPALDO_REFERENCIA_MS = 8000;
/** Mantener apretado el botón esto vuelve a tomar la referencia del rumbo. */
const PULSACION_LARGA_MS = 800;
/** Tras el último aviso o pitido cercano de un obstáculo, la guía espera esto a que la persona lo rodee (nivel 2 > 3). */
const RODEO_MS = 4000;
/** Un pitido con pulsos a esto o menos (o continuo) es un obstáculo cerca: la persona lo está rodeando. */
const PITIDO_CERCA_MS = 465; // caja de más de la mitad del cuadro: lo que la guía llama «cerca»
/** Lo que la cámara ve cerca al frente está a esta distancia sobre la ruta: ese tramo es el bloqueado. */
const ALCANCE_CAMARA_M = 2.5;
/** Un pitido con pulsos a esto o menos es un obstáculo al frente (caja de 0,3 del cuadro o más): puede bloquear el camino. */
const PITIDO_FRENTE_MS = 755;
/** Un tramo bloqueado por un obstáculo se recuerda esto: los desvíos siguientes tampoco pasan por ahí. */
const BLOQUEO_RECUERDO_MS = 180_000;
/** «{Cosa} en el camino.» dicho hace más que esto ya no nombra lo que ahora está cerca. */
const COSA_VIGENTE_MS = 10_000;
const EN_EL_CAMINO = " en el camino.";
/** Tras decir el desvío, la persona tiene esto para empezar a moverse antes de que el mismo obstáculo cuente otra vez. */
const TRAS_DESVIO_MS = 8000;
/** Sin otro camino, no se repite antes de esto. */
const SIN_OTRO_CAMINO_MS = 30_000;
/** Si la escucha no termina en esto (el reconocedor se colgó), se da por fallida: la persona no queda sin guía. */
const ESCUCHA_TOPE_MS = 25_000;
/** Cada esto se leen las zonas del salón (accidente, congestiones) que se prenden desde el panel. */
const REVISAR_ZONAS_MS = 3000;
/** Tras cortar la voz se espera esto antes de abrir el micrófono. */
const TRAS_CALLAR_MS = 300;
/** Una escucha que termina sin nada antes de esto no alcanzó a oír: se abre de nuevo, hasta `REINTENTOS_ESCUCHA` veces. */
const ESCUCHA_CORTA_MS = 4000;
const REINTENTOS_ESCUCHA = 2;
/** Sin audio del micrófono pasado esto desde que se abrió, esa escucha se da por muerta. */
const SIN_AUDIO_MS = 4000;
/** Con la escucha abierta hace esto o más, otros dos golpecitos (o el botón) la abren de nuevo. */
const REABRIR_MS = 3000;
const SE_DESPEJO = "Se despejó un pasillo.";
/** Si iOS no avisa el fin de la respuesta a un pedido, la cámara vuelve a hablar pasado esto. */
const RESPALDO_RESPUESTA_MS = 10_000;

const NO_CONOZCO = `No conozco ese lugar del campus. Puedes pedir, por ejemplo, ${EJEMPLOS}.`;
const SIN_GPS = "Todavía no tengo tu ubicación. Sal a cielo abierto, espera unos segundos e intenta de nuevo.";
const SIN_SENSOR = "Sin permiso para el sensor de movimiento no puedo contar tus pasos ni oír los golpecitos.";
const CAMARA_NO_FUNCIONA = "La cámara no está funcionando; sigo con los pasos.";
const LISTA_REFERENCIA = "Listo: ahora miras hacia el fondo del salón.";
/** El destino que eligió la persona en la landing (Aúna, «Ir aquí»): ?destino=…&dlat=…&dlon=… */
const DESTINO_LANDING: Destino | null = (() => {
  const lat = Number(parametros.get("dlat"));
  const lon = Number(parametros.get("dlon"));
  const nombre = parametros.get("destino");
  return nombre && Number.isFinite(lat) && Number.isFinite(lon) && lat && lon ? { codigo: "landing", nombre, lat, lon } : null;
})();
/** Sin destino de la landing (con destino, la intro es la del recorrido). */
const bienvenida = () =>
  "Estás en el campus de la UDD. Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir.";

const boton = document.querySelector<HTMLButtonElement>("#boton")!;
const frase = document.querySelector<HTMLElement>("#frase")!;
const estado = document.querySelector<HTMLElement>("#estado")!;
const video = document.querySelector<HTMLVideoElement>("#video")!;
const bitacora = document.querySelector<HTMLElement>("#bitacora")!;
// La línea de estado y la bitácora son para depurar: solo se ven con ?debug=si (la pantalla se graba en la demo).
estado.hidden = bitacora.hidden = parametros.get("debug") !== "si";

/** Bitácora en pantalla para el presentador: las últimas cosas que pasaron, con su hora (s desde que abrió la página). */
const LINEAS_BITACORA = 10;
const lineas: string[] = [];
function registrar(evento: string) {
  lineas.push(`${(performance.now() / 1000).toFixed(1).padStart(6)} ${evento}`);
  if (lineas.length > LINEAS_BITACORA) lineas.shift();
  bitacora.textContent = lineas.join("\n");
}

// Voz (salon/voz.ts, cola propia): las frases de la ruta no se pierden y, si un aviso urgente de la cámara las corta,
// se repiten después del aviso. `cortar` (ruta nueva, bienvenida) deja obsoletas las anteriores.
let voz: SpeechSynthesisVoice | null = null;
const elegir = () => (voz = elegirVoz(speechSynthesis.getVoices()));
elegir();
speechSynthesis.addEventListener("voiceschanged", elegir);
function enunciadoNavegador(texto: string, avisos: AvisosEnunciado) {
  const u = new SpeechSynthesisUtterance(texto);
  if (voz) u.voice = voz;
  u.lang = voz?.lang ?? "es-CL";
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
/** Una frase de la ruta (o un aviso de la app): se encola y no se pierde si la cámara la corta. */
const decir = (texto: string, opciones?: OpcionesRuta) => {
  nube?.precargar(texto); // si queda en cola detrás de otra, su audio se baja mientras suena la anterior
  hablante.ruta(texto, opciones);
};
/** Un aviso urgente de la cámara: corta y después vuelven las frases de la ruta pendientes. */
const decirUrgente = (texto: string) => hablante.urgente(texto);

// Pitido de proximidad de la cámara y tono corto de "te escucho".
type ControlTono = Pick<ReturnType<typeof crearTono>, "preparar" | "actualizar" | "avisoEscucha" | "detener">;
const tono: ControlTono = CON_PITIDO
  ? crearTono(sonidoWebAudio(contextoAudio))
  : { preparar() {}, actualizar() {}, avisoEscucha() {}, detener() {} }; // sin pitido: el tono no toca Web Audio

// Rumbo: hacia dónde apunta la cámara (alpha, beta, gamma), no la brújula. 0 = hacia el fondo: la referencia se toma
// al terminar la bienvenida (no mientras el presentador responde los permisos de iOS), o con una pulsación larga.
const lecturas: { t: number; g: number }[] = [];
let referencia: number | null = null;
function alOrientar(e: DeviceOrientationEvent) {
  const g = rumboDelCelular(e);
  if (g === null) return;
  const t = performance.now();
  lecturas.push({ t, g });
  while (t - lecturas[0].t > VENTANA_RUMBO_MS) lecturas.shift();
  guiarGiro(t);
}
/**
 * Guía del giro (spec §5 octies B): con la brújula, sin esperar pasos, fuera de la escucha y de la respuesta a un
 * pedido. «Ahí» sale aunque la voz hable (corta una corrección); las correcciones, solo con la voz libre.
 */
function guiarGiro(ahora: number) {
  if (!recorrido?.girando || fase !== "libre") return;
  for (const f of recorrido.orientar(rumboActual(), ahora, rodeando(), !hablante.ocupada())) {
    if (esPrescindible(f)) decir(f, { prescindible: true });
    else {
      registrar(`giro: ${f}`);
      decir(f);
    }
  }
}
const rumboCelular = () => promedioCircular(lecturas.map((l) => l.g));
/** "Mirando al fondo" = el promedio de las lecturas del último medio segundo (o de las últimas, si se atrasan). */
function tomarReferencia() {
  const ahora = performance.now();
  const recientes = lecturas.filter((l) => ahora - l.t <= VENTANA_RUMBO_MS).map((l) => l.g);
  referencia = promedioCircular(recientes) ?? rumboCelular() ?? referencia;
  mostrarEstado();
}
function rumboActual(): number | null {
  if (!CON_BRUJULA || referencia === null) return null;
  const b = rumboCelular();
  return b === null ? null : normalizar(b - referencia);
}

// Pasos y recorrido.
/** Centro de cada puesto (plano_recinto, al empezar): al llegar se dice de qué lado queda. Vacío si no llegó. */
let puestos = new Map<string, { x: number; y: number }>();
/** El plano como grafo (plano_recinto, al empezar): para desviar si un obstáculo bloquea el camino. Null si no llegó. */
let grafo: Plano | null = null;
/** Tramos de la ruta que un obstáculo bloqueó (entre qué puntos y cuándo). */
let tramosBloqueados: { a: { x: number; y: number }; b: { x: number; y: number }; t: number }[] = [];
const vigia = crearVigia();
/** Cuánto se salió del camino (pasos que no avanzan por la ruta). */
const extravio = crearExtravio();
/** Lo último que la guía dijo que estaba en el camino («Silla»), y cuándo. */
let ultimaCosa: { nombre: string; t: number } | null = null;
/** Hasta esta hora (performance.now) no hay otro bloqueo: se está diciendo el desvío y la persona empieza a moverse. */
let sinBloqueoHasta = -Infinity;
let recorrido: ReturnType<typeof crearRecorrido> | null = null;
/** La ruta que se sigue y adónde va: para pedirla de nuevo si un bloqueo cambia. */
let rutaActual: { ruta: RutaSalon; destino: Destino } | null = null;
/** Dónde quedó la persona cuando no hay ruta en curso (al empezar, el punto de partida). */
let ultimaPosicion = DESDE;
/**
 * Desde dónde pedir una ruta nueva: el destino si llegó; si no, el último punto con código ya pasado (el error de
 * posición queda detrás de la persona, nunca adelante); sin ruta, donde quedó.
 */
function posicionActual(): string {
  if (!recorrido) return ultimaPosicion;
  return recorrido.llegado ? recorrido.codigoActual() : recorrido.ultimoCodigo().codigo;
}
/** Última vez (performance.now) que la cámara avisó un obstáculo cercano o pitó cerca. */
let ultimoObstaculo = -Infinity;
/** Un obstáculo que apareció mientras la persona pedía algo (nivel 1): se dice al terminar, si sigue ahí. */
let obstaculoPendiente: { frase: string; cerca: boolean } | null = null;
// Tras un bloqueo la persona se aleja del obstáculo (no lo rodea): la guía del giro y los desvíos cuentan enseguida.
const rodeando = () => performance.now() - ultimoObstaculo < RODEO_MS && !vigia.enPausa(performance.now());
/**
 * Lo que diga la persona va antes que todo (la ruta y la cámara): puede ser urgente. Desde que pide hablar hasta que
 * termina la respuesta a su pedido, la cámara no habla. "escuchando": el micrófono abierto, sin pitido ni pasos (los
 * golpecitos parecen pasos). "buscando": entre lo que dijo y la respuesta, sin pasos (la ruta vieja no habla encima).
 * "respondiendo": la respuesta suena; los pasos ya cuentan en la ruta nueva y sus frases se encolan detrás.
 */
let fase: "libre" | "escuchando" | "buscando" | "respondiendo" = "libre";
const escuchando = () => fase === "escuchando";
let nPasos = 0;
/** Pasos desde que se pidió la ruta actual: los que avanzaron y los que no (diagnóstico). */
let avanzados = 0;
let desviados = 0;
/** Hora (performance.now) de la última lectura de devicemotion; null si no llegó ninguna. */
let ultimaLectura: number | null = null;
/** Hora (timeStamp de devicemotion) de los últimos pasos. */
const horasPasos: number[] = [];
const detector = crearDetectorPasos();
const reloj = crearRelojLecturas();

type Eje = { x: number | null; y: number | null; z: number | null };
/**
 * Aceleración vertical (sin gravedad) en cualquier posición del celular: se proyecta sobre la gravedad
 * (`accelerationIncludingGravity − acceleration`). −(a·g)/|g|: con el iPhone parado da el mismo signo que a.y (en iOS
 * la gravedad sale hacia −y). Sin la aceleración con gravedad, a.y (la vertical con el celular parado).
 */
function aceleracionVertical(a: { x: number; y: number; z: number }, conGravedad: Eje | null): number {
  if (!conGravedad || conGravedad.x == null || conGravedad.y == null || conGravedad.z == null) return a.y;
  const g = [conGravedad.x - a.x, conGravedad.y - a.y, conGravedad.z - a.z];
  const largo = Math.hypot(g[0], g[1], g[2]);
  if (!(largo > 1)) return a.y; // sin una gravedad clara, no hay vertical que proyectar
  return -(a.x * g[0] + a.y * g[1] + a.z * g[2]) / largo;
}

function alMover(e: Event) {
  const m = e as DeviceMotionEvent;
  ultimaLectura = performance.now();
  const a = m.acceleration;
  if (!a || a.x == null || a.y == null || a.z == null) return;
  const eje = { x: a.x, y: a.y, z: a.z };
  const vertical = aceleracionVertical(eje, m.accelerationIncludingGravity);
  const tLectura = reloj(m.timeStamp, intervaloMs(m.interval));
  if (!detector.leer(tLectura, eje.x, eje.y, eje.z, vertical)) return;
  // La hora de cada paso: un golpecito doble justo después de pasos era caminar (campus/golpes.ts).
  horasPasos.push(tLectura);
  while (horasPasos.length > 20) horasPasos.shift();
  if (fase === "escuchando" || fase === "buscando") return;
  nPasos += 1;
  if (recorrido) {
    const antes = recorrido.recorrido;
    const rumbo = rumboActual();
    const frases = recorrido.paso(rumbo, rodeando());
    const avanzo = recorrido.recorrido > antes;
    if (rumbo !== null && !recorrido.llegado) {
      const t = recorrido.posicion();
      if (!avanzo) extravio.fuera(rumbo, LARGO_PASO);
      else if (t) extravio.avanzo(rumbo, rumboTramo(t.desde, t.hasta), LARGO_PASO);
    } else extravio.borrar();
    // Se fue para otro lado: lo que la ruta vieja tenía para decir ya no vale.
    if (extravio.perdido && fase === "libre" && performance.now() >= sinBloqueoHasta && reubicar()) return;
    if (rumbo !== null && fase === "libre" && !rodeando()) {
      const alerta = extravio.alerta();
      if (alerta === "desviado") {
        const lado = direccion(extravio.haciaElCamino - rumbo);
        const f = lado === "al frente" ? "Te desviaste un poco. Sigue así para volver al camino." : `Te estás desviando. El camino queda ${lado}.`;
        registrar(`desvío ${extravio.metros.toFixed(1)} m: ${f}`);
        decir(f);
      } else if (alerta === "volvio" && !recorrido.llegado) {
        const lado = recorrido.retomar(rumbo);
        const sigue = lado === "al frente" ? "Sigue derecho." : lado === "detrás de ti" ? "Ahora date vuelta." : `Ahora gira ${lado}.`;
        decir(`Bien, volviste al camino. ${sigue}`);
      }
    }
    for (const f of frases) {
      if (extravio.avisado && f.startsWith("El camino sigue")) continue; // ya sabe que se desvió: está volviendo
      if (!esPrescindible(f)) {
        registrar(`ruta: ${f.slice(0, 30)}`);
        decir(f);
      } else if (!hablante.ocupada()) decir(f, { prescindible: true }); // encolada diría una distancia vieja
      else registrar(`«${f.slice(0, 12)}» omitido: voz ocupada`);
    }
    if (avanzo) avanzados += 1;
    else desviados += 1;
  }
  mostrarEstado();
}

function mostrarEstado() {
  const r = rumboActual();
  const avance = recorrido ? `${recorrido.recorrido.toFixed(1)} / ${recorrido.largo.toFixed(1)} m` : "sin ruta";
  const rumbo = r === null ? "sin rumbo" : `rumbo ${Math.round(r)}°`;
  const v = hablante.diagnostico();
  const vozDiag = `voz ${v.empezadas} sonaron / ${v.terminadas} fin / ${v.vencidas} sin fin / ${v.estimadas} estimadas / cola ${v.cola}`;
  const sensor = ultimaLectura === null ? "sin sensor" : `sensor ${((performance.now() - ultimaLectura) / 1000).toFixed(1)} s`;
  estado.textContent =
    `${nPasos} pasos (${avanzados} avanzan / ${desviados} no) · ${avance}${recorrido?.girando ? " (girando)" : ""} · ${rumbo} · ${sensor} · ` +
    `cámara ${camaraActiva ? (reaperturas ? `on (reabierta ${reaperturas})` : "on") : "off"}${rodeando() ? " (rodeando)" : ""} · ` +
    `bloqueos ${zonas === null ? "?" : zonas.filter((z) => z.activa).length}${tramosBloqueados.length ? ` + ${tramosBloqueados.length} por obstáculo` : ""} · ${ultimoGps ? `gps ±${Math.round(ultimoGps.precision)} m` : "sin gps"} · ${vozDiag} · paso ${LARGO_PASO} m · perfil ${PERFIL} · ${VERSION}`;
}

// Cámara (spec §5 bis): el modelo del celular y la lógica de la guía; solo dice lo urgente, para no tapar la ruta.
const guia = crearGuia();
let camaraActiva = false;
/** Veces que se reabrió la cámara porque la imagen se congeló (diagnóstico). */
let reaperturas = 0;
/** La cámara ya falló (o no abrió): no se vuelve a intentar ni a avisar. */
let camaraPerdida = false;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function perderCamara() {
  if (camaraPerdida) return;
  camaraPerdida = true;
  camaraActiva = false;
  guia.silenciarTono();
  tono.detener();
  cerrarCamara(video);
  cuandoLibre(() => decir(CAMARA_NO_FUNCIONA)); // no encima de lo que pide la persona
  mostrarEstado();
}

/** Abre la cámara y carga el modelo a la vez; si algo no abre, sigue sin cámara. Llamar dentro del toque. */
async function encenderCamara() {
  const abierta = abrirCamara(video, () => !camaraPerdida);
  const base = import.meta.env.BASE_URL;
  const modelo = DetectorLocal.crear(`${base}modelos/guia.onnx`, `${base}modelos/clases.json`);
  try {
    const [, detectorCamara] = await Promise.all([abierta, modelo]);
    if (camaraPerdida) return;
    camaraActiva = true;
    mostrarEstado();
    void ciclo(detectorCamara);
  } catch {
    perderCamara();
  }
}

/**
 * Una muestra de los píxeles del cuadro. Una cámara viva nunca da dos cuadros idénticos (el sensor tiene ruido); un
 * video pausado o una pista cortada, sí.
 */
function firma(imagen: ImageData): string {
  const d = imagen.data;
  const paso = Math.max(4, Math.floor(d.length / 512 / 4) * 4);
  let s = "";
  for (let i = 0; i < d.length; i += paso) s += d[i] + "," + d[i + 1] + ",";
  return s;
}

/** Lo que bloquea el avance: algo en el camino (cerca o a unos pasos) o tapando la cámara. No el resto del entorno. */
const esObstaculo = (m: Mensaje) =>
  m.urgente || m.frase === FRASE_TAPA || Boolean(m.frase?.endsWith(" en el camino."));

/**
 * Nivel 2. Lo cercano (urgente, o algo tapando la cámara) corta la ruta, que se repite después; lo que está a unos pasos
 * va apenas termine la frase que suena (si cortara siempre, en un salón lleno la ruta no alcanzaría a decirse). Nunca
 * encima de lo que pidió la persona (nivel 1): lo que aparece mientras tanto se dice después, si sigue pitando.
 */
function avisarObstaculo(m: Mensaje) {
  const ahora = performance.now();
  const pitaCerca = Boolean(m.tono && m.tono.intervaloMs <= PITIDO_CERCA_MS);
  if (pitaCerca) ultimoObstaculo = ahora;
  if (m.frase?.endsWith(EN_EL_CAMINO)) ultimaCosa = { nombre: m.frase.slice(0, -EN_EL_CAMINO.length), t: ahora };
  const nuevo = m.frase && esObstaculo(m) ? { frase: m.frase, cerca: m.urgente || m.frase === FRASE_TAPA } : null;
  if (fase !== "libre") {
    if (nuevo) obstaculoPendiente = nuevo;
    return;
  }
  // Sin pitido, la cercanía se dice; y si sigue ahí con una ruta en curso, el camino está bloqueado (spec §5 nonies).
  const cosa = ultimaCosa && ahora - ultimaCosa.t <= COSA_VIGENTE_MS ? ultimaCosa.nombre : "Algo";
  const enRuta = Boolean(ahora >= sinBloqueoHasta && recorrido && !recorrido.llegado && recorrido.enRumbo(rumboActual()));
  // Una persona al frente se mueve sola: solo bloquea si queda cerca (si no, en un salón con gente la ruta cambiaría sin parar).
  const alFrente = Boolean(m.tono && m.tono.intervaloMs <= PITIDO_FRENTE_MS) && cosa !== "Persona";
  const evento = vigia.ver(pitaCerca, ahora, enRuta, alFrente);
  if (evento) {
    obstaculoPendiente = null;
    if (evento === "bloqueado") return desviar(cosa);
    registrar(`cámara (cerca): Alto. ${cosa} muy cerca.`);
    return decirUrgente(`Alto. ${cosa} muy cerca.`);
  }
  // Lo que apareció mientras la persona pedía algo, si sigue pitando; cercano si lo era o si ahora pita cerca.
  const guardado = m.tono && obstaculoPendiente ? { ...obstaculoPendiente, cerca: obstaculoPendiente.cerca || pitaCerca } : null;
  const aviso = nuevo ?? guardado;
  obstaculoPendiente = null;
  if (!aviso) return;
  const { frase, cerca } = aviso;
  if (cerca && pitaCerca && frase.endsWith(EN_EL_CAMINO)) return; // «Alto. … muy cerca.» ya lo dijo
  registrar(`cámara${cerca ? " (cerca)" : ""}: ${frase}`);
  if (cerca) {
    ultimoObstaculo = ahora;
    decirUrgente(frase);
  } else hablante.siguienteAhora(frase);
}

/**
 * La persona se salió del camino (spec §5 decies): otra ruta desde donde quedó, entrando al plano por uno de los
 * puntos más cercanos. False si no se pudo (sin plano o sin camino): sigue la ruta que había.
 */
function reubicar(): boolean {
  const pos = recorrido?.posicion();
  if (!recorrido || !rutaActual || !pos || !grafo) return false;
  const ahora = performance.now();
  const aqui = extravio.desde(pos.punto);
  const { destino, ruta: vieja } = rutaActual;
  tramosBloqueados = tramosBloqueados.filter((b) => ahora - b.t < BLOQUEO_RECUERDO_MS);
  const nueva = desvio(grafo, {
    punto: aqui,
    salidas: nodosCercanos(grafo, aqui),
    destino: vieja.puntos[vieja.puntos.length - 1],
    bloqueados: tramosBloqueados.map((b): [typeof b.a, typeof b.b] => [b.a, b.b]),
    perfil: PERFIL,
    estado: zonas && new Map(zonas.map((z) => [z.codigo, z.activa])),
  });
  if (!nueva) return false;
  registrar(`fuera del camino ${extravio.metros.toFixed(1)} m: ruta desde (${aqui.x.toFixed(1)}, ${aqui.y.toFixed(1)}), ${nueva.largo_m} m`);
  const origen = posicionActual();
  recorrido = crearRecorrido({
    ruta: nueva,
    origen,
    destino: destino.codigo,
    nombre: destino.nombre,
    largoPaso: LARGO_PASO,
    lugar: () => puestos.get(destino.codigo),
  });
  rutaActual = { ruta: nueva, destino };
  avanzados = desviados = 0;
  extravio.borrar();
  const frase = recorrido.reinicio(rumboActual(), "Te saliste del camino. Vamos desde donde estás");
  // Hasta que termine de oírla y empiece a moverse, la ruta no cambia otra vez (ni por obstáculo ni por salirse).
  sinBloqueoHasta = ahora + duracionEstimada(frase) + TRAS_DESVIO_MS;
  decir(frase, { cortar: true });
  mostrarEstado();
  return true;
}

/**
 * Un obstáculo bloquea el camino (spec §5 nonies): otra ruta, calculada aquí sobre el plano, sin el tramo que la
 * cámara tiene al frente. Sale de donde va la persona: de vuelta al punto anterior, o al próximo si está muy cerca y
 * el bloqueo queda más allá.
 */
function desviar(cosa: string) {
  const r0 = recorrido;
  const pos = r0?.posicion();
  const frente = r0?.frente(ALCANCE_CAMARA_M);
  const sinOtro = (porque: string) => {
    registrar(`bloqueo por ${cosa}: ${porque}`);
    sinBloqueoHasta = performance.now() + SIN_OTRO_CAMINO_MS;
    decir("Camino bloqueado y no hay otro. Pasa con cuidado por un lado, o espera.", { cortar: true });
  };
  if (!r0 || !rutaActual || !pos || !frente) return;
  if (!grafo) return sinOtro("sin el plano del salón");
  const ahora = performance.now();
  tramosBloqueados = tramosBloqueados.filter((b) => ahora - b.t < BLOQUEO_RECUERDO_MS);
  const { cerrados, salidas } = cierre(pos, frente);
  for (const [a, b] of cerrados) tramosBloqueados.push({ a, b, t: ahora });
  const { destino, ruta: vieja } = rutaActual;
  const nueva = desvio(grafo, {
    punto: pos.punto,
    salidas,
    destino: vieja.puntos[vieja.puntos.length - 1],
    bloqueados: tramosBloqueados.map((b): [typeof b.a, typeof b.b] => [b.a, b.b]),
    perfil: PERFIL,
    estado: zonas && new Map(zonas.map((z) => [z.codigo, z.activa])),
  });
  if (!nueva) return sinOtro("sin otro camino");
  const origen = posicionActual();
  recorrido = crearRecorrido({
    ruta: nueva,
    origen,
    destino: destino.codigo,
    nombre: destino.nombre,
    largoPaso: LARGO_PASO,
    lugar: () => puestos.get(destino.codigo),
  });
  rutaActual = { ruta: nueva, destino };
  avanzados = desviados = 0;
  extravio.borrar();
  registrar(`desvío por ${cosa}: ${nueva.largo_m} m, ${nueva.puntos.length} puntos`);
  const frase = recorrido.reinicio(rumboActual(), "Camino bloqueado. Vamos por otro lado");
  // La frase es larga y la cámara sigue viendo el obstáculo: sin esto, otro bloqueo la cortaría con otro plan.
  sinBloqueoHasta = ahora + duracionEstimada(frase) + TRAS_DESVIO_MS;
  decir(frase, { cortar: true });
  mostrarEstado();
}
if (import.meta.env.DEV) (window as unknown as { __salon?: unknown }).__salon = { avisarObstaculo }; // para probar sin cámara

/** Si iOS pausó el video (al abrir el micrófono), lo reanuda. */
function reanudarVideo() {
  if (camaraActiva && video.paused && video.srcObject) void video.play().catch(() => {});
}
video.addEventListener("pause", reanudarVideo);

async function ciclo(detectorCamara: DetectorLocal) {
  let fallosSeguidos = 0;
  let ultimaFirma = "";
  let quietoDesde = performance.now();
  while (camaraActiva) {
    const inicio = performance.now();
    if (escuchando()) {
      // Con el micrófono abierto no se toca la cámara (reabrirla puede cortar la escucha) ni se cuentan fallos.
      tono.actualizar(null);
      quietoDesde = performance.now();
      await esperar(CADENCIA_MS);
      continue;
    }
    try {
      reanudarVideo();
      const pista = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if (!pista || pista.readyState === "ended" || performance.now() - quietoDesde > VIDEO_QUIETO_MS) {
        // Imagen congelada o pista cortada: el modelo miraría siempre el mismo cuadro y no avisaría nada.
        reaperturas += 1;
        quietoDesde = performance.now();
        ultimaFirma = "";
        mostrarEstado();
        await abrirCamara(video, () => camaraActiva);
      }
      const cuadro = await capturar(video);
      const f = firma(cuadro.imagen);
      if (f !== ultimaFirma) {
        ultimaFirma = f;
        quietoDesde = performance.now();
      }
      const dets = await detectorCamara.detectar(cuadro);
      if (!camaraActiva) break;
      const m = guia.decidir(dets, performance.now());
      tono.actualizar(escuchando() ? null : m.tono); // el pitido se pausa mientras escucha
      avisarObstaculo(m);
      fallosSeguidos = 0;
    } catch {
      // Un cuadro que falla no detiene nada; sin detección no se sabe qué hay en el camino, así que no pita.
      if (!camaraActiva) break;
      guia.silenciarTono();
      tono.actualizar(null);
      fallosSeguidos += 1;
      if (fallosSeguidos >= FALLOS_PARA_APAGAR) {
        perderCamara();
        break;
      }
    }
    await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
  }
}

// Sesión de audio de Safari (16.4+). Tras usar el micrófono, iOS puede dejarla en "grabar y reproducir": la voz sale
// por el auricular o muy baja, y con el celular al pecho no se oye (quinta prueba: las frases empiezan y no se oyen).
type SesionAudio = { type: string; readonly state?: string };
const sesionAudio = (navigator as Navigator & { audioSession?: SesionAudio }).audioSession;
const estadoAudio = () => (sesionAudio ? `${sesionAudio.type}/${sesionAudio.state ?? "?"}` : "sin audioSession");
/** Con ?audio=parlante: antes de escuchar, "auto" (el micrófono la necesita); después, "playback" (parlante). */
function sesionPara(tipo: "auto" | "playback") {
  if (AUDIO_PARLANTE && sesionAudio) {
    try {
      sesionAudio.type = tipo;
    } catch {
      registrar(`audio: no pude poner ${tipo}`);
    }
  }
  registrar(`audio: ${estadoAudio()}`);
}

// Pedidos.
/** El micrófono de la escucha en curso ya entrega audio (el reconocedor avisó `audiostart`). */
let conAudio = false;
/** Alguna escucha de esta sesión ya tuvo audio: el permiso del micrófono está dado (la primera vez puede tardar en darse). */
let huboAudio = false;
/** Cuándo se abrió la escucha en curso (performance.now), y si la persona pidió abrirla de nuevo. */
let escuchaDesde = 0;
let reabrir = false;
/**
 * El reconocedor del navegador, vigilado: en el iPhone a veces se abre y el micrófono nunca entrega audio (la pantalla
 * quedaba en «Te escucho…» 15 s sin oír). Aquí se sabe cuándo llega el audio, y sin audio se espera `SIN_AUDIO_MS`, no
 * los 15 s de la guía; `hablar` lo abre de nuevo.
 */
function entornoEscucha() {
  const nav = entornoNavegador();
  const Nativo = nav.Reconocedor;
  const Vigilado =
    Nativo &&
    (Object.assign(
      function () {
        const r = new Nativo();
        (r as unknown as Partial<EventTarget>).addEventListener?.("audiostart", () => {
          conAudio = huboAudio = true;
          registrar("escucha: llega audio");
          if (escuchando()) frase.textContent = "Te escucho…";
        });
        return r;
      },
      { available: Nativo.available?.bind(Nativo) },
    ) as unknown as ClaseReconocedor);
  return {
    ...nav,
    Reconocedor: Vigilado,
    programar: (fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms === INICIO_MAX_MS && huboAudio ? SIN_AUDIO_MS : ms);
      return () => clearTimeout(id);
    },
  };
}
const escucha = crearEscucha(entornoEscucha());
/** Cada vez que se abre la escucha sube: un pedido de ruta viejo no pisa al nuevo. */
let pedidoActual = 0;
let respaldoRespuesta: ReturnType<typeof setTimeout> | null = null;
/** Lo que espera a que la persona termine de pedir (nivel 1) para decirse. */
const alQuedarLibre: (() => void)[] = [];
function cuandoLibre(fn: () => void) {
  if (fase === "libre") fn();
  else alQuedarLibre.push(fn);
}
function quitarRespaldo() {
  if (respaldoRespuesta !== null) clearTimeout(respaldoRespuesta);
  respaldoRespuesta = null;
}
function liberar() {
  quitarRespaldo();
  fase = "libre";
  for (const fn of alQuedarLibre.splice(0)) fn();
}
/** La respuesta al pedido: corta lo anterior, y hasta que termina (o el respaldo) la cámara no habla. */
function responder(texto: string, pedido: number) {
  if (pedido !== pedidoActual) return;
  fase = "respondiendo";
  const fin = () => {
    if (pedido === pedidoActual) liberar();
  };
  decir(texto, { cortar: true, alTerminar: fin });
  if (respaldoRespuesta !== null) clearTimeout(respaldoRespuesta);
  respaldoRespuesta = setTimeout(fin, RESPALDO_RESPUESTA_MS);
}

/** Dos golpecitos o el botón: se abre la escucha ya, cortando la voz, el pitido y una búsqueda en curso. */
async function hablar() {
  if (escuchando()) {
    // Ya escucha: otro golpecito enseguida no corta lo que la persona está diciendo; pasado un rato, es que no la oyó
    // y pide de nuevo: se abre otra vez.
    if (performance.now() - escuchaDesde >= REABRIR_MS) {
      registrar("escucha: se pide de nuevo");
      reabrir = true;
      escucha.cancelar();
    }
    return;
  }
  quitarRespaldo();
  fase = "escuchando";
  registrar("escucha: abre");
  sesionPara("auto");
  pedidoActual += 1;
  const pedido = pedidoActual;
  hablante.callar();
  tono.actualizar(null);
  tono.avisoEscucha();
  frase.textContent = "Abriendo el micrófono…"; // «Te escucho…» cuando llega el audio
  // Recién cortada la voz, el iPhone todavía tiene el audio en reproducción: el micrófono abierto en ese instante
  // a veces no oye nada.
  await new Promise((ok) => setTimeout(ok, TRAS_CALLAR_MS));
  let r: ResultadoEscucha = { error: "otro" };
  for (let intento = 0; intento <= REINTENTOS_ESCUCHA && pedido === pedidoActual; intento++) {
    let tope: ReturnType<typeof setTimeout> | undefined;
    const desde = (escuchaDesde = performance.now());
    conAudio = reabrir = false;
    r = await Promise.race([
      escucha.escuchar(),
      new Promise<ResultadoEscucha>((ok) => {
        tope = setTimeout(() => {
          escucha.cancelar();
          ok({ error: "otro" });
        }, ESCUCHA_TOPE_MS);
      }),
    ]);
    clearTimeout(tope);
    const duro = performance.now() - desde;
    registrar(`escucha: ${"error" in r ? r.error : r.textos[0]} (${(duro / 1000).toFixed(1)} s)`);
    if (!("error" in r)) break;
    if (r.error === "cancelada" && reabrir) {
      intento -= 1; // la persona pidió de nuevo: no gasta un reintento
      frase.textContent = "Abriendo el micrófono…";
      continue;
    }
    // El micrófono nunca entregó audio, o el reconocedor se cerró casi enseguida sin oír nada (le pasa al iPhone): se
    // abre otra vez, sin pedir otro golpecito.
    // ("cancelada" sin que nadie la pidiera: el reconocedor avisó que lo abortaron antes que el reloj que lo abortó).
    if (r.error === "permiso" || r.error === "sin_red" || r.error === "no_soportado" || (conAudio && duro >= ESCUCHA_CORTA_MS)) break;
    frase.textContent = "Abriendo el micrófono…";
  }
  // Nadie canceló: que la persona sepa que no se la oyó (cancelada no dice nada).
  if ("error" in r && r.error === "cancelada" && pedido === pedidoActual) r = { error: "nada" };
  sesionPara("playback");
  reanudarVideo(); // iOS pausa el video de la cámara mientras usa el micrófono
  if (pedido !== pedidoActual) return;
  fase = "buscando";
  if ("error" in r) {
    const f = fraseDeErrorEscucha(r.error);
    return f ? responder(f, pedido) : liberar();
  }
  await pedir(r.textos, pedido);
}

// GPS: la última lectura, el marco de la ruta en curso y las correcciones del avance.
let ultimoGps: { geo: Geo; precision: number; t: number; rumbo: number | null; velocidad: number | null } | null = null;
let marco: Marco | null = null;
let fueraDesde: number | null = null;
let ultimaReruta = -Infinity;
let ultimoAlReves = -Infinity;
/** Con esta precisión o mejor una lectura corrige el avance. */
const GPS_BUENO_M = 25;
/** Adelante de lo contado por pasos más que esto: se adelanta. Atrás más que esto: se retrocede. */
const ADELANTAR_M = 3;
const RETROCEDER_M = 8;
/** A más de esto de la ruta (o de la precisión, si es peor) por un rato, se pide otra ruta desde donde está. */
const FUERA_M = 25;
const FUERA_MS = 6000;
const RERUTA_CADA_MS = 20_000;

async function posicionGps(): Promise<Geo | null> {
  if (ultimoGps && performance.now() - ultimoGps.t < 10_000 && ultimoGps.precision <= 60) return ultimoGps.geo;
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => ok(ultimoGps?.geo ?? null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5000 },
    );
  });
}

function ponerRuta(ruta: RutaSalon, m: Marco, destino: Destino, recorridoInicial = 0) {
  marco = m;
  recorrido = crearRecorrido({
    ruta,
    origen: "aquí",
    destino: destino.codigo,
    nombre: destino.nombre,
    largoPaso: LARGO_PASO,
    recorridoInicial,
    lugar: null,
  });
  rutaActual = { ruta, destino };
  avanzados = desviados = 0;
  fueraDesde = null;
  extravio.borrar();
}

/** Hacia dónde parte la ruta, en palabras (sin brújula, la persona no sabe hacia dónde mirar). */
const haciaDonde = (m: Marco) => ` El camino parte hacia el ${cardinal(m.theta)}.`;

async function pedir(textos: string[], pedido: number) {
  const destino = textos.map(destinoDe).find((d): d is Destino => d !== null);
  if (!destino) return responder(NO_CONOZCO, pedido);
  await irA(destino, pedido);
}

/** Pide la ruta desde el GPS hasta `destino` y empieza a guiar. */
async function irA(destino: Destino, pedido: number) {
  try {
    decir(`Buscando el camino ${conA(destino.nombre)}…`);
    const aqui = await posicionGps();
    if (pedido !== pedidoActual) return;
    if (!aqui) return responder(SIN_GPS, pedido);
    const r = await pedirRutaGps(aqui, destino, PERFIL);
    if (pedido !== pedidoActual) return;
    if ("error" in r) return responder(FRASES_ERROR_GPS[r.error], pedido);
    registrar(`ruta gps→${destino.codigo}: ${r.ruta.largo_m.toFixed(1)} m, ${r.ruta.puntos.length} puntos, parte ${Math.round(r.marco.theta)}°`);
    ultimaReruta = performance.now();
    ponerRuta(r.ruta, r.marco, destino);
    const inicio = recorrido!.inicio(rumboActual());
    // «Vamos a X, a N metros. Parte hacia el sur. Camina derecho…»: la dirección antes del plan.
    responder(recorrido!.llegado ? inicio : inicio.replace(/^([^.]*\.)/, `$1${haciaDonde(r.marco)}`), pedido);
    mostrarEstado();
  } catch {
    responder(FRASES_ERROR_GPS.otro, pedido);
  }
}

/** Otra ruta desde donde está la persona (se salió del camino). */
async function rerutear(aqui: Geo) {
  if (!rutaActual || fase !== "libre") return;
  const { destino } = rutaActual;
  const r0 = recorrido;
  ultimaReruta = performance.now();
  registrar("gps: fuera del camino, ruta nueva");
  const r = await pedirRutaGps(aqui, destino, PERFIL);
  if (recorrido !== r0 || fase !== "libre" || "error" in r) return;
  ponerRuta(r.ruta, r.marco, destino);
  decir(recorrido!.reinicio(rumboActual(), "Te saliste del camino. Vamos desde donde estás").replace(/^([^.]*\.)/, `$1${haciaDonde(r.marco)}`), { cortar: true });
  mostrarEstado();
}

/** Cada lectura del GPS: se guarda y, si es buena, corrige lo recorrido por pasos. */
function alGps(p: GeolocationPosition) {
  const c = p.coords;
  const ahora = performance.now();
  ultimoGps = { geo: { lat: c.latitude, lon: c.longitude }, precision: c.accuracy, t: ahora, rumbo: c.heading, velocidad: c.speed };
  if (!recorrido || !rutaActual || !marco || recorrido.llegado || fase !== "libre" || c.accuracy > GPS_BUENO_M) return mostrarEstado();
  const aqui = aLocal(marco, ultimoGps.geo);
  const { s, dist } = proyectar(rutaActual.ruta.puntos, aqui);
  // Lejos de la ruta un rato: otra ruta desde aquí.
  if (dist > Math.max(FUERA_M, c.accuracy)) {
    fueraDesde ??= ahora;
    if (ahora - fueraDesde >= FUERA_MS && ahora - ultimaReruta >= RERUTA_CADA_MS) void rerutear(ultimoGps.geo);
    return mostrarEstado();
  }
  fueraDesde = null;
  // Caminando al revés (rumbo del GPS contra el del tramo).
  const pos = recorrido.posicion();
  if (pos && c.heading !== null && Number.isFinite(c.heading) && (c.speed ?? 0) >= 0.6 && ahora - ultimoAlReves >= 15_000) {
    const tramo = rumboTramo(pos.desde, pos.hasta) + marco.theta;
    if (Math.abs(normalizar(c.heading - tramo)) > 120) {
      ultimoAlReves = ahora;
      registrar("gps: al revés");
      decir("Vas en sentido contrario. Date vuelta.", { cortar: true });
    }
  }
  const d = recorrido.recorrido;
  if (s > d + ADELANTAR_M) {
    // Más adelante de lo contado: se avanza como si hubiera dado esos pasos (dice los giros que correspondan).
    const frases: string[] = [];
    for (let n = Math.ceil((s - d) / LARGO_PASO); n > 0 && !recorrido.llegado; n--) frases.push(...recorrido.paso(null));
    const importantes = frases.filter((f) => !esPrescindible(f));
    registrar(`gps: adelanta ${(s - d).toFixed(1)} m`);
    for (const f of importantes.slice(-2)) decir(f);
  } else if (s < d - RETROCEDER_M) {
    registrar(`gps: retrocede ${(d - s).toFixed(1)} m`);
    ponerRuta(rutaActual.ruta, marco, rutaActual.destino, s);
  }
  mostrarEstado();
}

// Bloqueos (nivel 2): si cambian las zonas del salón con una ruta en curso, se pide de nuevo desde donde va.
/** Las zonas ya consideradas; null hasta la primera lectura. */
let zonas: Zona[] | null = null;
async function vigilarZonas() {
  for (;;) {
    await esperar(REVISAR_ZONAS_MS);
    try {
      await revisarZonas();
    } catch {
      // Una vuelta que falla no detiene la vigilancia.
    }
  }
}
async function revisarZonas() {
  const ahora = await pedirZonas();
  if (!ahora) return; // sin red: en la próxima vuelta
  const antes = zonas;
  if (antes === null || huella(ahora) === huella(antes) || !recorrido || recorrido.llegado || !rutaActual) {
    zonas = ahora;
    return;
  }
  if (fase !== "libre") return; // la persona está pidiendo algo (nivel 1): se revisa en la próxima vuelta
  registrar(`bloqueos: ${huella(ahora) || "ninguno"}`);
  const pedido = pedidoActual;
  const r0 = recorrido;
  const { destino, ruta: vieja } = rutaActual;
  // Desde el último punto con código ya pasado: lo caminado desde ahí se conserva si la ruta nueva sale por ahí mismo.
  const { codigo: desde, en } = r0.ultimoCodigo();
  const r = await pedirRuta(desde, destino.codigo, PERFIL);
  // Mientras tanto pudo empezar otro pedido, llegar o cambiar la ruta: se revisa de nuevo en la próxima vuelta.
  if (pedido !== pedidoActual || fase !== "libre" || recorrido !== r0 || r0.llegado) return;
  if ("error" in r && (r.error === "red" || r.error === "otro")) return;
  zonas = ahora;
  const nuevas = encendidas(antes, ahora).map((z) => z.mensaje).filter((m): m is string => Boolean(m));
  const motivo = nuevas.length ? nuevas.join(" ") : SE_DESPEJO;
  if ("error" in r) {
    // Sin otro camino: no se sigue guiando por el bloqueado. La persona quedó cerca del último código que pasó.
    ultimaPosicion = desde;
    recorrido = null;
    rutaActual = null;
    decir(`${motivo} No encontré otro camino ${conA(destino.nombre)}. Puedes pedir otro lugar.`, { cortar: true });
    return mostrarEstado();
  }
  if (mismoCamino(vieja, en, r.ruta)) return; // el bloqueo no toca lo que queda: nada que decir
  const comun = tramoComun(vieja, en, r.ruta);
  if (r0.recorrido - en > comun + 1) {
    // Ya pasó donde se separan: el cambio puede estar detrás. Si desde el próximo código lo de adelante sigue igual,
    // no hay nada que decir (no se la hace volver).
    const adelante = r0.siguienteCodigo();
    if (adelante) {
      const r2 = await pedirRuta(adelante.codigo, destino.codigo, PERFIL);
      if (pedido !== pedidoActual || fase !== "libre" || recorrido !== r0 || r0.llegado) return;
      if (!("error" in r2) && mismoCamino(vieja, adelante.en, r2.ruta)) return;
    }
  }
  const caminado = Math.max(0, Math.min(r0.recorrido - en, comun));
  recorrido = crearRecorrido({
    ruta: r.ruta,
    origen: desde,
    destino: destino.codigo,
    nombre: destino.nombre,
    largoPaso: LARGO_PASO,
    recorridoInicial: caminado,
    lugar: () => puestos.get(destino.codigo),
  });
  rutaActual = { ruta: r.ruta, destino };
  avanzados = desviados = 0;
  extravio.borrar();
  decir(`${motivo} ${recorrido.reinicio(rumboActual())}`, { cortar: true }); // lo que quedaba de la ruta vieja ya no vale
  mostrarEstado();
}

// Empezar: el único toque obligatorio. iOS pide los permisos y habilita voz y audio dentro de un toque.
const golpes = sensorGolpes();
let empezado = false;
// Pantalla encendida: el autobloqueo de iOS suspende Safari en plena ruta.
let pantalla: WakeLockSentinel | null = null;
const mantenerPantalla = () =>
  void navigator.wakeLock?.request("screen").then((s) => (pantalla = s), () => {});
document.addEventListener("visibilitychange", () => {
  if (empezado && document.visibilityState === "visible") mantenerPantalla();
});
function empezar() {
  empezado = true;
  mantenerPantalla();
  const movimiento = golpes.pedirPermiso();
  const DO = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  const orientacion = DO?.requestPermission ? DO.requestPermission().catch(() => "denied") : Promise.resolve("granted");
  tono.preparar(); // audio habilitado dentro del toque
  nube?.preparar(); // la voz de ElevenLabs suena por el mismo Web Audio
  precalentarVoz(); // la función `voz` recién despierta tarda: se despierta ya, antes de la bienvenida
  sesionPara("playback");
  speechSynthesis.speak(new SpeechSynthesisUtterance("")); // el respaldo (voz del navegador) también, dentro del toque
  if (CON_CAMARA) void encenderCamara(); // también dentro del toque; no se espera: la ruta no depende de la cámara
  registrar(`prueba: voz ${nube ? "ElevenLabs" : "navegador"} · pitido ${CON_PITIDO ? "sí" : "no"} · cámara ${CON_CAMARA ? "sí" : "no"} · audio ${AUDIO_PARLANTE ? "parlante" : "normal"}`);
  // Afuera no hay zonas ni plano del salón: el GPS, dentro del toque (iOS pide el permiso).
  navigator.geolocation?.watchPosition(alGps, (e) => registrar(`gps: error ${e.code}`), {
    enableHighAccuracy: true,
    maximumAge: 1000,
    timeout: 20_000,
  });
  // El sensor compartido solo pide el permiso; los golpecitos los cuenta el detector del campus, que ignora los pasos.
  void movimiento.then((hay) => {
    if (!hay) return;
    vigilarGolpesCampus({
      alDoble: () => void hablar(),
      pasosEntre: (desde, hasta) => horasPasos.filter((t) => t >= desde && t <= hasta).length,
      registrar,
    });
  });
  void Promise.all([movimiento, orientacion]).then(([conMovimiento, conOrientacion]) => {
    addEventListener("devicemotion", alMover);
    if (conOrientacion === "granted") {
      addEventListener("deviceorientation", alOrientar);
    }
    // En el campus el botón no abre la escucha: se habla solo con dos golpecitos atrás.
    boton.textContent = "Guía en curso";
    // "Mirando al fondo" = el rumbo al terminar la bienvenida (el presentador ya soltó los permisos y se acomodó).
    // Si iOS no avisa el fin, a los 8 s de empezarla. Una sola vez: lo primero que llegue.
    let tomada = false;
    const referenciaDeBienvenida = () => {
      if (tomada) return;
      tomada = true;
      tomarReferencia();
    };
    // Con el destino de la landing: se pide la ruta al terminar la bienvenida (si no, la respuesta la cortaría).
    let partio = false;
    const partir = () => {
      if (partio || !DESTINO_LANDING || fase !== "libre" || recorrido) return;
      partio = true;
      pedidoActual += 1;
      fase = "buscando";
      void irA(DESTINO_LANDING, pedidoActual);
    };
    const alTerminarBienvenida = () => {
      referenciaDeBienvenida();
      partir();
    };
    if (DESTINO_LANDING && conMovimiento) {
      // Con el destino de la landing no hay bienvenida: la intro es la del recorrido («Vamos a X, a N metros. El camino
      // parte hacia…»). Antes se decía también «Vamos a X. Busco tu ubicación…» y la intro salía dos veces.
      referenciaDeBienvenida();
      partir();
      return;
    }
    decir(conMovimiento ? bienvenida() : SIN_SENSOR, { cortar: true, alTerminar: alTerminarBienvenida });
    setTimeout(partir, RESPALDO_REFERENCIA_MS);
    setTimeout(referenciaDeBienvenida, RESPALDO_REFERENCIA_MS);
  });
}

// El botón: un toque empieza o abre la escucha; una pulsación larga vuelve a tomar "mirando al fondo".
let temporizadorLargo: ReturnType<typeof setTimeout> | null = null;
/** La pulsación en curso fue larga: el click que iOS manda al soltar no abre la escucha. */
let fueLarga = false;
const soltar = () => {
  if (temporizadorLargo !== null) clearTimeout(temporizadorLargo);
  temporizadorLargo = null;
};
boton.style.setProperty("-webkit-touch-callout", "none"); // sin el menú de iOS al mantener apretado
boton.style.userSelect = "none";
boton.addEventListener("contextmenu", (e) => e.preventDefault());
boton.addEventListener("pointerdown", () => {
  fueLarga = false;
  soltar();
  return; // en el campus no hay pulsación larga (sin brújula no hay referencia que tomar)
  temporizadorLargo = setTimeout(() => {
    temporizadorLargo = null;
    fueLarga = true;
    tomarReferencia();
    decirUrgente(LISTA_REFERENCIA);
  }, PULSACION_LARGA_MS);
});
for (const tipo of ["pointerup", "pointercancel", "pointerleave"] as const) boton.addEventListener(tipo, soltar);
boton.addEventListener("click", () => {
  if (fueLarga) {
    fueLarga = false;
    return;
  }
  if (!empezado) empezar(); // después, el botón no hace nada: se habla con dos golpecitos atrás
});
setInterval(mostrarEstado, 500);
mostrarEstado();
