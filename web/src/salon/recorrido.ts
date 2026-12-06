import { direccion, normalizar, rumboTramo, type Lado, type Punto } from "./rumbo";

export type PuntoRuta = { x: number; y: number; baliza: string | null };
export type AvisoRuta = { codigo: string; puesto: string | null; mensaje: string; a_m: number };
export type RutaSalon = { largo_m: number; puntos: PuntoRuta[]; avisos: AvisoRuta[] };

/** A esta distancia del cruce, caminar ya en el rumbo del tramo siguiente pasa el cruce (dobló antes de lo estimado). */
export const ANTICIPO_GIRO_M = 1.5;
/** A esta distancia del cruce se avisa el giro («En 3 metros giras…»); en el cruce (a medio paso), «Ahora, gira…». */
export const ANUNCIO_GIRO_M = 3;
/** Guía del giro: a esto o menos del rumbo pedido, «Ahí. Sigue derecho.». */
export const GIRO_ALINEADO = 20;
/** Guía del giro: si no llega al rumbo, se corrige cada tanto (la primera vez, pasado esto desde la primera lectura). */
export const INSISTIR_GIRO_MS = 4000;
/** Guía del giro: tras tantos pasos que avanzan en el rumbo pedido (a 60° o menos), deja de corregir. */
export const PASOS_GIRO_HECHO = 3;
/** El plan no describe un primer tramo más corto que esto (un cambio de camino justo antes de un giro): empieza por el giro. */
const TRAMO_PLAN_MIN_M = 0.5;
/** El plan del comienzo describe hasta tantos tramos. */
const TRAMOS_PLAN = 3;
/** Del destino al centro de su puesto, menos que esto no tiene lado. */
const LADO_MIN_M = 0.3;
const AHI = "Ahí. Sigue derecho.";
/** Un cambio de rumbo de más de esto entre dos tramos es un giro. */
export const GIRO_MIN = 30;
/** Un paso a más de esto del rumbo del tramo no avanza. */
export const DESVIO_MAX = 60;
/** Tras tantos pasos desviados seguidos se dice hacia dónde sigue el camino. */
export const PASOS_DESVIADOS = 4;
/** A esta distancia del final ya se llegó. */
export const LLEGADA_M = 1;
/** En un tramo largo sin nada que decir, cada tantos metros se confirma que va bien (si no, parece que la guía se calló). */
export const CONFIRMAR_CADA_M = 1.5;
/** Tan cerca del final no se confirma: viene el "Llegaste". */
const SIN_CONFIRMAR_FINAL_M = 2;
/** La confirmación de avance: si la voz está ocupada se descarta (encolada, diría una distancia vieja). */
export const esConfirmacion = (frase: string) => frase.startsWith("Vas bien;");
/**
 * Se puede perder (si la voz está ocupada, no se dice; otra frase de la ruta la corta): la confirmación de avance y las
 * correcciones mientras gira (la siguiente lectura de la brújula vuelve a corregir).
 */
export const esPrescindible = (frase: string) =>
  esConfirmacion(frase) || frase.startsWith("Un poco más ") || frase === "Date vuelta." || /^Gira a tu (derecha|izquierda)\.$/.test(frase);

const ladoGiro = (giro: number) => (giro > 0 ? "a tu derecha" : "a tu izquierda");
/** "3 metros", "1 metro". */
const enMetros = (m: number) => {
  const n = Math.max(1, Math.round(m));
  return n === 1 ? "1 metro" : `${n} metros`;
};
/** "unos 3 metros", "1 metro". */
const unos = (m: number) => (Math.max(1, Math.round(m)) === 1 ? "1 metro" : `unos ${enMetros(m)}`);

/** `p` → `q`: los puntos de la ruta entre los que va. */
type Tramo = { desde: number; hasta: number; rumbo: number; p: PuntoRuta; q: PuntoRuta };

/** "el escenario" → "al escenario"; "la peluquería" → "a la peluquería". */
export const conA = (nombre: string) => (nombre.startsWith("el ") ? `al ${nombre.slice(3)}` : `a ${nombre}`);

