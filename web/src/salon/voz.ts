// Voz del salón. Una cola propia, una frase a la vez: no se usa la cola de la síntesis del navegador. En el iPhone, tras
// usar el micrófono, la síntesis puede quedar "hablando" sin decir nada y todo lo que se le encole espera para siempre
// (segunda prueba en el iPhone: la primera frase sonaba y después nada). Por eso, antes de cada frase, si la síntesis dice
// estar ocupada se la cancela (como hace la guía con lo urgente), y si no avisa el fin de una frase, un reloj sigue con la
// siguiente. Un aviso urgente de la cámara corta lo que suena, y las frases de la ruta que quedaban (la cortada y las
// encoladas) se dicen después. Sin DOM: la síntesis, los enunciados y el reloj se inyectan.
//
// Safari tras cancel(): el fin (o el error) de la frase cortada puede llegarle a la siguiente, y una frase pedida en el
// mismo instante del cancel() puede no sonar. Así que tras cancelar se espera un momento antes de la siguiente, un fin o
// error que llega antes de que la frase empiece (y enseguida de pedirla) se ignora, y una frase que nunca empezó se
// vuelve a pedir una vez.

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

/** El reloj: programar `fn` en `ms` (devuelve cómo cancelarlo) y la hora en ms. */
export type Reloj = { programar: (fn: () => void, ms: number) => () => void; ahora: () => number };

/** Si no llega el fin de una frase, se da por dicha pasado esto (holgado: una frase real no tarda tanto). */
export const duracionMaxima = (texto: string) => 2000 + texto.length * 110;
/**
 * Lo que tarda en decirse una frase (rate 1,05, español), con holgura: cortarla antes es peor que una pausa (quinta
 * prueba: "cuando logra hablar se interrumpe rápidamente"). Se usa cuando la síntesis no avisa nunca el fin y sigue
 * diciendo que habla (cuarta prueba: 7 frases, 0 fines); esperar `duracionMaxima` retrasaba cada frase segundos.
 */
export const duracionEstimada = (texto: string) => 900 + texto.length * 85 + (texto.match(/[.,;:…]/g)?.length ?? 0) * 300;
/** Cada esto se mira si la síntesis ya calló (iOS a veces no avisa el fin, pero deja de decir que habla)... */
export const REVISAR_MS = 250;
/** ...desde esto después de pedirle la frase (antes puede no haber empezado todavía). */
export const REVISAR_DESDE_MS = 600;
/** Tras un cancel(), la frase siguiente se pide pasado esto (Safari pierde la que se pide en el mismo instante). */
export const TRAS_CANCELAR_MS = 150;
/** Un fin o error que llega antes de empezar y a menos de esto de pedir la frase es de la cortada: se ignora. */
export const FIN_AJENO_MS = 400;

/** `aviso`: de la cámara (no se repite si otra cosa lo corta). `prescindible`: un «Vas bien». */
type Frase = { texto: string; aviso: boolean; prescindible?: boolean; alTerminar?: () => void };

const relojNavegador: Reloj = {
  programar: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
  ahora: () => performance.now(),
};

