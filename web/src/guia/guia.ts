// Pantalla de la guía por cámara y ciclo principal: capturar → detectar → decidir → voz y pitido.
import { crearTono, crearVoz, type ReproductorTono, type Voz } from "./audio";
import { abrirCamara, capturar, cerrarCamara, mantenerPantalla } from "./camara";
import { DetectorLocal } from "./detectorLocal";
import { DetectorRemoto, urlServidor } from "./detectorRemoto";
import { DetectorHibrido } from "./hibrido";
import { crearGuia } from "./orientacion";
import { prepararSinConexion } from "./sinConexion";
import type { Cuadro, Detector } from "./tipos";
import { CLAVE_VIAJE, crearAcompanante, leerViaje, TIPOS_PELIGRO_GUIA, type Acompanante, type MensajeViaje } from "./viaje";

export type Camara = {
  abrir(video: HTMLVideoElement): Promise<void>;
  capturar(video: HTMLVideoElement): Promise<Cuadro>;
  mantenerPantalla(): Promise<() => void>;
  /** Detiene el stream de la cámara (se apaga el indicador). */
  cerrar(video: HTMLVideoElement): void;
};

/**
 * Recorrido de Cerca: la misma guía lleva hasta el destino. `incrustada`: abierta desde Cerca, que recibe
 * los mensajes (avisar un peligro, ver el mapa, terminar).
 */
export type ViajeGuia = { acompanante: Acompanante; incrustada: boolean; enviar(m: MensajeViaje): void };

export type DepsGuia = { detector: Detector; voz: Voz; tono: ReproductorTono; camara: Camara; viaje?: ViajeGuia };

export const TEXTO_INICIO =
  "Rovalia describe lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";

/** Tiempo mínimo entre el inicio de dos capturas (~4 imágenes por segundo). */
const CADENCIA_MS = 250;

export const AVISO_FALLA = "La guía no está funcionando. Pide ayuda o revisa la conexión.";
const FALLOS_PARA_AVISAR = 3;
const AVISO_FALLA_CADA_MS = 10_000;

export function mensajeDeErrorDeCamara(e: unknown): string {
  const nombre = (e as { name?: string } | null)?.name ?? "";
  if (nombre === "NotAllowedError" || nombre === "SecurityError" || nombre === "PermissionDeniedError") {
    return "Necesito permiso para usar la cámara. Actívalo en el navegador y vuelve a intentar.";
  }
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError" || nombre === "DevicesNotFoundError") {
    return "Este dispositivo no tiene cámara disponible.";
  }
  if (nombre === "NotSupportedError") {
    return "Este navegador no permite usar la cámara en esta página. Ábrela con una dirección https.";
  }
  return "No pude abrir la cámara. Vuelve a intentar.";
}

export const TEXTO_INICIO_VIAJE =
  "Rovalia describe el camino y lo que ve la cámara. No reemplaza tu bastón ni tu perro guía. " +
  "Lleva el celular al pecho con la cámara hacia adelante.";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

