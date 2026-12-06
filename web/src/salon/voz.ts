// Voz del salón. Una cola propia, una frase a la vez: no se usa la cola de la síntesis del navegador. En el iPhone, tras
// usar el micrófono, la síntesis puede quedar "hablando" sin decir nada y todo lo que se le encole espera para siempre
// (segunda prueba en el iPhone: la primera frase sonaba y después nada). Por eso, antes de cada frase, si la síntesis dice
// estar ocupada se la cancela (como hace la guía con lo urgente), y si no avisa el fin de una frase, un reloj sigue con la
// siguiente. Un aviso urgente de la cámara corta lo que suena, y las frases de la ruta que quedaban (la cortada y las
// encoladas) se dicen después. Sin DOM: la síntesis, los enunciados y el reloj se inyectan.

/** Lo que el enunciado avisa: empezó, terminó o falló (en Safari, cancel() no siempre avisa nada). */
export type AvisosEnunciado = { empezar(): void; terminar(): void; fallar(): void };

export type Sintesis<U> = {
  speak(u: U): void;
  cancel(): void;
  resume?(): void;
  readonly speaking: boolean;
  readonly pending: boolean;
};

export type OpcionesRuta = {
  /** La frase deja obsoletas las anteriores (una ruta nueva, la bienvenida): vacía la cola y corta lo que suena. */
  cortar?: boolean;
  /** Al terminar de decirse (también si se repitió tras un aviso). No se llama si falla. */
  alTerminar?: () => void;
  /** Se puede perder (la confirmación de avance): otra frase de la ruta la corta, y un aviso no la repite. */
  prescindible?: boolean;
};

/** Programa `fn` en `ms`; devuelve cómo cancelarlo. */
export type Programar = (fn: () => void, ms: number) => () => void;

/** Si no llega el fin de una frase, se da por dicha pasado esto (holgado: una frase real no tarda tanto). */
export const duracionMaxima = (texto: string) => 2000 + texto.length * 110;
/** Cada esto se mira si la síntesis ya calló (iOS a veces no avisa el fin, pero deja de decir que habla)... */
export const REVISAR_MS = 250;
/** ...desde esto después de pedirle la frase (antes puede no haber empezado todavía). */
export const REVISAR_DESDE_MS = 600;

type Frase = { texto: string; urgente: boolean; prescindible?: boolean; alTerminar?: () => void };

export function crearVoz<U>(
  sintesis: Sintesis<U>,
  crearEnunciado: (texto: string, avisos: AvisosEnunciado) => U,
  mostrar: (texto: string) => void,
  programar: Programar = (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
) {
  /** Por decir, en orden; la primera es la que suena (si `actual`). Sale de la cola al terminar, fallar o vencer. */
  let cola: Frase[] = [];
  /** La frase que suena: cómo soltarla sin avisar nada (al cortarla). */
  let actual: { frase: Frase; soltar: () => void } | null = null;
  const diag = { empezadas: 0, terminadas: 0, vencidas: 0 };

  function soltarActual() {
    actual?.soltar();
    actual = null;
  }

  function siguiente() {
    if (actual || !cola.length) return;
    const frase = cola[0];
    let listo = false;
    let relojes: (() => void)[] = [];
    const cancelarReloj = () => relojes.forEach((c) => c());
    const cerrar = (dicha: boolean) => {
      if (listo) return;
      listo = true;
      cancelarReloj();
      actual = null;
      cola = cola.filter((f) => f !== frase);
      if (dicha) frase.alTerminar?.();
      siguiente();
    };
    const u = crearEnunciado(frase.texto, {
      empezar: () => {
        diag.empezadas += 1;
        mostrar(frase.texto);
      },
      terminar: () => {
        if (!listo) diag.terminadas += 1;
        cerrar(true);
      },
      fallar: () => cerrar(false),
    });
    actual = {
      frase,
      soltar: () => {
        listo = true;
        cancelarReloj();
      },
    };
    // Nada nuestro suena: si la síntesis dice estar ocupada es una frase vieja o un estado trabado del iPhone.
    if (sintesis.speaking || sintesis.pending) sintesis.cancel();
    sintesis.resume?.();
    sintesis.speak(u);
    const vencer = () => {
      if (listo) return;
      diag.vencidas += 1;
      cerrar(true);
    };
    const revisar = () => {
      if (listo) return;
      if (!sintesis.speaking && !sintesis.pending) return vencer(); // calló sin avisar el fin
      relojes.push(programar(revisar, REVISAR_MS));
    };
    relojes = [programar(vencer, duracionMaxima(frase.texto)), programar(revisar, REVISAR_DESDE_MS)];
  }

  /** Corta lo que suena y vacía la cola (sin avisos). */
  function vaciar() {
    soltarActual();
    cola = [];
    sintesis.cancel();
  }

  return {
    /** Una frase de la ruta (giros, avisos, llegada, errores): se encola y se repite si un aviso urgente la corta. */
    ruta(texto: string, { cortar = false, alTerminar, prescindible }: OpcionesRuta = {}) {
      mostrar(texto);
      if (cortar) vaciar();
      else if (!prescindible && actual?.frase.prescindible) {
        // Un giro o la llegada no esperan a que termine un "Vas bien".
        cola = cola.filter((f) => f !== actual!.frase);
        soltarActual();
        sintesis.cancel();
      }
      cola.push({ texto, urgente: false, alTerminar, prescindible });
      siguiente();
    },
    /** Un aviso urgente: corta, se dice ya y después vuelven las frases de la ruta que quedaban (la cortada incluida). */
    urgente(texto: string) {
      mostrar(texto);
      soltarActual();
      cola = [{ texto, urgente: true }, ...cola.filter((f) => !f.urgente && !f.prescindible)];
      sintesis.cancel();
      siguiente();
    },
    /** Calla todo y olvida las frases pendientes (p. ej., al abrir la escucha). */
    callar: vaciar,
    /** Hay algo sonando o por decir (las confirmaciones de avance esperan a que no). */
    ocupada: () => actual !== null || cola.length > 0,
    /** Textos de las frases de la ruta pendientes (diagnóstico y pruebas). */
    pendientes: () => cola.filter((f) => !f.urgente).map((f) => f.texto),
    /** Para la línea del presentador: frases que empezaron a sonar, que avisaron el fin y que vencieron sin aviso. */
    diagnostico: () => ({ ...diag, cola: cola.length }),
  };
}
