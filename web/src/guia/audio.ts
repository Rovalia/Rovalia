// Voz (síntesis del navegador) y pitido de proximidad (Web Audio).
import type { Tono } from "./tipos";

export type Voz = {
  /** `urgente`: corta la frase en curso (obstáculos y avisos); si no, se descarta si ya se está hablando. */
  decir(frase: string, urgente?: boolean): void;
  /** Corta lo que se esté diciendo. */
  callar(): void;
  /** Si está diciendo algo (o tiene algo por decir). */
  readonly hablando: boolean;
  /** Nombre de la voz elegida. */
  readonly voz: string;
  /** Idioma de la voz elegida (p. ej. "es-CL"). */
  readonly lang: string;
};

type VozSistema = Pick<SpeechSynthesisVoice, "name" | "lang"> & { localService?: boolean };

/**
 * Prefiere las voces instaladas en el teléfono (`localService`): las que se generan en internet
 * se quedan mudas sin conexión. En orden: es-CL instalada, español instalada, es-CL, español,
 * cualquier voz instalada, la primera.
 */
export function elegirVoz<V extends VozSistema>(voces: readonly V[]): V | null {
  const lang = (v: V) => v.lang.toLowerCase().replace("_", "-");
  const local = (v: V) => v.localService !== false;
  return (
    voces.find((v) => local(v) && lang(v).startsWith("es-cl")) ??
    voces.find((v) => local(v) && lang(v).startsWith("es")) ??
    voces.find((v) => lang(v).startsWith("es-cl")) ??
    voces.find((v) => lang(v).startsWith("es")) ??
    voces.find(local) ??
    voces[0] ??
    null
  );
}

export function crearVoz(): Voz {
  const sintesis = typeof speechSynthesis !== "undefined" ? speechSynthesis : null;
  let elegida: SpeechSynthesisVoice | null = null;
  const actualizar = () => {
    elegida = sintesis ? elegirVoz(sintesis.getVoices()) : null;
  };
  actualizar();
  sintesis?.addEventListener?.("voiceschanged", actualizar);

  return {
    decir(frase, urgente = false) {
      if (!sintesis) return;
      if (urgente) {
        sintesis.cancel();
      } else if (sintesis.speaking || sintesis.pending) {
        // No se encola: una frase vieja describiría algo que ya pasó. La guía la repite luego si sigue vigente.
        return;
      }
      const u = new SpeechSynthesisUtterance(frase);
      if (elegida) u.voice = elegida;
      u.lang = elegida?.lang ?? "es-CL";
      u.rate = 1.1;
      sintesis.speak(u);
    },
    callar() {
      sintesis?.cancel();
    },
    get hablando() {
      return Boolean(sintesis && (sintesis.speaking || sintesis.pending));
    },
    get voz() {
      return elegida?.name ?? "la voz del sistema";
    },
    get lang() {
      // Sin lista de voces (todavía) el navegador usa u.lang = es-CL.
      return elegida?.lang ?? "es-CL";
    },
  };
}

/**
 * La voz de la guía, que recuerda la última frase dicha (de la cámara, la navegación o un aviso): "repite". Una frase no
 * urgente con la voz ocupada no se recuerda: `crearVoz` la descarta, y "repite" no debe repetir algo que nunca se oyó.
 */
export function vozConMemoria(v: Voz): Voz & { ultimaFrase(): string | null } {
  let ultima: string | null = null;
  return {
    decir(frase, urgente) {
      if (urgente || !v.hablando) ultima = frase;
      v.decir(frase, urgente);
    },
    callar: () => v.callar(),
    get hablando() {
      return v.hablando;
    },
    get voz() {
      return v.voz;
    },
    get lang() {
      return v.lang;
    },
    ultimaFrase: () => ultima,
  };
}

/** Reproduce el pitido de proximidad. */
export type ReproductorTono = {
  /** El tono de este cuadro; null lo calla. Llamarlo en cada cuadro no agrega pitidos: el ritmo lo da `intervaloMs`. */
  actualizar(t: Tono | null): void;
  detener(): void;
  /** Llamar dentro de un gesto del usuario: algunos navegadores solo permiten audio desde ahí. */
  preparar(): void;
  /** Un tono corto, distinto del pitido de proximidad: la guía empieza a escuchar. */
  avisoEscucha(): void;
};

/** Lo que suena, aparte del ritmo (así el ritmo se prueba sin Web Audio). */
export type Sonido = {
  pulso(pan: number): void;
  /** Tono continuo; si ya suena, solo cambia el paneo. */
  continuo(pan: number): void;
  /** Corta el tono continuo. */
  silencio(): void;
  preparar(): void;
  /** Tono corto de "escuchando": 1320 Hz, 120 ms, al centro. */
  aviso(): void;
};

const FRECUENCIA = 880;
const PULSO_MS = 80;
const FRECUENCIA_AVISO = 1320;
const AVISO_MS = 120;
const VOLUMEN = 0.3;
const VOLUMEN_CONTINUO = 0.2;