const escapar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function pantallaGuia(raiz: HTMLElement, deps: DepsGuia) {
  const { detector, voz, tono, camara, viaje } = deps;
  const acompanante = viaje?.acompanante ?? null;
  const textoInicio = acompanante ? TEXTO_INICIO_VIAJE : TEXTO_INICIO;

  // TODO(red de ayuda): agregar el enlace "Pedir ayuda a un voluntario" a red.html (spec §8) cuando
  // exista esa página; ver docs/superpowers/plans/2026-12-05-rovalia-red-ayuda.md.
  raiz.innerHTML = acompanante
    ? `
    <main class="guia recorrido">
      <h1>Hacia ${escapar(acompanante.destino)}</h1>
      <p class="indicacion"></p>
      <p class="detalle"></p>
      <button type="button" class="principal">Empezar recorrido</button>
      <video class="camara" aria-hidden="true" muted playsinline></video>
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <div class="botones">
        <button type="button" class="repetir">Repetir indicación</button>
        ${viaje!.incrustada ? `<button type="button" class="avisar" aria-expanded="false" aria-controls="tipos-peligro">Avisar un peligro</button>
        <button type="button" class="mapa">Ver el mapa</button>
        <button type="button" class="terminar">Terminar recorrido</button>` : `<a class="boton" href="./">Volver a Cerca</a>`}
      </div>
      <div class="tipos-peligro" id="tipos-peligro" role="group" aria-label="Qué peligro hay" hidden>
        ${TIPOS_PELIGRO_GUIA.map(([clave, nombre]) => `<button type="button" data-peligro="${clave}">${nombre}</button>`).join("")}
      </div>
      <p class="aviso">${textoInicio}</p>
    </main>`
    : `
    <main class="guia">
      <h1>Guía por cámara</h1>
      <p class="aviso">${TEXTO_INICIO}</p>
      <button type="button" class="principal">Empezar guía</button>
      <p class="frase"></p>
      <p class="estado" aria-live="assertive" aria-atomic="true"></p>
      <video class="camara" aria-hidden="true" muted playsinline></video>
    </main>`;

  const principal = raiz.querySelector(".principal") as HTMLButtonElement;
  const estado = raiz.querySelector(".estado") as HTMLElement;
  const fraseVisible = raiz.querySelector(".frase") as HTMLElement;
  const video = raiz.querySelector("video") as HTMLVideoElement;

  let guia: ReturnType<typeof crearGuia> | null = null;
  /** Cambia en cada inicio o pausa: un ciclo viejo se detiene al ver que no es el suyo. */
  let turno = 0;
  let activo = false;
  let soltarPantalla: (() => void) | null = null;
  let fallosSeguidos = 0;
  let ultimoAvisoFalla = -Infinity;
  /** En un recorrido, si la cámara no abre, las indicaciones del camino siguen igual. */
  let conCamara = true;
  acompanante?.montar(raiz.querySelector(".indicacion") as HTMLElement, raiz.querySelector(".detalle") as HTMLElement);

  /** Frases de guía: las dice la voz; aquí solo se ven (no es región viva, para no oírlas dos veces). */
  function mostrar(frase: string) {
    fraseVisible.textContent = frase;
  }

  /** Estado y errores: van a la región aria-live. */
  function mostrarEstado(texto: string) {
    estado.textContent = texto;
  }

  /** Avisos del sistema (modo sin conexión, errores): se dicen cortando lo anterior y van a la región viva. */
  function anunciar(frase: string) {
    voz.decir(frase, true);
    mostrarEstado(frase);
  }

  function ponerBoton() {
    principal.textContent = acompanante
      ? (activo ? "Pausar recorrido" : "Empezar recorrido")
      : (activo ? "Pausar guía" : "Empezar guía");
  }

  /** El trayecto habla cuando le toca: después del obstáculo del camino, o antes si es urgente. */
  function turnoDelTrayecto(camaraHablo: boolean) {
    const f = acompanante?.tomarFrase(camaraHablo, voz.ocupada?.() ?? false, performance.now());
    if (f) voz.decir(f.frase, f.urgente);
  }

  async function ciclo(miTurno: number) {
    while (activo && turno === miTurno) {
      const inicio = performance.now();
      if (!conCamara) {
        turnoDelTrayecto(false);
        await esperar(CADENCIA_MS);
        continue;
      }
      try {
        const cuadro = await camara.capturar(video);
        const dets = await detector.detectar(cuadro);
        if (!activo || turno !== miTurno || !guia) break;
        const m = guia.decidir(dets, performance.now());
        tono.actualizar(m.tono);
        if (m.frase) {
          voz.decir(m.frase, m.urgente);
          mostrar(m.frase);
        }
        turnoDelTrayecto(Boolean(m.frase));
        fallosSeguidos = 0;
      } catch {
        // Un cuadro que falla (p. ej. el modelo local no cargó) no detiene la guía, pero no se calla.
        if (!activo || turno !== miTurno) break;
        guia?.silenciarTono();
        tono.actualizar(null); // sin detección no se sabe qué hay en el camino
        turnoDelTrayecto(false);
        fallosSeguidos++;
        const ahora = performance.now();
        if (fallosSeguidos >= FALLOS_PARA_AVISAR && ahora - ultimoAvisoFalla >= AVISO_FALLA_CADA_MS) {
          ultimoAvisoFalla = ahora;
          anunciar(AVISO_FALLA);
        }
      }
      await esperar(Math.max(0, CADENCIA_MS - (performance.now() - inicio)));
    }
  }

  async function empezar() {
    acompanante?.empezar(); // primero: la brújula de iOS pide permiso dentro del gesto
    conCamara = true;
    tono.preparar(); // dentro del gesto del usuario: algunos navegadores solo dejan sonar desde ahí
    guia = crearGuia(); // estado limpio: al reanudar no arrastra un "Pasaste" viejo
    activo = true;
    const miTurno = ++turno;
    ponerBoton();
    // Una sola frase: con la voz ocupada, una segunda frase no urgente se descartaría.
    const avisoVoz = voz.lang.toLowerCase().startsWith("es")
      ? ""
      : ` No encontré una voz en español; usaré ${voz.voz}.`;
    voz.decir(textoInicio + avisoVoz, false);
    mostrar(textoInicio);
    mostrarEstado(avisoVoz.trim());
    try {
      await camara.abrir(video);
    } catch (e) {
      if (turno !== miTurno) return;
      if (acompanante) {
        // Sin cámara, el recorrido sigue con las indicaciones del camino.
        conCamara = false;
        anunciar(mensajeDeErrorDeCamara(e) + " Sigo con las indicaciones del camino, sin describir lo que hay delante.");
        void ciclo(miTurno);
        return;
      }
      pausar();
      anunciar(mensajeDeErrorDeCamara(e));
      return;
    }
    if (turno !== miTurno) return;
    soltarPantalla = await camara.mantenerPantalla();
    if (turno !== miTurno) {
      soltarPantalla();
      soltarPantalla = null;
      return;
    }
    void ciclo(miTurno);
  }

  function pausar() {
    activo = false;
    turno++;
    acompanante?.pausar();
    voz.callar();
    tono.detener();
    camara.cerrar(video);
    soltarPantalla?.();
    soltarPantalla = null;
    ponerBoton();
  }

  principal.addEventListener("click", () => {
    if (activo) {
      pausar();
      mostrarEstado(acompanante ? "Recorrido en pausa." : "Guía en pausa.");
    } else {
      void empezar();
    }
  });

  if (acompanante && viaje) {
    raiz.querySelector(".repetir")?.addEventListener("click", () => voz.decir(acompanante.vigente(), true));
    const avisarBoton = raiz.querySelector(".avisar") as HTMLButtonElement | null;
    const tipos = raiz.querySelector(".tipos-peligro") as HTMLElement;
    avisarBoton?.addEventListener("click", () => {
      tipos.hidden = !tipos.hidden;
      avisarBoton.setAttribute("aria-expanded", String(!tipos.hidden));
      if (!tipos.hidden) (tipos.querySelector("button") as HTMLButtonElement).focus();
    });
    for (const b of tipos.querySelectorAll<HTMLButtonElement>("[data-peligro]")) {
      b.addEventListener("click", () => {
        tipos.hidden = true;
        avisarBoton?.setAttribute("aria-expanded", "false");
        mostrarEstado("Enviando el aviso de peligro.");
        viaje.enviar({ tipo: "cerca-guia-peligro", peligro: b.dataset.peligro! });
      });
    }
    raiz.querySelector(".mapa")?.addEventListener("click", () => viaje.enviar({ tipo: "cerca-guia-mapa" }));
    raiz.querySelector(".terminar")?.addEventListener("click", () => {
      pausar();
      viaje.enviar({ tipo: "cerca-guia-terminar" });
    });
  }

  /** Llegada: el botón de terminar invita a valorar el camino. */
  function llegada() {
    const terminar = raiz.querySelector(".terminar");
    if (terminar) terminar.textContent = "Terminar y valorar el camino";
  }

  return { anunciar, informar: mostrarEstado, pausar, empezar, llegada };
}

