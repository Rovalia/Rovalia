// Voz (síntesis del navegador).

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
    get voz() {
      return elegida?.name ?? "la voz del sistema";
    },
    get lang() {
      // Sin lista de voces (todavía) el navegador usa u.lang = es-CL.
      return elegida?.lang ?? "es-CL";
    },
  };
}