/**
 * Un AudioContext que se crea recién al pedirlo, y uno solo. El visor del salón y del campus le pasa el mismo al pitido
 * y a la voz de ElevenLabs: en el iPhone, el pitido por Web Audio cortaba la voz del navegador; por un solo contexto,
 * la voz y el pitido se mezclan.
 */
export function contextoPerezoso(): () => AudioContext | null {
  let ctx: AudioContext | null = null;
  return () => {
    if (!ctx && typeof AudioContext !== "undefined") ctx = new AudioContext();
    return ctx;
  };
}

export function sonidoWebAudio(contexto: () => AudioContext | null = contextoPerezoso()): Sonido {
  let continuo: { osc: OscillatorNode; gan: GainNode; paneo: StereoPannerNode } | null = null;

  /** Un pitido corto en el contexto que ya suena. */
  const pitido = (c: AudioContext, hz: number, ms: number, pan: number) => {
    const osc = c.createOscillator();
    const gan = c.createGain();
    const paneo = c.createStereoPanner();
    osc.frequency.value = hz;
    paneo.pan.value = pan;
    const t = c.currentTime;
    gan.gain.setValueAtTime(0, t);
    gan.gain.linearRampToValueAtTime(VOLUMEN, t + 0.005);
    gan.gain.setValueAtTime(VOLUMEN, t + ms / 1000 - 0.01);
    gan.gain.linearRampToValueAtTime(0, t + ms / 1000);
    osc.connect(gan).connect(paneo).connect(c.destination);
    osc.start(t);
    osc.stop(t + ms / 1000);
  };

  return {
    preparar() {
      void contexto()?.resume().catch(() => {});
    },
    pulso(pan) {
      const c = contexto();
      if (!c) return;
      if (c.state !== "running") {
        // Suspendido o interrumpido: el reloj está congelado y los pitidos se acumularían.
        void c.resume().catch(() => {});
        return;
      }
      pitido(c, FRECUENCIA, PULSO_MS, pan);
    },
    aviso() {
      const c = contexto();
      if (!c) return;
      // Uno solo: si el contexto estaba suspendido, suena apenas se reanuda.
      if (c.state !== "running") void c.resume().catch(() => {});
      pitido(c, FRECUENCIA_AVISO, AVISO_MS, 0);
    },
    continuo(pan) {
      const c = contexto();
      if (!c) return;
      if (c.state !== "running") {
        // Suspendido o interrumpido: el reloj está congelado y los pitidos se acumularían.
        void c.resume().catch(() => {});
        return;
      }
      if (continuo) {
        continuo.paneo.pan.setTargetAtTime(pan, c.currentTime, 0.05);
        return;
      }
      const osc = c.createOscillator();
      const gan = c.createGain();
      const paneo = c.createStereoPanner();
      osc.frequency.value = FRECUENCIA;
      gan.gain.setValueAtTime(0, c.currentTime);
      gan.gain.linearRampToValueAtTime(VOLUMEN_CONTINUO, c.currentTime + 0.01);
      paneo.pan.value = pan;
      osc.connect(gan).connect(paneo).connect(c.destination);
      osc.start();
      continuo = { osc, gan, paneo };
    },
    silencio() {
      const c = continuo && contexto();
      if (!continuo || !c) return;
      const t = c.currentTime;
      continuo.gan.gain.setTargetAtTime(0, t, 0.01);
      continuo.osc.stop(t + 0.05);
      continuo = null;
    },
  };
}

/**
 * Pitido de proximidad. El próximo pitido se programa desde el último (`ultimoPulso + intervaloMs`):
 * si el objeto se acerca, se adelanta; si el tono se actualiza en cada cuadro, no se agregan pitidos.
 */
export function crearTono(
  sonido: Sonido = sonidoWebAudio(),
  ahora: () => number = () => performance.now(),
): ReproductorTono {
  let actual: Tono | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ultimoPulso = -Infinity;

  const cancelar = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const programar = () => {
    cancelar();
    if (!actual || actual.intervaloMs === 0) return;
    const espera = ultimoPulso + actual.intervaloMs - ahora();
    if (espera <= 0) pulsar();
    else timer = setTimeout(pulsar, espera);
  };

  function pulsar() {
    timer = null;
    if (!actual || actual.intervaloMs === 0) return;
    sonido.pulso(actual.pan);
    ultimoPulso = ahora();
    programar();
  }

  const detener = () => {
    cancelar();
    actual = null;
    sonido.silencio();
  };

  return {
    preparar: () => sonido.preparar(),
    avisoEscucha: () => sonido.aviso(),
    actualizar(t) {
      if (!t || !(t.intervaloMs >= 0)) return detener();
      const eraContinuo = actual?.intervaloMs === 0;
      actual = t;
      if (t.intervaloMs === 0) {
        cancelar();
        sonido.continuo(t.pan);
        return;
      }
      if (eraContinuo) sonido.silencio();
      programar();
    },
    detener,
  };
}
