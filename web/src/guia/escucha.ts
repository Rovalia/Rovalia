// web/src/guia/escucha.ts
// Escucha un pedido con el reconocedor del navegador (Web Speech API): un solo resultado, hasta 6 s, en es-CL.
// Spec: docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md §2.4
/** Cuánto se escucha, desde que empieza a llegar el audio (`onaudiostart`). */
export const ESCUCHA_MAX_MS = 6000;
/** Antes del audio (permiso del micrófono, arranque del reconocedor): pasado esto sin audio, no escuchó nada. */
export const INICIO_MAX_MS = 15_000;
/** Tras pedirle que se detenga, cuánto se espera su final antes de darlo por terminado. */
export const GRACIA_MS = 1500;

export type ErrorEscucha = "nada" | "permiso" | "sin_red" | "no_soportado" | "cancelada" | "otro";
export type ResultadoEscucha = { textos: string[] } | { error: ErrorEscucha };

const FRASES: Record<Exclude<ErrorEscucha, "cancelada">, string> = {
  nada: "No escuché nada.",
  permiso: "Necesito permiso para usar el micrófono.",
  sin_red: "Sin conexión no puedo entender pedidos por voz.",
  no_soportado: "Este navegador no entiende pedidos por voz.",
  otro: "No pude escucharte. Puedes intentar de nuevo.",
};
/** La frase de un error; null si la persona canceló (no se dice nada). */
export const fraseDeErrorEscucha = (e: ErrorEscucha): string | null => (e === "cancelada" ? null : FRASES[e]);
export const todasLasFrasesEscucha = (): string[] => Object.values(FRASES);

export function errorDeReconocedor(codigo: string): ErrorEscucha {
  switch (codigo) {
    case "no-speech":
      return "nada";
    case "not-allowed":
    case "service-not-allowed":
      return "permiso";
    case "network":
      return "sin_red";
    case "aborted":
      return "cancelada";
    default:
      return "otro";
  }
}

/** Lo que se usa del `SpeechRecognition` del navegador (TypeScript no lo trae en lib.dom). */
export type EventoResultado = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
export type Reconocedor = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  /** Chrome: reconocer en el dispositivo, sin red. */
  processLocally?: boolean;
  onresult: ((e: EventoResultado) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  /** Empezó a llegar el audio del micrófono. */
  onaudiostart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
export type ClaseReconocedor = (new () => Reconocedor) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
};
export type EntornoEscucha = {
  Reconocedor: ClaseReconocedor | null;
  enLinea: () => boolean;
  /** Programa `fn` en `ms`; devuelve cómo cancelarlo. */
  programar?: (fn: () => void, ms: number) => () => void;
};
export type Escucha = {
  escuchar(): Promise<ResultadoEscucha>;
  /** Corta la escucha en curso: termina con "cancelada", sin frase. */
  cancelar(): void;
};

export function entornoNavegador(): EntornoEscucha {
  const w = globalThis as unknown as { SpeechRecognition?: ClaseReconocedor; webkitSpeechRecognition?: ClaseReconocedor };
  return { Reconocedor: w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null, enLinea: () => navigator.onLine };
}

/** El navegador puede reconocer es-CL en el dispositivo, sin red. */
async function puedeLocal(R: ClaseReconocedor): Promise<boolean> {
  if (!R.available) return false;
  try {
    return (await R.available({ langs: ["es-CL"], processLocally: true })) === "available";
  } catch {
    return false;
  }
}

export function crearEscucha(entorno: EntornoEscucha = entornoNavegador()): Escucha {
  const programar =
    entorno.programar ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  let cancelarActual: (() => void) | null = null;

  return {
    escuchar() {
      return new Promise<ResultadoEscucha>((ok) => {
        const relojes: (() => void)[] = [];
        let rec: Reconocedor | null = null;
        let listo = false;
        const terminar = (r: ResultadoEscucha) => {
          if (listo) return;
          listo = true;
          relojes.forEach((c) => c());
          cancelarActual = null;
          ok(r);
        };
        cancelarActual = () => {
          rec?.abort();
          terminar({ error: "cancelada" });
        };

        void (async () => {
          const R = entorno.Reconocedor;
          if (!R) return terminar({ error: "no_soportado" });
          const local = await puedeLocal(R);
          if (listo) return; // se canceló mientras preguntaba
          if (!local && !entorno.enLinea()) return terminar({ error: "sin_red" });
          rec = new R();
          rec.lang = "es-CL";
          rec.interimResults = false;
          rec.maxAlternatives = 3;
          rec.continuous = false;
          if (local) rec.processLocally = true;
          rec.onresult = (e) => {
            const textos = Array.from(e.results[0] ?? [], (a) => a.transcript.trim()).filter(Boolean);
            terminar(textos.length ? { textos } : { error: "nada" });
          };
          rec.onerror = (e) => terminar({ error: errorDeReconocedor(e.error) });
          rec.onend = () => terminar({ error: "nada" });
          const r = rec;
          const nada = () => {
            if (listo) return;
            r.abort();
            terminar({ error: "nada" });
          };
          // Antes del audio corre solo el límite de inicio: el permiso del micrófono no se come los 6 s.
          const cancelarInicio = programar(nada, INICIO_MAX_MS);
          relojes.push(cancelarInicio);
          let conAudio = false;
          rec.onaudiostart = () => {
            if (conAudio || listo) return;
            conAudio = true;
            cancelarInicio();
            relojes.push(
              programar(() => {
                r.stop(); // lo que alcanzó a oír llega como resultado
                relojes.push(programar(nada, GRACIA_MS));
              }, ESCUCHA_MAX_MS),
            );
          };
          try {
            r.start();
          } catch {
            terminar({ error: "otro" });
          }
        })();
      });
    },
    cancelar() {
      cancelarActual?.();
    },
  };
}
