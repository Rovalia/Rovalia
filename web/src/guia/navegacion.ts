// Navegación del trayecto para la guía por cámara: con la posición (GPS) y hacia dónde apunta el celular
// (brújula), dice por dónde sigue el camino, los giros que vienen, los peligros avisados y la llegada.
// Rovalia describe, nunca ordena: "el camino dobla a la derecha", nunca "gira a la derecha".

/** [lon, lat] */
export type Punto = [number, number];

export type PeligroEnRuta = { id: number | string; punto: Punto; texto: string };

export type Giro = "izquierda" | "derecha" | "leve izquierda" | "leve derecha" | "atras";
export type Maniobra = { recorrido: number; giro: Giro; punto: Punto };

export type Indicacion = {
  /** Lo que se muestra en pantalla: siempre vigente. */
  texto: string;
  /** Lo que se dice ahora, si hay algo nuevo. */
  frase: string | null;
  /** Corta lo que se esté diciendo (giro inminente, peligro, salida del trayecto, llegada). */
  urgente: boolean;
  /** Metros que faltan por el trayecto. */
  restante: number;
  fuera: boolean;
  llegada: boolean;
};

const R = 6371000;
const RAD = Math.PI / 180;

export const AVISO_GIRO_M = 40;
export const GIRO_AHORA_M = 12;
export const FUERA_M = 30;
export const DE_VUELTA_M = 18;
export const LLEGADA_M = 20;
export const PELIGRO_M = 30;
export const REPETIR_FUERA_MS = 30_000;
export const RECORDAR_MS = 60_000;

export function distancia(a: Punto, b: Punto): number {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = (b[1] - a[1]) * RAD;
  return Math.hypot(x, y) * R;
}

/** Rumbo de a hacia b en grados: 0 norte, 90 este. */
export function rumbo(a: Punto, b: Punto): number {
  const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const y = b[1] - a[1];
  return (Math.atan2(x, y) / RAD + 360) % 360;
}

