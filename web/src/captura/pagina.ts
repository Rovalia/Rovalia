// Página de captura: graba el acelerómetro mientras la persona sigue el protocolo (PASOS) y guarda un JSON.
import { archivo, frecuenciaHz, mayorSalto, muestra, nombreArchivo, PASOS, type Muestra, type Paso, type Tramo } from "./golpes";

type SensorGenerico = EventTarget & { x?: number; y?: number; z?: number; start(): void; stop(): void };
type ClaseSensor = new (o: { frequency: number }) => SensorGenerico;

const CUENTA_REGRESIVA_S = 5;
const tramos: Tramo[] = [];
let grabando = false;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const estado = $<HTMLElement>(".estado");
const lista = $<HTMLElement>(".pasos");
const hechos = $<HTMLElement>(".hechos");

let audio: AudioContext | null = null;
function pitido(hz: number, ms: number) {
  audio ??= new AudioContext();
  const osc = audio.createOscillator();
  const gan = audio.createGain();
  osc.frequency.value = hz;
  gan.gain.value = 0.3;
  osc.connect(gan).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + ms / 1000);
}
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** iOS pide permiso para el sensor dentro de un toque. */
async function pedirPermiso(): Promise<boolean> {
  const DM = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (!DM?.requestPermission) return true;
  try {
    return (await DM.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

async function grabar(paso: Paso) {
  if (grabando) return;
  grabando = true;
  audio ??= new AudioContext();
  void audio.resume();
  if (!(await pedirPermiso())) {
    estado.textContent = "Sin permiso para el sensor de movimiento.";
    grabando = false;
    return;
  }
  let pantalla: { release(): Promise<void> } | null = null;
  try {
    pantalla = await (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen") ?? null;
  } catch {
    // sin Wake Lock: la pantalla puede apagarse, pero el sensor sigue mientras la página esté visible
  }

  for (let s = CUENTA_REGRESIVA_S; s > 0; s--) {
    estado.textContent = `${paso.etiqueta}: empieza en ${s}… Pon el celular al pecho.`;
    pitido(660, 80);
    await esperar(1000);
  }

  const movimiento: Muestra[] = [];
  const movimientoLineal: Muestra[] = [];
  const acelerometro: Muestra[] = [];
  const t0 = performance.now();
  const alMover = (e: DeviceMotionEvent) => {
    const t = performance.now() - t0;
    const g = e.accelerationIncludingGravity;
    if (g) movimiento.push(muestra(t, g.x, g.y, g.z));
    const a = e.acceleration;
    if (a && a.x !== null) movimientoLineal.push(muestra(t, a.x, a.y, a.z));
  };
  window.addEventListener("devicemotion", alMover);

  let sensor: SensorGenerico | null = null;
  const Acelerometro = (globalThis as { Accelerometer?: ClaseSensor }).Accelerometer;
  if (Acelerometro) {
    try {
      sensor = new Acelerometro({ frequency: 200 });
      const s = sensor;
      s.addEventListener("reading", () => acelerometro.push(muestra(performance.now() - t0, s.x, s.y, s.z)));
      s.addEventListener("error", () => {});
      s.start();
    } catch {
      sensor = null;
    }
  }

  pitido(880, 300);
  navigator.vibrate?.(200);
  const fin = t0 + paso.segundos * 1000;
  while (performance.now() < fin) {
    const falta = Math.ceil((fin - performance.now()) / 1000);
    estado.textContent = `Grabando "${paso.etiqueta}": faltan ${falta} s. ${paso.indicacion}`;
    await esperar(500);
  }
  window.removeEventListener("devicemotion", alMover);
  sensor?.stop();
  pitido(880, 150);
  await esperar(250);
  pitido(880, 150);
  navigator.vibrate?.([150, 100, 150]);
  void pantalla?.release();

  const tramo: Tramo = {
    id: paso.id, etiqueta: paso.etiqueta, inicio: new Date().toISOString(),
    duracionMs: Math.round(performance.now() - t0), movimiento, movimientoLineal, acelerometro,
  };
  tramos.push(tramo);
  const serie = acelerometro.length ? acelerometro : movimiento;
  const resumen = `${paso.etiqueta}: ${serie.length} lecturas, ${frecuenciaHz(serie)} por segundo, salto mayor ${mayorSalto(serie)} m/s².`;
  estado.textContent = serie.length ? `Listo. ${resumen}` : "No llegaron lecturas del sensor en este celular.";
  const li = document.createElement("li");
  li.textContent = resumen;
  hechos.append(li);
  grabando = false;
}

function guardar(): File {
  return new File([archivo(tramos, navigator.userAgent)], nombreArchivo(new Date()), { type: "application/json" });
}

for (const paso of PASOS) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = `${paso.etiqueta} (${paso.segundos} s)`;
  b.addEventListener("click", () => void grabar(paso));
  const p = document.createElement("p");
  p.textContent = paso.indicacion;
  li.append(b, p);
  lista.append(li);
}

$<HTMLButtonElement>(".descargar").addEventListener("click", () => {
  if (!tramos.length) return void (estado.textContent = "Todavía no hay nada grabado.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(guardar());
  a.download = nombreArchivo(new Date());
  a.click();
});

$<HTMLButtonElement>(".compartir").addEventListener("click", async () => {
  if (!tramos.length) return void (estado.textContent = "Todavía no hay nada grabado.");
  const f = guardar();
  if (!navigator.canShare?.({ files: [f] })) return void (estado.textContent = "Este navegador no puede compartir archivos; usa Descargar.");
  try {
    await navigator.share({ files: [f], title: f.name });
  } catch {
    // la persona cerró el menú de compartir
  }
});
