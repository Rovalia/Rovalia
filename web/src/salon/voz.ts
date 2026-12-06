// Voz del salón: las frases de la ruta se encolan y cada una se dice entera. Un aviso urgente de la cámara corta lo que
// suena, pero las frases de la ruta que quedaban (la que sonaba y las encoladas) se vuelven a decir después del aviso:
// un giro o el "Llegaste a …" no se pierden. Sin DOM: la síntesis y los enunciados se inyectan (en el salón,
// speechSynthesis y SpeechSynthesisUtterance).

/** Lo que el enunciado avisa: empezó, terminó o falló (en Safari, cancel() no siempre avisa nada). */
export type AvisosEnunciado = { empezar(): void; terminar(): void; fallar(): void };

export type Sintesis<U> = {
  speak(u: U): void;
  cancel(): void;
  readonly speaking: boolean;
  readonly pending: boolean;
};

export type OpcionesRuta = {
  /** La frase deja obsoletas las anteriores (una ruta nueva, la bienvenida): vacía la cola y corta lo que suena. */
  cortar?: boolean;
  /** Al terminar de decirse (también si se repitió tras un aviso). No se llama si falla. */
  alTerminar?: () => void;
};

type Pendiente<U> = { texto: string; u: U; alTerminar?: () => void };

export function crearVoz<U>(
  sintesis: Sintesis<U>,
  crearEnunciado: (texto: string, avisos: AvisosEnunciado) => U,
  mostrar: (texto: string) => void,
) {
  /** Frases de la ruta encoladas o sonando, en orden. Se sacan al terminar o fallar (por objeto, no por texto). */
  let pendientes: Pendiente<U>[] = [];

  const sacar = (u: U) => (pendientes = pendientes.filter((p) => p.u !== u));

  function encolar(texto: string, alTerminar?: () => void) {
    const p = { texto, alTerminar } as Pendiente<U>;
    p.u = crearEnunciado(texto, {
      empezar: () => mostrar(texto),
      terminar: () => {
        const estaba = pendientes.includes(p);
        sacar(p.u);
        if (estaba) p.alTerminar?.();
      },
      fallar: () => sacar(p.u),
    });
    pendientes.push(p);
    sintesis.speak(p.u);
  }

  return {
    /** Una frase de la ruta (giros, avisos, llegada, errores): se encola y se repite si un aviso urgente la corta. */
    ruta(texto: string, { cortar = false, alTerminar }: OpcionesRuta = {}) {
      mostrar(texto);
      if (cortar) {
        pendientes = [];
        sintesis.cancel();
      }
      encolar(texto, alTerminar);
    },
    /** Un aviso urgente de la cámara: corta, se dice ya y después vuelven las frases de la ruta que quedaban. */
    urgente(texto: string) {
      mostrar(texto);
      // Si no suena ni hay nada encolado, lo que quede en la lista es viejo (iOS a veces no avisa el fin): no se repite.
      const copia = sintesis.speaking || sintesis.pending ? pendientes : [];
      pendientes = [];
      sintesis.cancel();
      sintesis.speak(crearEnunciado(texto, { empezar: () => mostrar(texto), terminar() {}, fallar() {} }));
      for (const p of copia) encolar(p.texto, p.alTerminar);
    },
    /** Calla todo y olvida las frases pendientes (p. ej., al abrir la escucha). */
    callar() {
      pendientes = [];
      sintesis.cancel();
    },
    /** Textos de las frases de la ruta pendientes (diagnóstico y pruebas). */
    pendientes: () => pendientes.map((p) => p.texto),
  };
}
