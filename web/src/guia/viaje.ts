// Indicaciones del trayecto dentro de la guía por cámara. Cerca deja el trayecto en sessionStorage
// ("cerca.viaje") y abre guia.html (incrustada en su pantalla de guía, o sola). Con GPS y brújula,
// el navegador de ./navegacion dice por dónde sigue el camino; la cámara sigue describiendo lo que hay delante.
import { crearVoz, type Voz } from "./audio";
import { crearNavegador, type Indicacion, type PeligroEnRuta, type Punto } from "./navegacion";

export const CLAVE_VIAJE = "cerca.viaje";

export type DatosViaje = {
  destino: string;
  puntoDestino: Punto;
  origen?: Punto;
  tramos: Punto[][];
  peligros: PeligroEnRuta[];
  largo_m?: number;
};

export type MensajeViaje =
  | { tipo: "cerca-peligros"; peligros: PeligroEnRuta[] }
  | { tipo: "cerca-guia-alto"; alto: number }
  | { tipo: "cerca-guia-llegada" }
  | { tipo: "cerca-guia-terminar" };

const esPunto = (p: unknown): p is Punto =>
  Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n)) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

/** Lee y valida el trayecto que dejó Cerca. null si no hay o no sirve. */
export function leerViaje(guardado: string | null): DatosViaje | null {
  if (!guardado) return null;
  try {
    const v = JSON.parse(guardado) as Partial<DatosViaje>;
    if (typeof v.destino !== "string" || !esPunto(v.puntoDestino) || !Array.isArray(v.tramos)) return null;
    const tramos = v.tramos.filter((t): t is Punto[] => Array.isArray(t) && t.length >= 2 && t.every(esPunto));
    const peligros = (Array.isArray(v.peligros) ? v.peligros : []).filter(
      (p): p is PeligroEnRuta => Boolean(p) && esPunto(p.punto) && typeof p.texto === "string");
    return { destino: v.destino, puntoDestino: v.puntoDestino, origen: esPunto(v.origen) ? v.origen : undefined, tramos, peligros,
             largo_m: Number(v.largo_m) || undefined };
  } catch {
    return null;
  }
}

/**
 * Hacia dónde mira la cámara trasera, en grados desde el norte, a partir de la orientación del celular.
 * Sirve con el celular de pie, al pecho (la brújula "de la parte de arriba" no sirve en esa postura).
 */
export function rumboDeCamara(alpha: number, beta: number, gamma: number): number | null {
  const r = Math.PI / 180;
  const [cA, sA, cB, sB, cG, sG] = [Math.cos(alpha * r), Math.sin(alpha * r), Math.cos(beta * r), Math.sin(beta * r), Math.cos(gamma * r), Math.sin(gamma * r)];
  // Eje −z del celular (sale por la cámara trasera) en coordenadas este-norte.
  const este = -(cA * sG + cG * sA * sB);
  const norte = -(sA * sG - cA * cG * sB);
  if (Math.hypot(este, norte) < 0.3) return null; // celular casi horizontal: la cámara mira al suelo o al cielo
  return (Math.atan2(este, norte) / r + 360) % 360;
}

/** Suaviza el rumbo (promedio circular) para que la brújula no salte. */
export function suavizar(previo: number | null, nuevo: number, peso = 0.25): number {
  if (previo == null) return nuevo;
  const d = ((nuevo - previo + 540) % 360) - 180;
  return (previo + d * peso + 360) % 360;
}

const ESTILOS = `
  .viaje { max-width: 40rem; margin: 0 auto; padding: 1rem 1rem 0; display: flex; flex-direction: column; gap: .75rem; }
  .viaje h1 { font-size: 1.5rem; margin: 0; }
  .viaje .indicacion { margin: 0; padding: 1rem; border-radius: .75rem; background: #ffd400; color: #000;
    font-size: 1.7rem; font-weight: 800; line-height: 1.25; min-height: 4.5rem; }
  .viaje .indicacion.fuera { background: #ff9d5c; }
  .viaje .indicacion.llegada { background: #7be08a; }
  .viaje .detalle { margin: 0; font-size: 1.15rem; color: #ddd; }
  .viaje .botones { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; }
  .viaje .botones .principal { grid-column: 1 / -1; }
  .viaje a.boton { display: flex; align-items: center; justify-content: center; min-height: 4rem; border-radius: .75rem;
    border: 3px solid #fff; color: #fff; text-decoration: none; font-size: 1.2rem; }
  .viaje hr { width: 100%; border: 0; border-top: 2px solid #444; margin: .25rem 0 0; }
`;

