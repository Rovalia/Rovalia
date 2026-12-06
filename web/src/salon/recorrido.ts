import { direccion, normalizar, rumboTramo } from "./rumbo";

export type PuntoRuta = { x: number; y: number; baliza: string | null };
export type AvisoRuta = { codigo: string; puesto: string | null; mensaje: string; a_m: number };
export type RutaSalon = { largo_m: number; puntos: PuntoRuta[]; avisos: AvisoRuta[] };

/** El giro se anuncia a esta distancia del cruce; en ella, caminar ya en el rumbo del tramo siguiente pasa el cruce. */
export const ANTICIPO_GIRO_M = 1.5;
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

type Tramo = { desde: number; hasta: number; rumbo: number };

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
}) {
  const { ruta, origen, destino, nombre, largoPaso, recorridoInicial = 0 } = o;
  const tramos: Tramo[] = [];
  const codigos: { en: number; codigo: string }[] = [];
  let acum = 0;
  ruta.puntos.forEach((p, i) => {
    if (p.baliza) codigos.push({ en: acum, codigo: p.baliza });
    const q = ruta.puntos[i + 1];
    if (!q) return;
    const largo = Math.hypot(q.x - p.x, q.y - p.y);
    if (largo < 0.01) return;
    tramos.push({ desde: acum, hasta: acum + largo, rumbo: rumboTramo(p, q) });
    acum += largo;
  });
  const largo = acum;
  const giros = tramos.slice(1).flatMap((t, i) => {
    const giro = normalizar(t.rumbo - tramos[i].rumbo);
    return Math.abs(giro) > GIRO_MIN ? [{ en: t.desde, giro, dicho: false }] : [];
  });
  const avisos = [...ruta.avisos].sort((a, b) => a.a_m - b.a_m).map((a) => ({ ...a, dicho: false }));
  let d = Math.max(0, Math.min(largo, recorridoInicial));
  for (const g of giros) g.dicho = g.en <= d;
  for (const a of avisos) a.dicho = a.a_m <= d;
  let desviados = 0;
  let llegado = false;
  /** Lo recorrido cuando se dijo la última frase de la ruta. */
  let ultimaFraseEn = d;

  const tramoEn = (x: number) => tramos.find((t) => x < t.hasta) ?? tramos[tramos.length - 1];
  const alineado = (t: Tramo, r: number) => Math.abs(normalizar(t.rumbo - r)) <= DESVIO_MAX;

  function frasesHasta(rodeando: boolean): string[] {
    const frases: string[] = [];
    // Al llegar se dicen también los avisos que quedaban (su a_m puede caer en el último metro).
    const llega = !llegado && d >= largo - LLEGADA_M;
    for (const g of giros)
      if (!g.dicho && d >= g.en - ANTICIPO_GIRO_M) {
        g.dicho = true;
        frases.push(`En el cruce, el camino sigue ${g.giro > 0 ? "a tu derecha" : "a tu izquierda"}.`);
      }
    for (const a of avisos)
      if (!a.dicho && (d >= a.a_m || llega)) {
        a.dicho = true;
        frases.push(a.puesto ? `A la altura de ${paraVoz(a.puesto)}: ${a.mensaje}` : a.mensaje);
      }
    if (llega) {
      llegado = true;
      frases.push(`Llegaste ${conA(nombre)}.`);
    }
    const falta = largo - d;
    if (!rodeando && !frases.length && d - ultimaFraseEn >= CONFIRMAR_CADA_M && falta > SIN_CONFIRMAR_FINAL_M)
      frases.push(`Vas bien; faltan ${Math.round(falta)} metros.`);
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
      const lado = direccion(tramos[0].rumbo - (rumbo ?? 0));
      return `Vamos ${conA(nombre)}, a ${Math.round(largo)} metros. El camino empieza ${lado}.`;
    },
    /** Lo que se dice si la ruta cambió en el camino (un bloqueo): cuánto queda y hacia dónde sigue. */
    reinicio(rumbo: number | null): string {
      if (!tramos.length || largo - d <= LLEGADA_M) {
        llegado = true;
        return `Ya estás en ${nombre}.`;
      }
      const t = tramoEn(d);
      return `El camino cambió: quedan ${Math.round(largo - d)} metros; sigue ${direccion(t.rumbo - (rumbo ?? 0))}.`;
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
        } else if (rodeando) {
          return [];
        } else {
          desviados += 1;
          if (desviados < PASOS_DESVIADOS) return [];
          desviados = 0;
          ultimaFraseEn = d;
          return [`El camino sigue ${direccion(t.rumbo - rumbo)}.`];
        }
      }
      desviados = 0;
      d = Math.min(largo, d + largoPaso);
      return frasesHasta(rodeando);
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