/** Diferencia b − a en grados, entre −180 y 180 (positivo: hacia la derecha). */
export function diferencia(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

/** "de frente", "a tu derecha", "a tu izquierda" o "detrás de ti", según hacia dónde apunta el celular. */
export function relativo(haciaDonde: number, rumboPersona: number | null): string {
  if (rumboPersona == null) return "";
  const d = diferencia(rumboPersona, haciaDonde);
  if (Math.abs(d) <= 30) return "de frente";
  if (Math.abs(d) >= 150) return "detrás de ti";
  return d > 0 ? "a tu derecha" : "a tu izquierda";
}

/**
 * Une los tramos del trayecto (vienen en orden, pero cada uno puede estar dibujado al revés) en una sola línea
 * que va del origen al destino, sin puntos repetidos.
 */
export function unirRuta(tramos: Punto[][], origen?: Punto): Punto[] {
  const lineas = tramos.filter((t) => t.length >= 2);
  if (!lineas.length) return [];
  const primera = [...lineas[0]];
  if (lineas.length > 1) {
    const sig = lineas[1];
    const cerca = (p: Punto) => Math.min(distancia(p, sig[0]), distancia(p, sig[sig.length - 1]));
    if (cerca(primera[0]) < cerca(primera[primera.length - 1])) primera.reverse();
  } else if (origen && distancia(origen, primera[primera.length - 1]) < distancia(origen, primera[0])) {
    primera.reverse();
  }
  const ruta: Punto[] = [...primera];
  for (const linea of lineas.slice(1)) {
    const fin = ruta[ruta.length - 1];
    const tramo = distancia(fin, linea[linea.length - 1]) < distancia(fin, linea[0]) ? [...linea].reverse() : linea;
    for (const p of tramo) {
      const ultimo = ruta[ruta.length - 1];
      if (distancia(ultimo, p) > 0.5) ruta.push(p);
    }
  }
  return ruta;
}

/** Metros recorridos hasta cada vértice. */
export function acumulado(ruta: Punto[]): number[] {
  const s = [0];
  for (let i = 1; i < ruta.length; i++) s.push(s[i - 1] + distancia(ruta[i - 1], ruta[i]));
  return s;
}

/** El punto del trayecto a `m` metros del inicio. */
export function puntoEn(ruta: Punto[], s: number[], m: number): Punto {
  if (m <= 0) return ruta[0];
  const total = s[s.length - 1];
  if (m >= total) return ruta[ruta.length - 1];
  let i = 1;
  while (s[i] < m) i++;
  const t = (m - s[i - 1]) / (s[i] - s[i - 1] || 1);
  const [a, b] = [ruta[i - 1], ruta[i]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Proyecta la posición sobre el trayecto: a cuántos metros está y cuánto lleva recorrido. */
export function proyectar(ruta: Punto[], s: number[], p: Punto, recorridoPrevio = 0): { fuera: number; recorrido: number } {
  const cos = Math.cos(p[1] * RAD);
  const m = (q: Punto): [number, number] => [(q[0] - p[0]) * RAD * cos * R, (q[1] - p[1]) * RAD * R];
  let mejor = { fuera: Infinity, recorrido: 0 };
  let mejorAdelante = { fuera: Infinity, recorrido: 0 };
  for (let i = 1; i < ruta.length; i++) {
    const [ax, ay] = m(ruta[i - 1]);
    const [bx, by] = m(ruta[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const c = { fuera: Math.hypot(ax + t * dx, ay + t * dy), recorrido: s[i - 1] + t * (s[i] - s[i - 1]) };
    if (c.fuera < mejor.fuera) mejor = c;
    // En un trayecto que pasa dos veces cerca del mismo lugar, se prefiere el tramo que sigue al avance.
    if (c.recorrido >= recorridoPrevio - 30 && c.fuera < mejorAdelante.fuera) mejorAdelante = c;
  }
  return mejorAdelante.fuera <= mejor.fuera + 15 ? mejorAdelante : mejor;
}

/** Los giros del trayecto: cambios de rumbo de 35° o más, medidos 10 m antes y después para no ver ruido. */
export function maniobras(ruta: Punto[], s: number[]): Maniobra[] {
  const total = s[s.length - 1];
  const salida: Maniobra[] = [];
  for (let i = 1; i < ruta.length - 1; i++) {
    const antes = puntoEn(ruta, s, Math.max(0, s[i] - 10));
    const despues = puntoEn(ruta, s, Math.min(total, s[i] + 10));
    if (distancia(antes, ruta[i]) < 3 || distancia(ruta[i], despues) < 3) continue;
    const giro = diferencia(rumbo(antes, ruta[i]), rumbo(ruta[i], despues));
    const abs = Math.abs(giro);
    if (abs < 35) continue;
    const tipo: Giro = abs >= 150 ? "atras" : abs < 60 ? (giro > 0 ? "leve derecha" : "leve izquierda") : giro > 0 ? "derecha" : "izquierda";
    const previa = salida[salida.length - 1];
    // Dos vértices a menos de 12 m son el mismo giro (una esquina dibujada con varios puntos).
    if (previa && s[i] - previa.recorrido < 12) {
      if (abs > Math.abs(giroDe(previa))) salida[salida.length - 1] = { recorrido: s[i], giro: tipo, punto: ruta[i] };
      continue;
    }
    salida.push({ recorrido: s[i], giro: tipo, punto: ruta[i] });
  }
  return salida;
}

const giroDe = (m: Maniobra) => ({ atras: 180, derecha: 90, izquierda: -90, "leve derecha": 45, "leve izquierda": -45 })[m.giro];

export function describirGiro(g: Giro): string {
  return {
    izquierda: "el camino dobla a la izquierda",
    derecha: "el camino dobla a la derecha",
    "leve izquierda": "el camino sigue levemente a la izquierda",
    "leve derecha": "el camino sigue levemente a la derecha",
    atras: "el camino vuelve hacia atrás",
  }[g];
}

/** Redondea para decir: de 5 en 5 hasta 100 m, de 10 en 10 hasta 300 m, luego de 50 en 50. */
export function metros(m: number): string {
  const r = m < 100 ? Math.max(5, Math.round(m / 5) * 5) : m < 300 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50;
  return `unos ${r} metros`;
}

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Una etapa del trayecto en Metro o micro (desde Cerca, `ruta_transporte`). */
export type EtapaViaje = {
  modo: "metro" | "bus";
  linea: string;
  linea_nombre?: string | null;
  direccion: string;
  paradas: number;
  desde: { nombre: string; punto: Punto };
  hasta: { nombre: string; punto: Punto };
  /** baja, media, alta o muy alta, a la hora de salida. */
  afluencia?: string | null;
};

export type OpcionesNavegador = {
  destino: string; puntoDestino?: Punto; origen?: Punto; peligros?: PeligroEnRuta[]; etapas?: EtapaViaje[];
};

/** A cuántos metros de la estación o parada de bajada se avisa que se acerca. */
export const AVISO_BAJADA_M = { metro: 600, bus: 300 } as const;
/** Cerca de la estación o parada de subida: se dice todo lo de la línea. */
export const EN_PARADA_M = 20;
/** Alrededor de la subida y la bajada (y al inicio), los quiebres de la unión no son giros. */
export const UNION_M = 35;

export function nombreLineaViaje(e: Pick<EtapaViaje, "modo" | "linea" | "linea_nombre">): string {
  if (e.modo === "metro") return (e.linea_nombre || e.linea.replace(/^L/, "Línea ")) + " del Metro";
  return "la micro " + e.linea;
}

const lugarDeSubida = (e: EtapaViaje, lugar: "desde" | "hasta") =>
  e.modo === "metro" ? `la estación ${e[lugar].nombre}` : `la parada ${e[lugar].nombre}`;

const vehiculo = (e: EtapaViaje) => (e.modo === "metro" ? "el Metro" : "la micro");

/** Lo que se dice al llegar a la estación o parada de subida. Describe: no ordena subir ni bajar. */
export function describirSubida(e: EtapaViaje): string {
  const n = e.modo === "metro" ? (e.paradas === 1 ? "1 estación" : `${e.paradas} estaciones`) : (e.paradas === 1 ? "1 parada" : `${e.paradas} paradas`);
  const afluencia = e.afluencia ? ` Afluencia a esta hora: ${e.afluencia}.` : "";
  return `Aquí está ${lugarDeSubida(e, "desde")}. El trayecto sigue en ${nombreLineaViaje(e)}, dirección ${e.direccion}, `
    + `${n} hasta ${e.hasta.nombre}.${afluencia}`;
}

/**
 * El trayecto de Rovalia va de esquina a esquina (el nodo más cercano a cada punto). Se le suma el tramo desde
 * el origen y hasta el destino, para que esos metros no cuenten como "fuera del trayecto".
 */
export function completarRuta(ruta: Punto[], origen?: Punto, destino?: Punto): Punto[] {
  const r = [...ruta];
  if (origen && (!r.length || distancia(origen, r[0]) > 3)) r.unshift(origen);
  if (destino && distancia(r[r.length - 1], destino) > 3) r.push(destino);
  return r;
}

/** Navegador con memoria: qué ya dijo, para no repetir. Se llama en cada posición nueva. */
export function crearNavegador(tramos: Punto[][], opciones: OpcionesNavegador) {
  const ruta = completarRuta(unirRuta(tramos, opciones.origen), opciones.origen, opciones.puntoDestino);
  const s = acumulado(ruta);
  const total = s[s.length - 1] ?? 0;
  // Dónde empieza y termina cada etapa en Metro o micro, sobre el trayecto (en orden).
  let previo = 0;
  const viajes = ruta.length >= 2 ? (opciones.etapas ?? []).map((etapa) => {
    const inicio = proyectar(ruta, s, etapa.desde.punto, previo).recorrido;
    const fin = Math.max(inicio, proyectar(ruta, s, etapa.hasta.punto, inicio).recorrido);
    previo = fin;
    return { etapa, inicio, fin, avisada: false, subida: false, bajadaCerca: false, bajada: false };
  }) : [];
  // En Metro o micro no hay giros que describir: los del recorrido del vehículo se descartan, y también los
  // quiebres de la unión entre la vereda y la estación (el acceso llega al centro de la estación, no al andén).
  const dentroDeViaje = (m: number) => viajes.some((v) => m > v.inicio - UNION_M && m < v.fin + UNION_M);
  // Un "vuelve hacia atrás" en los primeros metros es el origen ajustado a la esquina más cercana, no un giro.
  const falsoInicio = (m: Maniobra) => m.giro === "atras" && m.recorrido < UNION_M;
  const lista = ruta.length >= 2 ? maniobras(ruta, s).filter((m) => !dentroDeViaje(m.recorrido) && !falsoInicio(m)) : [];
  const destino = opciones.puntoDestino ?? ruta[ruta.length - 1];
  let peligros = opciones.peligros ?? [];
  const peligrosDichos = new Set<number | string>();
  const avisados = new Set<number>(); // maniobras anunciadas a 40 m
  const ahoraDichos = new Set<number>(); // maniobras anunciadas al llegar
  let recorridoPrevio = 0;
  let empezo = false;
  let fuera = false;
  let ultimoFuera = -Infinity;
  let llego = false;
  let cercaDicho = false;
  let ultimaFrase = -Infinity;

  function actualizar(p: Punto, rumboPersona: number | null, ahora: number): Indicacion {
    const decir = (frase: string, urgente: boolean, texto: string, extra: Partial<Indicacion> = {}): Indicacion => {
      ultimaFrase = ahora;
      return { texto, frase, urgente, restante, fuera: false, llegada: false, ...extra };
    };
    const alDestino = distancia(p, destino);
    if (!ruta.length || ruta.length < 2) {
      const restante = alDestino;
      return { texto: `${mayuscula(opciones.destino)} está a ${metros(alDestino)}.`, frase: null, urgente: false, restante, fuera: false, llegada: alDestino <= LLEGADA_M };
    }
    const pr = proyectar(ruta, s, p, recorridoPrevio);
    recorridoPrevio = Math.max(recorridoPrevio, pr.recorrido);
    const restante = Math.max(0, total - pr.recorrido);

    // Llegada.
    if (alDestino <= LLEGADA_M || (restante <= LLEGADA_M && pr.fuera <= FUERA_M)) {
      const texto = `Llegaste a ${opciones.destino}.`;
      if (llego) return { texto, frase: null, urgente: false, restante, fuera: false, llegada: true };
      llego = true;
      return decir(texto, true, texto, { llegada: true });
    }

    // Peligros avisados por otras personas: una vez cada uno, al acercarse.
    for (const peligro of peligros) {
      if (peligrosDichos.has(peligro.id)) continue;
      const d = distancia(p, peligro.punto);
      if (d > PELIGRO_M) continue;
      peligrosDichos.add(peligro.id);
      const donde = relativo(rumbo(p, peligro.punto), rumboPersona);
      const frase = `Atención: ${peligro.texto}, a ${metros(d)}${donde ? ", " + donde : ""}.`;
      return decir(frase, true, frase);
    }

    // Metro o micro: subir, el viaje y bajar. Bajo tierra el GPS no sirve: no se dice "fuera del trayecto".
    const viaje = viajes.find((v) => pr.recorrido < v.fin + 15 && !v.bajada);
    if (viaje) {
      const e = viaje.etapa;
      const aLaSubida = viaje.inicio - pr.recorrido;
      const aLaBajada = viaje.fin - pr.recorrido;
      const enVehiculo = pr.recorrido > viaje.inicio + 50;
      if (enVehiculo && aLaBajada <= 30) {
        viaje.bajada = true;
        viaje.subida = viaje.bajadaCerca = true;
        fuera = false;
        const texto = `${mayuscula(lugarDeSubida(e, "hasta"))}: el trayecto sigue a pie.`;
        return decir(texto, true, texto);
      }
      if (enVehiculo) {
        const texto = `En ${nombreLineaViaje(e)}, dirección ${e.direccion}. El trayecto deja ${vehiculo(e)} en ${e.hasta.nombre}.`;
        if (!viaje.bajadaCerca && aLaBajada <= AVISO_BAJADA_M[e.modo]) {
          viaje.bajadaCerca = true;
          return decir(`Se acerca ${e.hasta.nombre}: ahí el trayecto deja ${vehiculo(e)}.`, true, texto);
        }
        return { texto, frase: null, urgente: false, restante, fuera: false, llegada: false };
      }
      if (aLaSubida <= EN_PARADA_M && pr.fuera <= FUERA_M * 2) {
        const texto = describirSubida(e);
        viaje.avisada = true;
        if (!viaje.subida) {
          viaje.subida = true;
          return decir(texto, true, texto);
        }
        return { texto, frase: null, urgente: false, restante, fuera: false, llegada: false };
      }
    }

    // Fuera del trayecto: se describe dónde queda, sin ordenar volver.
    if (pr.fuera > FUERA_M) {
      const cercano = puntoEn(ruta, s, pr.recorrido);
      const donde = relativo(rumbo(p, cercano), rumboPersona);
      const texto = `Estás a ${metros(pr.fuera)} del trayecto${donde ? "; el trayecto queda " + donde : ""}.`;
      if (!fuera || ahora - ultimoFuera >= REPETIR_FUERA_MS) {
        fuera = true;
        ultimoFuera = ahora;
        return decir(texto, true, texto, { fuera: true });
      }
      return { texto, frase: null, urgente: false, restante, fuera: true, llegada: false };
    }
    let vuelta = "";
    if (fuera && pr.fuera <= DE_VUELTA_M) {
      fuera = false;
      vuelta = "De nuevo en el trayecto. ";
    } else if (fuera) {
      // Entre 18 y 30 m: todavía no se da por vuelto, para no alternar avisos.
      return { texto: `Estás a ${metros(pr.fuera)} del trayecto.`, frase: null, urgente: false, restante, fuera: true, llegada: false };
    }

    // Lo que sigue: el próximo giro, o la llegada.
    const proxima = lista.findIndex((m) => m.recorrido > pr.recorrido + 3);
    const maniobra = proxima >= 0 ? lista[proxima] : null;
    const hastaGiro = maniobra ? maniobra.recorrido - pr.recorrido : Infinity;
    const adelante = puntoEn(ruta, s, Math.min(total, pr.recorrido + 15));
    const sentido = relativo(rumbo(p, adelante), rumboPersona);
    const sigue = `El camino sigue${sentido ? " " + sentido : ""}`;
    // La estación o parada de subida cuenta como lo próximo, si viene antes que el giro.
    const subida = viajes.find((v) => !v.subida && v.inicio > pr.recorrido - EN_PARADA_M);
    const hastaSubida = subida ? subida.inicio - pr.recorrido : Infinity;
    if (subida && hastaSubida < hastaGiro) {
      const lugar = lugarDeSubida(subida.etapa, "desde");
      const texto = `${sigue}. En ${metros(hastaSubida)}, ${lugar}.`;
      if (!empezo) {
        empezo = true;
        subida.avisada = hastaSubida <= AVISO_GIRO_M;
        return decir(`Trayecto hacia ${opciones.destino}: ${metros(restante)}. ${texto}`, false, texto);
      }
      if (!subida.avisada && hastaSubida <= AVISO_GIRO_M) {
        subida.avisada = true;
        return decir(vuelta + `En ${metros(hastaSubida)}, ${lugar}: ahí el trayecto sigue en ${nombreLineaViaje(subida.etapa)}, `
          + `dirección ${subida.etapa.direccion}.`, false, texto);
      }
      if (vuelta) return decir(vuelta + texto, false, texto);
      if (ahora - ultimaFrase >= RECORDAR_MS) return decir(`Faltan ${metros(restante)}. ${texto}`, false, texto);
      return { texto, frase: null, urgente: false, restante, fuera: false, llegada: false };
    }
    const texto = maniobra
      ? hastaGiro <= GIRO_AHORA_M
        ? `${mayuscula(describirGiro(maniobra.giro))}.`
        : `${sigue}. En ${metros(hastaGiro)}, ${describirGiro(maniobra.giro)}.`
      : `${sigue}. ${mayuscula(opciones.destino)} está a ${metros(restante)}.`;

    if (!empezo) {
      empezo = true;
      if (maniobra && hastaGiro <= AVISO_GIRO_M) avisados.add(proxima);
      if (maniobra && hastaGiro <= GIRO_AHORA_M) ahoraDichos.add(proxima);
      return decir(`Trayecto hacia ${opciones.destino}: ${metros(restante)}. ${texto}`, false, texto);
    }
    if (maniobra && hastaGiro <= GIRO_AHORA_M && !ahoraDichos.has(proxima)) {
      ahoraDichos.add(proxima);
      avisados.add(proxima);
      return decir(vuelta + `Aquí ${describirGiro(maniobra.giro)}.`, true, texto);
    }
    if (maniobra && hastaGiro <= AVISO_GIRO_M && !avisados.has(proxima)) {
      avisados.add(proxima);
      return decir(vuelta + `En ${metros(hastaGiro)}, ${describirGiro(maniobra.giro)}.`, false, texto);
    }
    if (!maniobra && restante <= 60 && !cercaDicho) {
      cercaDicho = true;
      const donde = relativo(rumbo(p, destino), rumboPersona);
      return decir(vuelta + `${mayuscula(opciones.destino)} está a ${metros(alDestino)}${donde ? ", " + donde : ""}.`, false, texto);
    }
    if (vuelta) return decir(vuelta + texto, false, texto);
    if (ahora - ultimaFrase >= RECORDAR_MS) return decir(`Faltan ${metros(restante)}. ${texto}`, false, texto);
    return { texto, frase: null, urgente: false, restante, fuera: false, llegada: false };
  }

  return {
    actualizar,
    /** Cambia la lista de peligros (p. ej. cuando alguien avisa uno nuevo durante el recorrido). */
    peligros(nuevos: PeligroEnRuta[]) {
      peligros = nuevos;
    },
    total,
    maniobras: lista,
    /** Dónde empieza y termina, sobre el trayecto, cada etapa en Metro o micro. */
    viajes: viajes.map(({ etapa, inicio, fin }) => ({ etapa, inicio, fin })),
  };
}
