// Voz de ElevenLabs para el visor del salón y del campus, sonando por Web Audio: el mismo contexto que el pitido de
// proximidad. En el iPhone, el pitido (Web Audio) cortaba la voz del navegador (séptima prueba del salón); por un solo
// contexto, la voz y el pitido se mezclan y el pitido puede volver a venir encendido.
//
// Se enchufa a la cola de salon/voz.ts como si fuera la síntesis del navegador (speak, cancel, speaking, pending y los
// avisos de cada frase), así las prioridades de la cola (ruta, urgente, siguienteAhora) no cambian. Si el audio de
// ElevenLabs no llega en `ESPERA_MS`, falla, o el contexto no se puede reanudar, esa frase la dice la voz del navegador
// (el respaldo). El audio de cada frase se guarda (se repiten: «Vas bien», «Alto»…) y se puede pedir antes de que
// toque decirla (`precargar`). Sin DOM: el audio, el contexto, el respaldo y el reloj se inyectan.
import type { AvisosEnunciado, Sintesis } from "./voz";

/** Lo que la cola le pasa a `speak`: el texto y a quién avisar. */
export type Enunciado = { texto: string; avisos: AvisosEnunciado };

/** Lo que se usa de Web Audio (así se prueba sin navegador). */
export type ContextoNube = {
  readonly state: string;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  decodeAudioData(datos: ArrayBuffer): Promise<AudioBuffer>;
  createBuffer(canales: number, largo: number, frecuencia: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
};

export type OpcionesNube<R> = {
  /** El audio (mp3) de la frase: ElevenLabs, por la función `voz` de Supabase. */
  obtener: (texto: string) => Promise<ArrayBuffer>;
  /** El contexto compartido con el pitido (null: el navegador no tiene Web Audio). */
  contexto: () => ContextoNube | null;
  /** La voz del navegador, para cuando ElevenLabs no llega. */
  respaldo: { sintesis: Sintesis<R>; crearEnunciado: (texto: string, avisos: AvisosEnunciado) => R };
  /** Diagnóstico para la bitácora del presentador. */
  registrar?: (evento: string) => void;
  programar?: (fn: () => void, ms: number) => () => void;
};

/** Si el audio de una frase no llega en esto, esa frase la dice la voz del navegador (el audio igual se guarda). */
export const ESPERA_MS = 2500;
/** Lo que se espera a que el contexto se reanude (tras el micrófono, iOS lo deja interrumpido). */
export const REANUDAR_MS = 800;
/** Frases con el audio guardado (las más recientes). */
export const MEMORIA = 80;
/** Lo que una frase puede tardar de más antes de empezar a sonar: la cola lo suma a su plazo (`crearVoz`). */
export const ESPERA_MAXIMA_MS = ESPERA_MS + REANUDAR_MS;

const programarNavegador = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export function crearSintesisNube<R>({
  obtener,
  contexto,
  respaldo,
  registrar = () => {},
  programar = programarNavegador,
}: OpcionesNube<R>) {
  /** Audio decodificado por texto; el orden de inserción es el de uso (se borra el más viejo). */
  const memoria = new Map<string, Promise<AudioBuffer>>();
  /** Sube con cada speak y cada cancel: lo que llega de un pedido anterior se descarta. */
  let turno = 0;
  let buscando = false;
  let fuente: AudioBufferSourceNode | null = null;
  /** La frase en curso la está diciendo la voz del navegador (y su enunciado, para que no se suelte). */
  let enRespaldo: R | null = null;

  const aTiempo = <T>(p: Promise<T>, ms: number, motivo: string) =>
    new Promise<T>((ok, mal) => {
      const cancelar = programar(() => mal(new Error(motivo)), ms);
      p.then(
        (v) => {
          cancelar();
          ok(v);
        },
        (e) => {
          cancelar();
          mal(e);
        },
      );
    });

  function audioDe(texto: string, c: ContextoNube): Promise<AudioBuffer> {
    const guardado = memoria.get(texto);
    if (guardado) {
      memoria.delete(texto);
      memoria.set(texto, guardado);
      return guardado;
    }
    const p = obtener(texto).then((mp3) => c.decodeAudioData(mp3));
    p.catch(() => {
      if (memoria.get(texto) === p) memoria.delete(texto); // un fallo no queda guardado: la próxima vez se pide otra vez
    });
    memoria.set(texto, p);
    if (memoria.size > MEMORIA) memoria.delete(memoria.keys().next().value!);
    return p;
  }

  async function andando(c: ContextoNube): Promise<boolean> {
    if (c.state === "running") return true;
    try {
      await aTiempo(c.resume(), REANUDAR_MS, "audio_suspendido");
    } catch {
      // se mira el estado igual
    }
    return c.state === "running";
  }

  function conRespaldo(u: Enunciado, mio: number) {
    const r = respaldo.crearEnunciado(u.texto, {
      empezar: () => {
        if (mio === turno) u.avisos.empezar();
      },
      terminar: () => {
        if (mio !== turno) return;
        enRespaldo = null;
        u.avisos.terminar();
      },
      fallar: () => {
        if (mio !== turno) return;
        enRespaldo = null;
        u.avisos.fallar();
      },
    });
    enRespaldo = r;
    try {
      respaldo.sintesis.resume?.();
      respaldo.sintesis.speak(r);
    } catch {
      enRespaldo = null;
      u.avisos.fallar();
    }
  }

  async function decir(u: Enunciado, mio: number) {
    const c = contexto();
    let audio: AudioBuffer;
    try {
      if (!c) throw new Error("sin_web_audio");
      audio = await aTiempo(audioDe(u.texto, c), ESPERA_MS, "elevenlabs_lenta");
      if (mio !== turno) return;
      if (!(await andando(c))) throw new Error("audio_suspendido");
    } catch (e) {
      if (mio !== turno) return;
      registrar(`voz nube: ${(e as Error)?.message ?? "error"} → navegador`);
      buscando = false;
      return conRespaldo(u, mio);
    }
    if (mio !== turno) return;
    const src = c.createBufferSource();
    src.buffer = audio;
    src.connect(c.destination);
    src.onended = () => {
      if (fuente !== src) return; // cortada: la cola ya la soltó
      fuente = null;
      u.avisos.terminar();
    };
    fuente = src;
    buscando = false;
    try {
      src.start();
    } catch {
      fuente = null;
      return conRespaldo(u, mio);
    }
    u.avisos.empezar();
  }

  const sintesis: Sintesis<Enunciado> = {
    speak(u) {
      const mio = ++turno;
      buscando = true;
      void decir(u, mio);
    },
    cancel() {
      turno += 1;
      buscando = false;
      const f = fuente;
      fuente = null;
      try {
        f?.stop();
      } catch {
        // ya había terminado
      }
      if (enRespaldo !== null) {
        enRespaldo = null;
        respaldo.sintesis.cancel();
      }
    },
    get speaking() {
      return fuente !== null || (enRespaldo !== null && respaldo.sintesis.speaking);
    },
    get pending() {
      return buscando || (enRespaldo !== null && respaldo.sintesis.pending);
    },
  };

  return {
    sintesis,
    crearEnunciado: (texto: string, avisos: AvisosEnunciado): Enunciado => ({ texto, avisos }),
    /** Pide el audio de una frase que va a decirse pronto (encolada detrás de otra). */
    precargar(texto: string) {
      const c = contexto();
      if (c) audioDe(texto, c).catch(() => {});
    },
    /** Dentro del toque de empezar: iOS solo deja sonar Web Audio si se reanuda (y suena algo) dentro de un gesto. */
    preparar() {
      const c = contexto();
      if (!c) return;
      void c.resume().catch(() => {});
      try {
        const src = c.createBufferSource();
        src.buffer = c.createBuffer(1, 1, 22050);
        src.connect(c.destination);
        src.start();
      } catch {
        // sin audio todavía: el pitido y la primera frase lo vuelven a intentar
      }
    },
  };
}
