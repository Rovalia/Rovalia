// Demo del salón (una sola vez, en la hackathon): de un punto fijo a varios destinos, con pasos y brújula sobre la ruta.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md. No toca la guía: solo importa sus módulos.
// Parámetros: ?desde=R1 (o un puesto) · ?perfil=normal|neuro|silla|mayor|ciego · ?paso=0.65 (m) · ?brujula=no
import { elegirVoz } from "../guia/audio";
import { crearEscucha, fraseDeErrorEscucha } from "../guia/escucha";
import { crearRelojLecturas, intervaloMs, sensorGolpes } from "../guia/golpecitos";
import { destinoDe, type Destino } from "./destinos";
import { crearDetectorPasos } from "./pasos";
import { conA, crearRecorrido, paraVoz } from "./recorrido";
import { lecturaBrujula, normalizar, promedioCircular } from "./rumbo";
import { FRASES_ERROR, pedirRuta } from "./ruta";

const parametros = new URLSearchParams(location.search);
const PERFIL = parametros.get("perfil") ?? "normal";
const LARGO_PASO = Number(parametros.get("paso")) || 0.65;
const CON_BRUJULA = parametros.get("brujula") !== "no";
const DESDE = (parametros.get("desde") ?? "R1").toUpperCase();
/** La brújula promedia las lecturas de este último lapso. */
const VENTANA_BRUJULA_MS = 500;

const NO_CONOZCO =
  "No conozco ese lugar del salón. Puedes pedir la zona silenciosa, la peluquería, el escenario o un puesto, como el A 47.";
const SIN_SENSOR = "Sin permiso para el sensor de movimiento no puedo contar tus pasos ni oír los golpecitos.";
const bienvenida = () =>
  `${DESDE === "R1" ? "Estás junto al escenario" : `Estás en ${paraVoz(DESDE)}`}, mirando hacia el fondo del salón. ` +
  "Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir.";

const boton = document.querySelector<HTMLButtonElement>("#boton")!;
const frase = document.querySelector<HTMLElement>("#frase")!;
const estado = document.querySelector<HTMLElement>("#estado")!;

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

let audio: AudioContext | null = null;
function pitido() {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = 880;
  g.gain.value = 0.2;
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.15);
}

// Brújula: rumbo de la persona en el plano, 0 = hacia el fondo (la lectura al empezar).
const lecturas: { t: number; g: number }[] = [];
let referencia: number | null = null;
function alOrientar(e: Event) {
  const g = lecturaBrujula(e as unknown as Parameters<typeof lecturaBrujula>[0]);
  if (g === null) return;
  const t = performance.now();
  lecturas.push({ t, g });
  if (empezado && referencia === null) referencia = g; // las lecturas llegaron tarde: la primera sirve de referencia
  while (t - lecturas[0].t > VENTANA_BRUJULA_MS) lecturas.shift();
}
const brujula = () => promedioCircular(lecturas.map((l) => l.g));
function rumboActual(): number | null {
  if (!CON_BRUJULA || referencia === null) return null;
  const b = brujula();
  return b === null ? null : normalizar(b - referencia);
}

// Pasos y recorrido.
let recorrido: ReturnType<typeof crearRecorrido> | null = null;
let escuchando = false;
let nPasos = 0;
const detector = crearDetectorPasos();
const reloj = crearRelojLecturas();
function alMover(e: Event) {
  const m = e as DeviceMotionEvent;
  const a = m.acceleration;
  if (!a || a.x == null || a.y == null || a.z == null) return;
  if (!detector.leer(reloj(m.timeStamp, intervaloMs(m.interval)), a.x, a.y, a.z) || escuchando) return;
  nPasos += 1;
  for (const f of recorrido?.paso(rumboActual()) ?? []) decir(f);
  mostrarEstado();
}

function mostrarEstado() {
  const r = rumboActual();
  const avance = recorrido ? `${recorrido.recorrido.toFixed(1)} / ${recorrido.largo.toFixed(1)} m` : "sin ruta";
  const rumbo = r === null ? "sin brújula" : `rumbo ${Math.round(r)}°`;
  estado.textContent = `${nPasos} pasos · ${avance} · ${rumbo} · paso ${LARGO_PASO} m · perfil ${PERFIL}`;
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
  pitido();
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
  audio = new AudioContext();
  void audio.resume();
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  golpes.vigilar(() => void hablar());
  void Promise.all([movimiento, orientacion]).then(([conMovimiento, conOrientacion]) => {
    addEventListener("devicemotion", alMover);
    if (conOrientacion === "granted") {
      addEventListener("deviceorientation", alOrientar);
      addEventListener("deviceorientationabsolute", alOrientar);
    }
    boton.textContent = "Hablar";
    decir(conMovimiento ? bienvenida() : SIN_SENSOR, true);
    // "Mirando al fondo" = la brújula cuando ya llegaron lecturas.
    setTimeout(() => {
      referencia = brujula() ?? referencia;
      mostrarEstado();
    }, 700);
  });
}

boton.addEventListener("click", () => (empezado ? void hablar() : empezar()));
setInterval(mostrarEstado, 500);
mostrarEstado();