type Deps = {
  voz: Voz;
  geolocalizacion: Geolocation | undefined;
  ahora: () => number;
  /** Ventana que abrió la guía, si está incrustada en Cerca. */
  padre: Window | null;
};

/** Monta el panel del trayecto. No hace nada si Cerca no dejó un trayecto. */
export function iniciarViaje(raiz: HTMLElement, deps: Partial<Deps> = {}): { detener(): void } | null {
  const datos = leerViaje(sessionStorage.getItem(CLAVE_VIAJE));
  if (!datos) return null;
  const voz = deps.voz ?? crearVoz();
  const geo = deps.geolocalizacion ?? (typeof navigator !== "undefined" ? navigator.geolocation : undefined);
  const ahora = deps.ahora ?? (() => performance.now());
  const padre = deps.padre ?? (window.parent !== window ? window.parent : null);
  const incrustada = Boolean(padre);

  const estilo = document.createElement("style");
  estilo.textContent = ESTILOS;
  document.head.append(estilo);
  raiz.innerHTML = `
    <section class="viaje" aria-labelledby="viaje-titulo">
      <h1 id="viaje-titulo"></h1>
      <p class="indicacion"></p>
      <p class="detalle" aria-live="polite" aria-atomic="true"></p>
      <div class="botones">
        <button type="button" class="principal" id="viaje-empezar">Empezar recorrido</button>
        <button type="button" id="viaje-repetir">Repetir indicación</button>
        ${incrustada ? `<button type="button" id="viaje-terminar">Terminar recorrido</button>`
                     : `<a class="boton" href="./">Volver a Cerca</a>`}
      </div>
      <hr>
    </section>`;
  const $ = <T extends HTMLElement>(s: string) => raiz.querySelector(s) as T;
  const titulo = $("#viaje-titulo");
  const indicacion = $(".indicacion");
  const detalle = $(".detalle");
  const empezar = $<HTMLButtonElement>("#viaje-empezar");
  titulo.textContent = `Hacia ${datos.destino}`;
  indicacion.textContent = "Pulsa «Empezar recorrido» para recibir las indicaciones del camino.";

  const nav = crearNavegador(datos.tramos, {
    destino: datos.destino, puntoDestino: datos.puntoDestino, origen: datos.origen, peligros: datos.peligros,
  });
  detalle.textContent = `Trayecto de unos ${Math.round(datos.largo_m ?? nav.total)} metros.`;

  let activo = false;
  let watch: number | undefined;
  let posicion: Punto | null = null;
  let rumboBrujula: number | null = null;
  let rumboGps: number | null = null;
  let ultimaBrujula = -Infinity;
  let ultima: Indicacion | null = null;
  let intervalo: ReturnType<typeof setInterval> | undefined;
  let bloqueo: { release(): Promise<void> } | null = null;
  let avisoLlegada = false;

  const rumbo = () => (ahora() - ultimaBrujula < 3000 ? rumboBrujula : rumboGps);

  function evaluar() {
    if (!activo || !posicion) return;
    const r = nav.actualizar(posicion, rumbo(), ahora());
    ultima = r;
    indicacion.textContent = r.texto;
    indicacion.classList.toggle("fuera", r.fuera);
    indicacion.classList.toggle("llegada", r.llegada);
    if (r.frase) voz.decir(r.frase, r.urgente);
    if (r.llegada && !avisoLlegada) {
      avisoLlegada = true;
      padre?.postMessage({ tipo: "cerca-guia-llegada" } satisfies MensajeViaje, location.origin);
    }
  }

  function alPosicion(p: GeolocationPosition) {
    const { latitude, longitude, accuracy, heading, speed } = p.coords;
    if (accuracy > 50) {
      detalle.textContent = `Ubicación imprecisa (±${Math.round(accuracy)} m). Buscando una más precisa.`;
      return;
    }
    posicion = [longitude, latitude];
    if (heading != null && Number.isFinite(heading) && (speed ?? 0) > 0.7) rumboGps = heading;
    detalle.textContent = `Ubicación con ±${Math.round(accuracy)} m de precisión.`;
    evaluar();
  }

  function alOrientacion(e: DeviceOrientationEvent & { webkitCompassHeading?: number }) {
    let r: number | null = null;
    if (typeof e.webkitCompassHeading === "number") r = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null && e.beta != null && e.gamma != null) r = rumboDeCamara(e.alpha, e.beta, e.gamma);
    if (r == null) return;
    rumboBrujula = suavizar(rumboBrujula, r);
    ultimaBrujula = ahora();
  }

  async function iniciar() {
    activo = true;
    empezar.textContent = "Pausar indicaciones";
    // iOS pide permiso para la brújula dentro de un gesto.
    const permiso = (globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
    if (permiso) await permiso().catch(() => "denied");
    window.addEventListener("deviceorientationabsolute", alOrientacion as EventListener);
    window.addEventListener("deviceorientation", alOrientacion as EventListener);
    bloqueo = await (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } })
      .wakeLock?.request("screen").catch(() => null) ?? null;
    if (!geo) {
      const t = "Este navegador no comparte la ubicación: no puedo darte indicaciones del camino.";
      indicacion.textContent = t;
      voz.decir(t, true);
      return;
    }
    indicacion.textContent = "Buscando tu ubicación.";
    voz.decir(`Buscando tu ubicación para el trayecto hacia ${datos!.destino}.`, false);
    watch = geo.watchPosition(alPosicion, () => {
      if (!posicion) {
        const t = "No pude obtener tu ubicación. Revisa que el GPS y el permiso de ubicación estén activos.";
        indicacion.textContent = t;
        voz.decir(t, true);
      }
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    intervalo = setInterval(evaluar, 4000);
  }

  function detener() {
    activo = false;
    empezar.textContent = "Seguir con las indicaciones";
    if (watch != null) geo?.clearWatch(watch);
    watch = undefined;
    clearInterval(intervalo);
    window.removeEventListener("deviceorientationabsolute", alOrientacion as EventListener);
    window.removeEventListener("deviceorientation", alOrientacion as EventListener);
    void bloqueo?.release().catch(() => undefined);
    bloqueo = null;
  }

  empezar.addEventListener("click", () => {
    if (activo) {
      detener();
      voz.callar();
      indicacion.textContent = "Indicaciones en pausa.";
      return;
    }
    void iniciar();
    // La guía por cámara arranca con el mismo toque si no hace falta elegir qué buscar.
    const camara = document.querySelector<HTMLButtonElement>("#guia .principal");
    if (camara && !document.querySelector("#guia .objetivos") && /Empezar/.test(camara.textContent ?? "")) camara.click();
  });
  $("#viaje-repetir").addEventListener("click", () => {
    const t = ultima?.texto ?? indicacion.textContent ?? "";
    if (t) voz.decir(t, true);
  });
  raiz.querySelector("#viaje-terminar")?.addEventListener("click", () => {
    detener();
    voz.callar();
    padre?.postMessage({ tipo: "cerca-guia-terminar" } satisfies MensajeViaje, location.origin);
  });

  window.addEventListener("message", (e: MessageEvent<MensajeViaje>) => {
    if (e.origin !== location.origin || e.data?.tipo !== "cerca-peligros") return;
    nav.peligros(e.data.peligros.filter((p) => esPunto(p.punto) && typeof p.texto === "string"));
  });
  window.addEventListener("pagehide", detener);

  // Incrustada: Cerca ajusta la altura del marco al contenido.
  if (padre && typeof ResizeObserver !== "undefined") {
    const avisarAlto = () => padre.postMessage({ tipo: "cerca-guia-alto", alto: document.documentElement.scrollHeight } satisfies MensajeViaje, location.origin);
    new ResizeObserver(avisarAlto).observe(document.body);
    avisarAlto();
  }
  return { detener };
}
