// Demo del salón (una sola vez, en la hackathon): de un punto fijo a varios destinos, con pasos y rumbo sobre la ruta,
// y la cámara siempre encendida para avisar obstáculos.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md. No toca la guía: solo importa sus módulos.
// Parámetros: ?desde=R1 (o un puesto) · ?perfil=normal|neuro|silla|mayor|ciego · ?paso=0.65 (m) · ?brujula=no
import { crearTono, elegirVoz } from "../guia/audio";
import { abrirCamara, capturar, cerrarCamara } from "../guia/camara";
import { DetectorLocal } from "../guia/detectorLocal";
import { crearEscucha, fraseDeErrorEscucha } from "../guia/escucha";
import { crearRelojLecturas, intervaloMs, sensorGolpes } from "../guia/golpecitos";
import { crearGuia } from "../guia/orientacion";
import { destinoDe, type Destino } from "./destinos";
import { crearDetectorPasos } from "./pasos";
import { conA, crearRecorrido, paraVoz } from "./recorrido";
import { normalizar, promedioCircular, rumboDelCelular } from "./rumbo";
import { FRASES_ERROR, pedirRuta } from "./ruta";

const parametros = new URLSearchParams(location.search);
const PERFIL = parametros.get("perfil") ?? "normal";
const LARGO_PASO = Number(parametros.get("paso")) || 0.65;
const CON_BRUJULA = parametros.get("brujula") !== "no";
const DESDE = (parametros.get("desde") ?? "R1").toUpperCase();
/** El rumbo promedia las lecturas de este último lapso. */
const VENTANA_RUMBO_MS = 500;
/** La cámara mira un cuadro cada esto (como la guía). */
const CADENCIA_MS = 250;
/** Tras estos cuadros fallidos seguidos, la cámara se apaga. */
const FALLOS_PARA_APAGAR = 5;

const NO_CONOZCO =
  "No conozco ese lugar del salón. Puedes pedir la zona silenciosa, la peluquería, el escenario o un puesto, como el A 47.";
const SIN_SENSOR = "Sin permiso para el sensor de movimiento no puedo contar tus pasos ni oír los golpecitos.";
const CAMARA_NO_FUNCIONA = "La cámara no está funcionando; sigo con los pasos.";
const bienvenida = () =>
  `${DESDE === "R1" ? "Estás junto al escenario" : `Estás en ${paraVoz(DESDE)}`}, mirando hacia el fondo del salón. ` +
  "Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir.";

const boton = document.querySelector<HTMLButtonElement>("#boton")!;
const frase = document.querySelector<HTMLElement>("#frase")!;
const estado = document.querySelector<HTMLElement>("#estado")!;
const video = document.querySelector<HTMLVideoElement>("#video")!;

// Voz: las frases se encolan (en la demo cada una importa); `cortar` vacía la cola primero.
let voz: SpeechSynthesisVoice | null = null;
const elegir = () => (voz = elegirVoz(speechSynthesis.getVoices()));
elegir();
speechSynthesis.addEventListener("voiceschanged", elegir);
function decir(texto: string, cortar = false) {
  frase.textContent = texto;
  if (cortar) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  if (voz) u.voice = voz;
  u.lang = voz?.lang ?? "es-CL";
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

// Pitido de proximidad de la cámara y tono corto de "te escucho".
const tono = crearTono();

// Rumbo: hacia dónde apunta la cámara (alpha, beta, gamma), no la brújula. 0 = hacia el fondo (la lectura al empezar).
const lecturas: { t: number; g: number }[] = [];
let referencia: number | null = null;
function alOrientar(e: DeviceOrientationEvent) {
  const g = rumboDelCelular(e);
  if (g === null) return;
  const t = performance.now();
  lecturas.push({ t, g });
  if (empezado && referencia === null) referencia = g; // las lecturas llegaron tarde: la primera sirve de referencia
  while (t - lecturas[0].t > VENTANA_RUMBO_MS) lecturas.shift();
}
const rumboCelular = () => promedioCircular(lecturas.map((l) => l.g));
function rumboActual(): number | null {
  if (!CON_BRUJULA || referencia === null) return null;
  const b = rumboCelular();
  return b === null ? null : normalizar(b - referencia);
}

// Pasos y recorrido.
let recorrido: ReturnType<typeof crearRecorrido> | null = null;
let escuchando = false;
let nPasos = 0;
/** Pasos desde que se pidió la ruta actual: los que avanzaron y los que no (diagnóstico). */
let avanzados = 0;
let desviados = 0;
/** Hora (performance.now) de la última lectura de devicemotion; null si no llegó ninguna. */
let ultimaLectura: number | null = null;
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
  if (!detector.leer(reloj(m.timeStamp, intervaloMs(m.interval)), eje.x, eje.y, eje.z, vertical) || escuchando) return;
  nPasos += 1;
  if (recorrido) {
    const antes = recorrido.recorrido;
    for (const f of recorrido.paso(rumboActual())) decir(f);
    if (recorrido.recorrido > antes) avanzados += 1;
    else desviados += 1;
  }
  mostrarEstado();
}