export function crearVoz<U>(
  sintesis: Sintesis<U>,
  crearEnunciado: (texto: string, avisos: AvisosEnunciado) => U,
  mostrar: (texto: string) => void,
  { programar, ahora }: Reloj = relojNavegador,
  /** Diagnóstico: cada cosa que pasa con las frases (para la bitácora del presentador). */
  registrar: (evento: string) => void = () => {},
  /** Lo que una frase puede tardar en empezar a sonar (la voz de ElevenLabs la baja antes): se suma al plazo de cada frase. */
  esperaMaximaMs = 0,
) {
  const corto = (t: string) => (t.length > 28 ? `${t.slice(0, 28)}…` : t);
  const estadoSintesis = () => `${sintesis.speaking ? "habla" : "calla"}${sintesis.pending ? "+cola" : ""}`;
  /** Por decir, en orden; la primera es la que suena (si `actual`). Sale de la cola al terminar, fallar o vencer. */
  let cola: Frase[] = [];
  /** La frase que suena (y su enunciado: si nada lo referencia, el navegador puede soltarlo y no avisar el fin). */
  let actual: { frase: Frase; u: U; soltar: () => void } | null = null;
  /** Se canceló la síntesis: la próxima frase espera `TRAS_CANCELAR_MS`. */
  let recienCancelada = false;
  const diag = { empezadas: 0, terminadas: 0, vencidas: 0, estimadas: 0 };

  function cancelar() {
    registrar(`cancel (${estadoSintesis()})`);
    recienCancelada = true;
    sintesis.cancel();
  }

  function soltarActual() {
    actual?.soltar();
    actual = null;
  }

  function siguiente() {
    if (actual || !cola.length) return;
    const frase = cola[0];
    let listo = false;
    let empezo = false;
    let reintentada = false;
    /** La síntesis dijo estar hablando después de pedirla: si calla, terminó (aunque iOS no avisara ni el comienzo). */
    let vistoHablando = false;
    let pedidaEn = -Infinity;
    const relojes: (() => void)[] = [];
    const cancelarRelojes = () => relojes.splice(0).forEach((c) => c());
    const cerrar = (dicha: boolean) => {
      if (listo) return;
      listo = true;
      cancelarRelojes();
      actual = null;
      cola = cola.filter((f) => f !== frase);
      try {
        if (dicha) frase.alTerminar?.();
      } finally {
        siguiente();
      }
    };
    /** Un fin o error de la frase cortada antes, que Safari le pasa a esta. */
    const ajeno = () => !empezo && ahora() - pedidaEn < FIN_AJENO_MS;
    const u = crearEnunciado(frase.texto, {
      empezar: () => {
        if (listo) return;
        empezo = true;
        registrar(`▶ ${corto(frase.texto)}`);
        diag.empezadas += 1;
        mostrar(frase.texto);
      },
      terminar: () => {
        if (!listo && ajeno()) registrar("fin ajeno, ignorado");
        if (listo || ajeno()) return;
        registrar("■ fin");
        diag.terminadas += 1;
        cerrar(true);
      },
      fallar: () => {
        if (!listo && ajeno()) registrar("error ajeno, ignorado");
        if (listo || ajeno()) return;
        registrar(`✕ error: ${corto(frase.texto)}`);
        cerrar(false);
      },
    });
    actual = {
      frase,
      u,
      soltar: () => {
        listo = true;
        cancelarRelojes();
      },
    };
    const vencer = () => {
      if (listo) return;
      registrar(`■ sin aviso (${empezo ? "empezó" : vistoHablando ? "habló" : "nunca habló"})`);
      diag.vencidas += 1;
      cerrar(true);
    };
    const revisar = () => {
      if (listo) return;
      if (!sintesis.speaking && !sintesis.pending) {
        if (empezo || vistoHablando || reintentada) return vencer(); // calló sin avisar el fin
        // Nunca empezó (Safari la perdió): se pide otra vez, una sola.
        registrar("reintento: nunca habló");
        reintentada = true;
        pedidaEn = ahora();
        cancelar();
        relojes.push(programar(pedir, TRAS_CANCELAR_MS));
        return;
      }
      vistoHablando = true;
      relojes.push(programar(revisar, REVISAR_MS));
    };
    const pedir = () => {
      if (listo) return;
      recienCancelada = false;
      vistoHablando = false;
      pedidaEn = ahora();
      relojes.push(programar(revisar, REVISAR_DESDE_MS));
      registrar(`speak ${corto(frase.texto)} (${estadoSintesis()})`);
      try {
        sintesis.resume?.();
        sintesis.speak(u);
      } catch {
        registrar("speak lanzó error");
        cerrar(false);
      }
    };
    relojes.push(programar(vencer, duracionMaxima(frase.texto) + TRAS_CANCELAR_MS + esperaMaximaMs));
    // Esta síntesis nunca avisó un fin (y ya venció alguna): la frase se da por dicha en lo que tarda decirla.
    if (diag.terminadas === 0 && diag.vencidas > 0)
      relojes.push(
        programar(() => {
          if (listo) return;
          registrar("■ estimada");
          diag.estimadas += 1;
          cerrar(true);
        }, duracionEstimada(frase.texto) + TRAS_CANCELAR_MS),
      );
    // Nada nuestro suena: si la síntesis dice estar ocupada es una frase vieja o un estado trabado del iPhone.
    if (sintesis.speaking || sintesis.pending) cancelar();
    if (recienCancelada) {
      recienCancelada = false;
      relojes.push(programar(pedir, TRAS_CANCELAR_MS));
    } else pedir();
  }

  /** Corta lo que suena y vacía la cola (sin avisos). */
  function vaciar() {
    soltarActual();
    cola = [];
    cancelar();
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
        cancelar();
      }
      cola.push({ texto, aviso: false, alTerminar, prescindible });
      siguiente();
    },
    /** Un aviso urgente: corta, se dice ya y después vuelven las frases de la ruta que quedaban (la cortada incluida). */
    urgente(texto: string) {
      mostrar(texto);
      soltarActual();
      cola = [{ texto, aviso: true }, ...cola.filter((f) => !f.aviso && !f.prescindible)];
      cancelar();
      siguiente();
    },
    /**
     * Un aviso que no corta: va apenas termine lo que suena, antes de las frases de la ruta encoladas. Un «Vas bien»
     * que suena sí se corta.
     */
    siguienteAhora(texto: string) {
      if (actual?.frase.prescindible) {
        cola = cola.filter((f) => f !== actual!.frase);
        soltarActual();
        cancelar();
      }
      const desde = actual ? 1 : 0;
      let i = desde;
      while (i < cola.length && cola[i].aviso) i += 1;
      cola.splice(i, 0, { texto, aviso: true });
      siguiente();
    },
    /** Calla todo y olvida las frases pendientes (p. ej., al abrir la escucha). */
    callar: vaciar,
    /** Hay algo sonando o por decir (las confirmaciones de avance esperan a que no). */
    ocupada: () => actual !== null || cola.length > 0,
    /** Textos de las frases de la ruta pendientes (diagnóstico y pruebas). */
    pendientes: () => cola.filter((f) => !f.aviso).map((f) => f.texto),
    /** Para la línea del presentador: frases que empezaron a sonar, que avisaron el fin y que vencieron sin aviso. */
    diagnostico: () => ({ ...diag, cola: cola.length }),
  };
}