/** "A47" → "A 47": la voz lo lee como letra y número. */
export const paraVoz = (codigo: string) => codigo.replace(/^([A-Z])(\d+)$/, "$1 $2");

export function crearRecorrido(o: {
  ruta: RutaSalon;
  origen: string;
  destino: string;
  nombre: string;
  largoPaso: number;
  /** Ya recorrido al empezar (una ruta que cambió en el camino): los giros y avisos de antes no se dicen. */
  recorridoInicial?: number;
  /**
   * Centro del puesto de destino en el plano (null o undefined: sin plano o sin puesto): al llegar, de qué lado queda.
   * Una función se consulta al llegar (el plano puede llegar después de crear la ruta).
   */
  lugar?: Punto | null | (() => Punto | null | undefined);
}) {
  const { ruta, origen, destino, nombre, largoPaso, recorridoInicial = 0, lugar = null } = o;
  const tramos: Tramo[] = [];
  const codigos: { en: number; codigo: string }[] = [];
  let acum = 0;
  ruta.puntos.forEach((p, i) => {
    if (p.baliza) codigos.push({ en: acum, codigo: p.baliza });
    const q = ruta.puntos[i + 1];
    if (!q) return;
    const largo = Math.hypot(q.x - p.x, q.y - p.y);
    if (largo < 0.01) return;
    tramos.push({ desde: acum, hasta: acum + largo, rumbo: rumboTramo(p, q), p, q });
    acum += largo;
  });
  const largo = acum;
  // Un giro en el último metro no se dice: ahí ya llegó.
  const giros = tramos.slice(1).flatMap((t, i) => {
    const giro = normalizar(t.rumbo - tramos[i].rumbo);
    return Math.abs(giro) > GIRO_MIN && t.desde < largo - LLEGADA_M
      ? [{ en: t.desde, giro, rumbo: t.rumbo, anunciado: false, dicho: false }]
      : [];
  });
  const avisos = [...ruta.avisos].sort((a, b) => a.a_m - b.a_m).map((a) => ({ ...a, dicho: false }));
  let d = Math.max(0, Math.min(largo, recorridoInicial));
  for (const g of giros) {
    g.dicho = g.en <= d;
    g.anunciado = g.en - d <= ANUNCIO_GIRO_M; // cerca del comienzo: el plan ya lo dice
  }
  for (const a of avisos) a.dicho = a.a_m <= d;
  let desviados = 0;
  let llegado = false;
  /** Lo recorrido cuando se dijo la última frase de la ruta. */
  let ultimaFraseEn = d;
  /**
   * Se le pidió girar hacia `rumbo` (el comienzo, «Ahora, gira…», un desvío): la brújula guía hasta que llegue.
   * `ultima`: cuándo se corrigió por última vez (null: todavía no llegó una lectura).
   */
  let girando: { rumbo: number; ultima: number | null; pasos: number } | null = null;
  const pedirGiro = (rumbo: number) => (girando = { rumbo, ultima: null, pasos: 0 });

  const tramoEn = (x: number) => tramos.find((t) => x < t.hasta) ?? tramos[tramos.length - 1];
  const alineado = (t: Tramo, r: number) => Math.abs(normalizar(t.rumbo - r)) <= DESVIO_MAX;
  /** Lo que un paso avanza por el tramo: caminado torcido, solo la parte que va en su rumbo (sin brújula, entero). */
  const avance = (t: Tramo, r: number | null) => (r === null ? largoPaso : largoPaso * Math.cos((normalizar(t.rumbo - r) * Math.PI) / 180));

  /** Cada tramo desde `desde`, con sus metros y hacia dónde gira; empieza en lo que pide el primero según `rumbo`. */
  function plan(desde: number, rumbo: number | null): string {
    const proximo = giros.find((g) => g.en > desde + 1e-9);
    if (proximo && proximo.en - desde < TRAMO_PLAN_MIN_M) {
      // Casi en el cruce: el plan empieza por el giro, que ya no se dice otra vez.
      proximo.dicho = proximo.anunciado = true;
      return plan(proximo.en, rumbo);
    }
    const lado = direccion(tramoEn(desde).rumbo - (rumbo ?? 0));
    const cortes = giros.filter((g) => g.en > desde + 1e-9);
    const limites = [desde, ...cortes.map((g) => g.en), largo];
    const primero = unos(limites[1] - limites[0]);
    let texto =
      lado === "al frente"
        ? `Camina derecho ${primero}`
        : lado === "detrás de ti"
          ? `Date vuelta y camina ${primero}`
          : `Gira ${lado} y camina ${primero}`;
    cortes.slice(0, TRAMOS_PLAN - 1).forEach((g, i) => {
      texto += `; ahí giras ${ladoGiro(g.giro)} y caminas ${unos(limites[i + 2] - limites[i + 1])} más`;
    });
    if (cortes.length > TRAMOS_PLAN - 1) texto += "; después te sigo indicando";
    if (rumbo !== null && lado !== "al frente") pedirGiro(tramoEn(desde).rumbo);
    return `${texto}.`;
  }

  /**
   * «Llegaste…», con el lado del puesto respecto del tramo por el que llega (el de 1 m antes del final: un último
   * tramo más corto no se dice ni se camina mirando hacia él).
   */
  function llegada(): string {
    const fin = ruta.puntos[ruta.puntos.length - 1];
    const centro = typeof lugar === "function" ? lugar() : lugar;
    if (centro && fin && Math.hypot(centro.x - fin.x, centro.y - fin.y) >= LADO_MIN_M) {
      const lado = direccion(rumboTramo(fin, centro) - tramoEn(Math.max(0, largo - LLEGADA_M)).rumbo);
      return `Llegaste: ${nombre} está ${lado}.`;
    }
    return `Llegaste ${conA(nombre)}.`;
  }

  function frasesHasta(rodeando: boolean): string[] {
    const frases: string[] = [];
    // Al llegar se dicen también los avisos que quedaban (su a_m puede caer en el último metro).
    const llega = !llegado && d >= largo - LLEGADA_M;
    // Solo el próximo giro: dos giros cerca no se avisan cruzados.
    const g = giros.find((x) => !x.dicho);
    if (g && d >= g.en - largoPaso / 2) {
      g.dicho = g.anunciado = true;
      frases.push(`Ahora, gira ${ladoGiro(g.giro)}.`);
      pedirGiro(g.rumbo);
    } else if (g && !g.anunciado && d >= g.en - ANUNCIO_GIRO_M) {
      g.anunciado = true;
      frases.push(`En ${enMetros(g.en - d)} giras ${ladoGiro(g.giro)}.`);
    }
    for (const a of avisos)
      if (!a.dicho && (d >= a.a_m || llega)) {
        a.dicho = true;
        frases.push(a.puesto ? `A la altura de ${paraVoz(a.puesto)}: ${a.mensaje}` : a.mensaje);
      }
    if (llega) {
      llegado = true;
      girando = null;
      frases.push(llegada());
    }
    const falta = largo - d;
    if (!rodeando && !frases.length && d - ultimaFraseEn >= CONFIRMAR_CADA_M && falta > SIN_CONFIRMAR_FINAL_M) {
      // Con un giro por delante, cuánto falta para girar (si no, parece que solo hay que seguir derecho).
      const proximo = giros.find((g) => !g.dicho);
      if (!proximo) frases.push(`Vas bien; faltan ${Math.round(falta)} metros.`);
      else if (proximo.en - d >= 1) frases.push(`Vas bien; en ${enMetros(proximo.en - d)} giras ${ladoGiro(proximo.giro)}.`);
    }
    if (frases.length) ultimaFraseEn = d;
    return frases;
  }

  return {
    /** Lo que se dice al recibir la ruta. `rumbo`: hacia dónde mira la persona en el plano (null: hacia el fondo). */
    inicio(rumbo: number | null): string {
      if (!tramos.length || largo <= LLEGADA_M) {
        llegado = true;
        return `Ya estás en ${nombre}.`;
      }
      return `Vamos ${conA(nombre)}, a ${enMetros(largo)}. ${plan(d, rumbo)}`;
    },
    /** Lo que se dice si la ruta cambió en el camino (un bloqueo): cuánto queda y el plan desde donde va. */
    reinicio(rumbo: number | null, comienzo = "El camino cambió"): string {
      if (!tramos.length || largo - d <= LLEGADA_M) {
        llegado = true;
        return `Ya estás en ${nombre}.`;
      }
      return `${comienzo}: quedan ${enMetros(largo - d)}. ${plan(d, rumbo)}`;
    },
    /**
     * Un paso, caminando con `rumbo` en el plano (null: sin brújula, todo paso avanza). `rodeando`: la persona esquiva un
     * obstáculo; un paso fuera del rumbo no avanza ni es desvío, y no hay «Vas bien». Devuelve lo que hay que decir.
     */
    paso(rumbo: number | null, rodeando = false): string[] {
      if (llegado || !tramos.length) return [];
      let t = tramoEn(d);
      if (rumbo !== null && !alineado(t, rumbo)) {
        const siguiente = tramos[tramos.indexOf(t) + 1];
        if (siguiente && d >= t.hasta - ANTICIPO_GIRO_M && alineado(siguiente, rumbo)) {
          d = t.hasta; // dobló un poco antes de lo que se estimaba: ya está en el cruce
          t = siguiente;
          const g = giros.find((x) => x.en === d);
          // Ya giró (antes de «Ahora», o después pero antes de que la brújula lo notara): que va bien.
          const yaGiro = (g && !g.dicho) || girando !== null;
          if (g) g.dicho = g.anunciado = true;
          girando = null;
          desviados = 0;
          d = Math.min(largo, d + avance(t, rumbo));
          const frases = frasesHasta(rodeando);
          // Si ya toca el giro siguiente, «Ahora, gira…» basta («Ahí. Sigue derecho.» lo contradiría).
          if (yaGiro && !frases.some((f) => f.startsWith("Ahora,"))) {
            ultimaFraseEn = d;
            return [AHI, ...frases.filter((f) => !esConfirmacion(f))];
          }
          return frases;
        } else if (rodeando) {
          return [];
        } else {
          desviados += 1;
          if (desviados < PASOS_DESVIADOS) return [];
          desviados = 0;
          ultimaFraseEn = d;
          pedirGiro(t.rumbo);
          return [`El camino sigue ${direccion(t.rumbo - rumbo)}.`];
        }
      }
      desviados = 0;
      if (rumbo === null) girando = null; // sin brújula no hay guía del giro
      else if (girando && Math.abs(normalizar(girando.rumbo - rumbo)) <= DESVIO_MAX && ++girando.pasos >= PASOS_GIRO_HECHO)
        girando = null; // camina en el rumbo pedido (la brújula puede estar corrida unos grados): basta de corregir
      d = Math.min(largo, d + avance(t, rumbo));
      return frasesHasta(rodeando);
    },
    /**
     * Una lectura de la brújula (`rumbo` en el plano; null sin brújula) a la hora `ahora` (ms). Si se le pidió girar:
     * «Ahí. Sigue derecho.» al quedar a 20° o menos (también con la voz ocupada: corta una corrección); si no, una
     * corrección (prescindible) cada 2,5 s de voz libre. Rodeando un obstáculo no dice nada, y el reloj vuelve a empezar.
     */
    orientar(rumbo: number | null, ahora: number, rodeando = false, vozLibre = true): string[] {
      if (llegado || !girando || rumbo === null) return [];
      if (rodeando) {
        girando.ultima = ahora;
        return [];
      }
      const dif = normalizar(girando.rumbo - rumbo);
      if (Math.abs(dif) <= GIRO_ALINEADO) {
        girando = null;
        return [AHI];
      }
      if (!vozLibre) {
        girando.ultima = ahora; // la próxima corrección, 2,5 s después de que la voz calle
        return [];
      }
      if (girando.ultima === null) {
        girando.ultima = ahora;
        return [];
      }
      if (ahora - girando.ultima < INSISTIR_GIRO_MS) return [];
      girando.ultima = ahora;
      const lado = dif > 0 ? "a tu derecha" : "a tu izquierda";
      if (Math.abs(dif) > 150) return ["Date vuelta."];
      if (Math.abs(dif) > DESVIO_MAX) return [`Gira ${lado}.`];
      return [`Un poco más ${lado}.`];
    },
    /**
     * Volvió al camino después de salirse: hacia dónde sigue, respecto de donde mira (`rumbo`). Si no es al frente, la
     * brújula guía el giro.
     */
    retomar(rumbo: number): Lado {
      const t = tramoEn(d);
      const lado = direccion(t.rumbo - rumbo);
      desviados = 0;
      if (lado !== "al frente") pedirGiro(t.rumbo);
      return lado;
    },
    /** Dónde va en el plano (según lo recorrido) y entre qué puntos de la ruta. Null si la ruta no tiene tramos. */
    posicion(): { punto: Punto; desde: PuntoRuta; hasta: PuntoRuta } | null {
      if (!tramos.length) return null;
      const t = tramoEn(d);
      const f = Math.max(0, Math.min(1, (d - t.desde) / (t.hasta - t.desde)));
      return { punto: { x: t.p.x + (t.q.x - t.p.x) * f, y: t.p.y + (t.q.y - t.p.y) * f }, desde: t.p, hasta: t.q };
    },
    /** El tramo de la ruta que queda `metros` adelante (lo que la cámara ve al frente). Null si no hay tramos. */
    frente(metros: number): { desde: PuntoRuta; hasta: PuntoRuta } | null {
      if (!tramos.length) return null;
      const t = tramoEn(d + metros);
      return { desde: t.p, hasta: t.q };
    },
    /**
     * Mira hacia donde sigue la ruta: lo que la cámara ve al frente está en el camino. También si, cerca del cruce, ya
     * mira hacia el tramo siguiente. Sin brújula (null) se supone que sí.
     */
    enRumbo(rumbo: number | null): boolean {
      if (rumbo === null || !tramos.length) return true;
      const t = tramoEn(d);
      if (alineado(t, rumbo)) return true;
      const siguiente = tramos[tramos.indexOf(t) + 1];
      return Boolean(siguiente && d >= t.hasta - ANTICIPO_GIRO_M && alineado(siguiente, rumbo));
    },
    /** Se le pidió girar y todavía no llegó al rumbo (diagnóstico y pruebas). */
    get girando() {
      return girando !== null;
    },
    get recorrido() {
      return d;
    },
    get largo() {
      return largo;
    },
    get llegado() {
      return llegado;
    },
    /**
     * El último punto con código que ya pasó (o el origen) y a cuántos metros del inicio está: desde ahí se pide la ruta
     * si un bloqueo la cambia, y lo caminado desde él se conserva.
     */
    ultimoCodigo(): { codigo: string; en: number } {
      let ultimo = { codigo: origen, en: 0 };
      for (const c of codigos) if (c.en <= d + 1e-9) ultimo = c;
      return { ...ultimo };
    },
    /** El próximo punto con código por delante (null si no queda ninguno). */
    siguienteCodigo(): { codigo: string; en: number } | null {
      const c = codigos.find((x) => x.en > d + 1e-9);
      return c ? { ...c } : null;
    },
    /** Desde dónde pedir otra ruta: el destino si se llegó; si no, el punto con código más cercano a lo recorrido
     * (en un empate, el de adelante), o el origen si la ruta no tiene ninguno. */
    codigoActual(): string {
      if (llegado) return destino;
      let mejor: { en: number; codigo: string } | undefined;
      for (const c of codigos) if (!mejor || Math.abs(c.en - d) <= Math.abs(mejor.en - d)) mejor = c;
      return mejor?.codigo ?? origen;
    },
  };
}