function mostrarEstado() {
  const r = rumboActual();
  const avance = recorrido ? `${recorrido.recorrido.toFixed(1)} / ${recorrido.largo.toFixed(1)} m` : "sin ruta";
  const rumbo = r === null ? "sin rumbo" : `rumbo ${Math.round(r)}°`;
  const sensor = ultimaLectura === null ? "sin sensor" : `sensor ${((performance.now() - ultimaLectura) / 1000).toFixed(1)} s`;
  estado.textContent =
    `${nPasos} pasos (${avanzados} avanzan / ${desviados} no) · ${avance} · ${rumbo} · ${sensor} · ` +
    `cámara ${camaraActiva ? "on" : "off"} · paso ${LARGO_PASO} m · perfil ${PERFIL}`;
}

// Cámara (spec §5 bis): el modelo del celular y la lógica de la guía; solo dice lo urgente, para no tapar la ruta.
const guia = crearGuia();
let camaraActiva = false;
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
  decir(CAMARA_NO_FUNCIONA);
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

async function ciclo(detectorCamara: DetectorLocal) {
  let fallosSeguidos = 0;
  while (camaraActiva) {
    const inicio = performance.now();
    try {
      const cuadro = await capturar(video);
      const dets = await detectorCamara.detectar(cuadro);
      if (!camaraActiva) break;
      const m = guia.decidir(dets, performance.now());
      tono.actualizar(escuchando ? null : m.tono); // el pitido se pausa mientras escucha
      if (m.frase && m.urgente && !escuchando) decir(m.frase, true);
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

// Pedidos.
const escucha = crearEscucha();
/** Cada vez que se abre la escucha sube: un pedido de ruta viejo no pisa al nuevo. */
let pedidoActual = 0;
async function hablar() {
  if (escuchando) return escucha.cancelar();
  escuchando = true;
  pedidoActual += 1;
  speechSynthesis.cancel();
  tono.actualizar(null);
  tono.avisoEscucha();
  frase.textContent = "Te escucho…";
  const r = await escucha.escuchar();
  escuchando = false;
  if ("error" in r) {
    const f = fraseDeErrorEscucha(r.error);
    if (f) decir(f);
    return;
  }
  await pedir(r.textos, pedidoActual);
}

async function pedir(textos: string[], pedido: number) {
  const destino = textos.map(destinoDe).find((d): d is Destino => d !== null);
  if (!destino) return decir(NO_CONOZCO);
  try {
    const origen = recorrido?.codigoActual() ?? DESDE;
    decir(`Buscando el camino ${conA(destino.nombre)}…`);
    const r = await pedirRuta(origen, destino.codigo, PERFIL);
    if (pedido !== pedidoActual) return;
    if ("error" in r) return decir(FRASES_ERROR[r.error]);
    recorrido = crearRecorrido({ ruta: r.ruta, origen, destino: destino.codigo, nombre: destino.nombre, largoPaso: LARGO_PASO });
    avanzados = desviados = 0;
    decir(recorrido.inicio(rumboActual()), true);
    mostrarEstado();
  } catch {
    decir(FRASES_ERROR.otro);
  }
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
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  void encenderCamara(); // también dentro del toque; no se espera: la ruta no depende de la cámara
  golpes.vigilar(() => void hablar());
  void Promise.all([movimiento, orientacion]).then(([conMovimiento, conOrientacion]) => {
    addEventListener("devicemotion", alMover);
    if (conOrientacion === "granted") {
      addEventListener("deviceorientation", alOrientar);
    }
    boton.textContent = "Hablar";
    decir(conMovimiento ? bienvenida() : SIN_SENSOR, true);
    // "Mirando al fondo" = el rumbo del celular cuando ya llegaron lecturas.
    setTimeout(() => {
      referencia = rumboCelular() ?? referencia;
      mostrarEstado();
    }, 700);
  });
}

boton.addEventListener("click", () => (empezado ? void hablar() : empezar()));
setInterval(mostrarEstado, 500);
mostrarEstado();