/** Arranque de la página real: el modelo del celular es el detector (el servidor del notebook solo con ?servidor=, para desarrollo), voz, pitido y cámara. */
export function iniciar(raiz: HTMLElement): void {
  const url = urlServidor(location, localStorage);
  const remoto = url ? new DetectorRemoto(url) : null;
  let pantalla: ReturnType<typeof pantallaGuia> | null = null;
  const avisar = (frase: string) => pantalla?.anunciar(frase);

  // El aviso del modelo limitado (DetectorLocal.aviso) lo dice el detector al usar el modelo del celular.
  const local = async () => {
    const base = import.meta.env.BASE_URL;
    return DetectorLocal.crear(`${base}modelos/guia.onnx`, `${base}modelos/clases.json`);
  };

  const detector = new DetectorHibrido(remoto, local, avisar);
  // El modelo del celular se descarga ya, mientras hay red: debe servir aunque se corte el wifi.
  void detector.precargar();
  // La página, el código y el modelo quedan guardados: la próxima vez abre sin internet.
  // Solo en el build: en desarrollo, un service worker serviría archivos viejos.
  if (import.meta.env.PROD) {
    void prepararSinConexion(`${import.meta.env.BASE_URL}sw.js`, (texto) => pantalla?.informar(texto));
  }

  // Recorrido de Cerca: el trayecto que dejó en sessionStorage antes de abrir la guía.
  let guardado: string | null = null;
  try {
    guardado = sessionStorage.getItem(CLAVE_VIAJE);
  } catch {
    // Sin sessionStorage la guía funciona como siempre, sin trayecto.
  }
  const datos = new URLSearchParams(location.search).has("viaje") ? leerViaje(guardado) : null;
  const padre = window.parent !== window ? window.parent : null;
  const enviar = (m: MensajeViaje) => padre?.postMessage(m, location.origin);
  const viaje = datos
    ? {
        acompanante: crearAcompanante(datos, {
          alLlegar: () => {
            pantalla?.llegada();
            enviar({ tipo: "cerca-guia-llegada" });
          },
        }),
        incrustada: Boolean(padre),
        enviar,
      }
    : undefined;
  if (viaje) {
    window.addEventListener("message", (e: MessageEvent<MensajeViaje>) => {
      if (e.origin !== location.origin || e.source !== padre) return;
      if (e.data?.tipo === "cerca-peligros") viaje.acompanante.peligros(e.data.peligros);
      if (e.data?.tipo === "cerca-peligro-enviado") pantalla?.anunciar(e.data.mensaje);
    });
  }

  pantalla = pantallaGuia(raiz, {
    detector,
    voz: crearVoz(),
    tono: crearTono(),
    camara: { abrir: abrirCamara, capturar, mantenerPantalla, cerrar: cerrarCamara },
    viaje,
  });
}
