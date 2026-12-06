// Voz (síntesis del navegador) y tono paneado (Web Audio).
import type { Mensaje } from "./tipos";

export type Voz = {
  /** `urgente`: corta la frase en curso (obstáculos y avisos); si no, se descarta si ya se está hablando. */
  decir(frase: string, urgente?: boolean): void;
  /** Corta lo que se esté diciendo. */
  callar(): void;
  /** Nombre de la voz elegida. */
  readonly voz: string;
  /** Idioma de la voz elegida (p. ej. "es-CL"). */
  readonly lang: string;
};

export type Tono = {
  actualizar(t: Mensaje["tono"]): void;
  detener(): void;
  /** Llamar dentro de un gesto del usuario: algunos navegadores solo permiten audio desde ahí. */
  preparar?(): void;
};

type VozSistema = Pick<SpeechSynthesisVoice, "name" | "lang">;

/** Primera voz es-CL, si no cualquier es-*, si no la primera disponible. */
export function elegirVoz<V extends VozSistema>(voces: readonly V[]): V | null {
  const lang = (v: V) => v.lang.toLowerCase().replace("_", "-");
  return (
    voces.find((v) => lang(v).startsWith("es-cl")) ??
    voces.find((v) => lang(v).startsWith("es")) ??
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
    get voz() {
      return elegida?.name ?? "la voz del sistema";
    },
    get lang() {
      // Sin lista de voces (todavía) el navegador usa u.lang = es-CL.
      return elegida?.lang ?? "es-CL";
    },
  };
}

const FRECUENCIA = 880;
const PULSO_MS = 80;

export function crearTono(): Tono {
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let pan = 0;
  let intervalo = 0;

  const contexto = () => {
    if (!ctx && typeof AudioContext !== "undefined") ctx = new AudioContext();
    return ctx;
  };

  const pulso = () => {
    const c = contexto();
    if (!c) return;
    const osc = c.createOscillator();
    const gan = c.createGain();
    const paneo = c.createStereoPanner();
    osc.frequency.value = FRECUENCIA;
    paneo.pan.value = pan;
    const t = c.currentTime;
    gan.gain.setValueAtTime(0, t);
    gan.gain.linearRampToValueAtTime(0.3, t + 0.005);
    gan.gain.setValueAtTime(0.3, t + PULSO_MS / 1000 - 0.01);
    gan.gain.linearRampToValueAtTime(0, t + PULSO_MS / 1000);
    osc.connect(gan).connect(paneo).connect(c.destination);
    osc.start(t);
    osc.stop(t + PULSO_MS / 1000);
  };

  const parar = () => {
    if (timer) clearInterval(timer);
    timer = null;
    intervalo = 0;
  };

  return {
    preparar() {
      void contexto()?.resume();
    },
    actualizar(t) {
      if (!t) return parar();
      pan = t.pan;
      if (t.intervaloMs !== intervalo) {
        parar();
        intervalo = t.intervaloMs;
        pulso();
        timer = setInterval(pulso, intervalo);
      }
    },
    detener: parar,
  };
}
