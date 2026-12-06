// Relevamiento en terreno: el equipo recorre el campus y etiqueta tramos, marca puntos y graba
// caminos que faltan. Spec: docs/superpowers/specs/2026-12-06-rovalia-relevamiento-campus-design.md
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import * as api from "./api";
import { abrirCamara, cerrarCamara } from "../guia/camara";
import { DetectorRelevamiento } from "./detector";
import { accionesDe, describirAccion, Estabilizador, ETIQUETAS } from "./vision";
import {
  agregarAlTrazo, clasificarPendiente, Cola, nuevoUid, esErrorDeRed, estadoObjetivos, formatoPct, Inclinometro,
  marcasCerca, metros, MOTIVOS, PUNTOS, RADIO_OBJETIVO, resumenCambios, tramoMasCercano, validarCambios,
  type Cambios, type MarcaPunto, type Objetivo, type Operacion, type PropiedadesTramo, type Punto, type TipoPunto, type Tramo,
} from "./logica";

const CAMPUS: Punto = [-70.5008, -33.3918];
const CAJA_CAMPUS: api.Caja = { minLat: -33.3960, minLon: -70.5070, maxLat: -33.3880, maxLon: -70.4950 };
// Recinto de la UDD en OSM (Campus Rector Ernesto Silva Bafalluy): para contar el avance.
const RECINTO: api.Caja = { minLat: -33.3934, minLon: -70.5035, maxLat: -33.3905, maxLon: -70.4984 };
const RADIO_CERCANO = 25;
const REFRESCO_MS = 15_000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cola = new Cola(localStorage);

let codigo = localStorage.getItem("relevar.codigo") ?? "";
let autor = localStorage.getItem("relevar.autor") ?? "";
let mapa: maplibregl.Map;
let tramos: Tramo[] = [];
let yo: { p: Punto; precision: number } | null = null;
let seleccion: Tramo | null = null;
// Lugares del mapa interno de la UDD y de OpenStreetMap que conviene revisar en terreno.
let objetivos: Objetivo[] = [];
let marcasPunto: MarcaPunto[] = [];
let trazo: Punto[] | null = null;
let enviando = false;

// ---------- Avisos ----------

let avisoTimer = 0;
function avisar(texto: string, tipo: "ok" | "error" = "ok") {
  const el = $("aviso");
  el.textContent = texto;
  el.dataset.tipo = tipo;
  el.hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = window.setTimeout(() => { el.hidden = true; }, 4000);
}

function mostrarEstado() {
  const n = cola.pendientes().length;
  $("estado").textContent = n ? `${n} sin enviar` : navigator.onLine ? "En línea" : "Sin conexión";
  $("estado").dataset.pendientes = String(n > 0);
}

// ---------- Entrada con código ----------

async function entrar(ev: SubmitEvent) {
  ev.preventDefault();
  const c = ($("codigo") as HTMLInputElement).value.trim();
  const a = ($("autor") as HTMLInputElement).value.trim();
  if (!c || !a) return;
  const boton = (ev.target as HTMLFormElement).querySelector("button")!;
  boton.disabled = true;
  try {
    const r = await api.entrar(c);
    if (!r.ok) {
      $("entrada-error").textContent = "Ese código no es válido.";
      return;
    }
    codigo = c; autor = a;
    localStorage.setItem("relevar.codigo", c);
    localStorage.setItem("relevar.autor", a);
    localStorage.setItem("relevar.equipo", r.equipo ?? "");
    iniciar();
  } catch (e) {
    $("entrada-error").textContent = (e as Error).message;
  } finally {
    boton.disabled = false;
  }
}

function salir() {
  localStorage.removeItem("relevar.codigo");
  location.reload();
}

// ---------- Mapa ----------

const VACIO = { type: "FeatureCollection" as const, features: [] };

function iniciarMapa() {
  mapa = new maplibregl.Map({
    container: "mapa",
    style: "https://tiles.openfreemap.org/styles/liberty",
    center: CAMPUS,
    zoom: 17,
    maxPitch: 0,
  });
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  mapa.on("load", () => {
    for (const s of ["tramos", "seleccion", "objetivos", "marcas", "trazo", "yo"]) mapa.addSource(s, { type: "geojson", data: VACIO });
    mapa.addLayer({ id: "seleccion", type: "line", source: "seleccion",
      paint: { "line-color": "#1a56db", "line-width": 16, "line-opacity": 0.45 }, layout: { "line-cap": "round" } });
    mapa.addLayer({ id: "tramos-podotactil", type: "line", source: "tramos", filter: ["==", ["get", "guia_podotactil"], true],
      paint: { "line-color": "#f2c200", "line-width": 11 }, layout: { "line-cap": "round" } });
    mapa.addLayer({ id: "tramos-sin-datos", type: "line", source: "tramos",
      filter: ["==", ["get", "accesible_silla"], "desconocido"],
      paint: { "line-color": ["case", ["to-boolean", ["get", "relevado_en"]], "#4b5563", "#9ca3af"],
        "line-width": 5, "line-dasharray": [2, 1.2] } });
    mapa.addLayer({ id: "tramos-con-datos", type: "line", source: "tramos",
      filter: ["!=", ["get", "accesible_silla"], "desconocido"],
      paint: { "line-color": ["match", ["get", "accesible_silla"], "si", "#15803d", "#b3261e"], "line-width": 6 },
      layout: { "line-cap": "round" } });
    mapa.addLayer({ id: "trazo", type: "line", source: "trazo",
      paint: { "line-color": "#c2410c", "line-width": 6, "line-dasharray": [1, 0.6] } });
    mapa.addLayer({ id: "objetivos", type: "circle", source: "objetivos",
      paint: { "circle-radius": 12, "circle-color": "rgba(255,255,255,0.35)", "circle-stroke-width": 3,
        "circle-stroke-color": ["case", ["get", "hecho"], "#15803d", "#ea580c"] } });
    mapa.addLayer({ id: "objetivos-texto", type: "symbol", source: "objetivos", minzoom: 17,
      layout: { "text-field": ["get", "nombre"], "text-font": ["Noto Sans Regular"], "text-size": 11,
        "text-offset": [0, -1.6], "text-anchor": "bottom", "text-optional": true },
      paint: { "text-color": "#7c2d12", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
    mapa.addLayer({ id: "marcas", type: "circle", source: "marcas", filter: ["==", ["get", "tipo"], "punto"],
      paint: { "circle-radius": 8, "circle-color": "#6d28d9", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    mapa.addLayer({ id: "marcas-texto", type: "symbol", source: "marcas", filter: ["==", ["get", "tipo"], "punto"],
      layout: { "text-field": ["get", "etiqueta"], "text-font": ["Noto Sans Regular"], "text-size": 12,
        "text-offset": [0, 1.3], "text-anchor": "top" },
      paint: { "text-color": "#3b0764", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
    mapa.addLayer({ id: "yo", type: "circle", source: "yo",
      paint: { "circle-radius": 8, "circle-color": "#1a56db", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    mapa.on("click", tocarMapa);
    for (const capa of ["tramos-sin-datos", "tramos-con-datos"]) {
      mapa.on("mouseenter", capa, () => { mapa.getCanvas().style.cursor = "pointer"; });
      mapa.on("mouseleave", capa, () => { mapa.getCanvas().style.cursor = ""; });
    }
    void cargarObjetivos();
    void refrescar();
  });
}

async function cargarObjetivos() {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}relevar/objetivos-udd.geojson`);
    objetivos = (await r.json()).features;
    pintarObjetivos();
  } catch {
    // Sin la capa de objetivos la herramienta funciona igual.
  }
}

function pintarObjetivos() {
  fuente("objetivos")?.setData({ type: "FeatureCollection", features: estadoObjetivos(objetivos, marcasPunto) } as
    unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
}

function fuente(id: string) {
  return mapa?.getSource(id) as maplibregl.GeoJSONSource | undefined;
}

function cajaVisible(): api.Caja {
  if (!mapa || mapa.getZoom() < 15) return CAJA_CAMPUS;
  const b = mapa.getBounds();
  return { minLat: b.getSouth(), minLon: b.getWest(), maxLat: b.getNorth(), maxLon: b.getEast() };
}

function pintarTramos() {
  fuente("tramos")?.setData({ type: "FeatureCollection", features: tramos });
  fuente("seleccion")?.setData(seleccion ? { type: "FeatureCollection", features: [seleccion] } : VACIO);
}

function tocarMapa(ev: maplibregl.MapMouseEvent) {
  if (trazo) return;
  const r = 14;
  const caja: [maplibregl.PointLike, maplibregl.PointLike] = [[ev.point.x - r, ev.point.y - r], [ev.point.x + r, ev.point.y + r]];
  const nombre = mapa.queryRenderedFeatures(caja, { layers: ["objetivos"] })[0]?.properties?.nombre;
  const o = nombre && objetivos.find(x => x.properties.nombre === nombre
    && metros(x.geometry.coordinates, [ev.lngLat.lng, ev.lngLat.lat]) < 60);
  if (o) return abrirObjetivo(o);
  const cerca = mapa.queryRenderedFeatures(
    [[ev.point.x - r, ev.point.y - r], [ev.point.x + r, ev.point.y + r]],
    { layers: ["tramos-sin-datos", "tramos-con-datos", "tramos-podotactil"] });
  const ids = new Set(cerca.map(f => f.properties?.id as number));
  const candidatos = tramos.filter(t => ids.has(t.properties.id));
  const t = tramoMasCercano([ev.lngLat.lng, ev.lngLat.lat], candidatos, 60);
  if (t) abrirTramo(t);
}

// ---------- Datos ----------

async function refrescar() {
  if (document.hidden) return;
  const caja = cajaVisible();
  try {
    const [t, m] = await Promise.all([api.tramos(caja), api.marcas(codigo, caja)]);
    tramos = t.features;
    if (seleccion) seleccion = tramos.find(x => x.properties.id === seleccion!.properties.id) ?? null;
    pintarTramos();
    fuente("marcas")?.setData({
      type: "FeatureCollection",
      features: m.mapa.features.map(f => {
        const g = f as { properties: { punto?: TipoPunto } };
        return { ...g, properties: { ...g.properties, etiqueta: g.properties.punto ? PUNTOS[g.properties.punto] : "" } };
      }),
    } as unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
    marcasPunto = m.mapa.features.flatMap(f => {
      const g = f as { geometry: { type: string; coordinates: Punto }; properties: { punto?: TipoPunto } };
      return g.geometry.type === "Point" && g.properties.punto ? [{ p: g.geometry.coordinates, punto: g.properties.punto }] : [];
    });
    pintarObjetivos();
    ultimas = m.ultimas;
    if ($("hoja").dataset.modo === "ultimas") abrirUltimas();
    mostrarCobertura();
  } catch (e) {
    if ((e as api.ErrorRelevamiento).codigo === "codigo_invalido") salir();
  }
  mostrarEstado();
}

function mostrarCobertura() {
  const enCampus = tramos.filter(t => {
    const [lon, lat] = t.geometry.coordinates[0];
    return lat >= RECINTO.minLat && lat <= RECINTO.maxLat && lon >= RECINTO.minLon && lon <= RECINTO.maxLon;
  });
  const hechos = enCampus.filter(t => t.properties.relevado_en).length;
  $("cobertura").textContent = enCampus.length ? `${hechos} de ${enCampus.length} tramos relevados` : "";
}

async function vaciarCola() {
  if (enviando || !cola.pendientes().length) return mostrarEstado();
  enviando = true;
  try {
    const r = await cola.enviar(op => api.enviar(codigo, autor, op));
    if (r.enviadas) avisar(r.enviadas === 1 ? "Marca enviada." : `${r.enviadas} marcas enviadas.`);
    for (const c of r.descartadas) avisar(new api.ErrorRelevamiento(c).message, "error");
    if (r.enviadas || r.descartadas.length) void refrescar();
  } finally {
    enviando = false;
    mostrarEstado();
  }
}

/** Envía ya; si no hay red, la deja en la cola. */
async function guardar(sinUid: Operacion): Promise<api.Respuesta | null> {
  // El uid se fija antes del primer intento: si la respuesta se pierde, el reintento no duplica.
  const op: Operacion = { ...sinUid, uid: sinUid.uid ?? nuevoUid() };
  if (cola.pendientes().length) {
    cola.agregar(op);
    void vaciarCola();
    return null;
  }
  try {
    const r = await api.enviar(codigo, autor, op);
    return r;
  } catch (e) {
    if (esErrorDeRed(e)) {
      cola.agregar(op);
      mostrarEstado();
      avisar(new api.ErrorRelevamiento("sin_conexion").message, "error");
      return null;
    }
    throw e;
  }
}

// ---------- GPS ----------

function iniciarGps() {
  if (!navigator.geolocation) {
    avisar("Este navegador no da la ubicación.", "error");
    return;
  }
  navigator.geolocation.watchPosition(pos => {
    const p: Punto = [pos.coords.longitude, pos.coords.latitude];
    const primera = !yo;
    yo = { p, precision: pos.coords.accuracy };
    fuente("yo")?.setData({ type: "Feature", geometry: { type: "Point", coordinates: p }, properties: {} });
    $("precision").textContent = `GPS ± ${Math.round(pos.coords.accuracy)} m`;
    if (primera && metros(p, CAMPUS) < 1500) mapa?.easeTo({ center: p });
    if (trazo) {
      trazo = agregarAlTrazo(trazo, p, pos.coords.accuracy);
      pintarTrazo();
    }
  }, err => {
    $("precision").textContent = err.code === err.PERMISSION_DENIED ? "Sin permiso de ubicación" : "Sin GPS";
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}

// ---------- Hoja inferior ----------

function abrirHoja(modo: string, contenido: HTMLElement) {
  const hoja = $("hoja");
  hoja.dataset.modo = modo;
  hoja.replaceChildren(contenido);
  hoja.hidden = false;
  hoja.querySelector<HTMLElement>("h2")?.focus();
}

function cerrarHoja() {
  if (midiendo) dejarDeMedir();
  $("hoja").hidden = true;
  $("hoja").dataset.modo = "";
  seleccion = null;
  pintarTramos();
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...hijos: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...hijos);
  return e;
}

function titulo(texto: string) {
  return el("h2", { tabIndex: -1, textContent: texto });
}

function botonesFinales(principal: string, alGuardar: () => void, secundario = "Cancelar", alCancelar = cerrarHoja) {
  const guardarBtn = el("button", { type: "button", className: "principal", textContent: principal });
  guardarBtn.addEventListener("click", alGuardar);
  const cancelar = el("button", { type: "button", textContent: secundario });
  cancelar.addEventListener("click", alCancelar);
  return el("div", { className: "acciones-hoja" }, cancelar, guardarBtn);
}

/** Un grupo de botones donde se elige uno (o ninguno, tocando de nuevo el elegido). */
function grupo<V extends string | boolean>(nombre: string, opciones: [V, string][], alCambiar: (v: V | undefined) => void) {
  const caja = el("fieldset", { className: "grupo" }, el("legend", { textContent: nombre }));
  const botones = opciones.map(([v, texto]) => {
    const b = el("button", { type: "button", textContent: texto });
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      const activo = b.getAttribute("aria-pressed") === "true";
      for (const x of botones) x.setAttribute("aria-pressed", "false");
      if (!activo) b.setAttribute("aria-pressed", "true");
      alCambiar(activo ? undefined : v);
    });
    return b;
  });
  caja.append(el("div", { className: "opciones" }, ...botones));
  return caja;
}

function describirTramo(p: PropiedadesTramo): string {
  const partes: string[] = [];
  partes.push(p.accesible_silla === "si" ? "Accesible en silla"
    : p.accesible_silla === "no" ? `No accesible${p.motivo_no_accesible ? ` (${MOTIVOS[p.motivo_no_accesible as keyof typeof MOTIVOS] ?? p.motivo_no_accesible})` : ""}`
    : "Silla: sin dato");
  if (p.pendiente_pct != null) partes.push(`pendiente ${Math.round(p.pendiente_pct)} %`);
  if (p.ruido_fuente === "relevamiento" && p.ruido != null) partes.push(p.ruido >= 0.6 ? "ruidoso" : p.ruido >= 0.3 ? "ruido medio" : "tranquilo");
  if (p.aglomeracion != null && p.aglomeracion >= 0.3) partes.push(p.aglomeracion >= 0.6 ? "mucha gente" : "gente media");
  if (p.banca_cerca) partes.push("banca cerca");
  if (p.guia_podotactil) partes.push("guía podotáctil");
  return partes.join(" · ") + (p.relevado_en ? "" : " · aún sin relevar");
}

function abrirTramo(t: Tramo) {
  seleccion = t;
  pintarTramos();
  const cambios: Cambios = {};
  const motivo = grupo<keyof typeof MOTIVOS>("Motivo", Object.entries(MOTIVOS) as [keyof typeof MOTIVOS, string][],
    v => { if (v) cambios.motivo = v; else delete cambios.motivo; });
  motivo.hidden = true;
  const poner = <K extends keyof Cambios>(k: K) => (v: Cambios[K] | undefined) => {
    if (v === undefined) delete cambios[k]; else cambios[k] = v;
  };
  const silla = grupo<"si" | "no">("Silla de ruedas", [["si", "Accesible"], ["no", "No accesible"]], v => {
    poner("accesible_silla")(v);
    motivo.hidden = v !== "no";
    if (v !== "no") {
      delete cambios.motivo;
      for (const b of motivo.querySelectorAll("button")) b.setAttribute("aria-pressed", "false");
    }
  });
  const largo = t.properties.largo_m != null ? ` · ${Math.round(t.properties.largo_m)} m` : "";
  abrirHoja("tramo", el("div", {},
    titulo(`Tramo${largo}${t.properties.nuevo ? " (camino grabado)" : ""}`),
    el("p", { className: "actual", textContent: describirTramo(t.properties) }),
    silla, motivo,
    grupo("Guía podotáctil", [[true, "Tiene"], [false, "No tiene"]], poner("podotactil")),
    grupo("Pendiente", [["plana", "Plano"], ["suave", "Suave"], ["fuerte", "Fuerte"]], poner("pendiente")),
    botonMedir(t),
    grupo("Ruido", [["bajo", "Tranquilo"], ["medio", "Medio"], ["alto", "Ruidoso"]], poner("ruido")),
    grupo("Gente", [["poca", "Poca"], ["media", "Media"], ["mucha", "Mucha"]], poner("gente")),
    grupo("Banca a menos de 75 m", [[true, "Sí"], [false, "No"]], poner("banca")),
    botonesFinales("Guardar", async () => {
      if (!validarCambios(cambios)) {
        avisar("Elige al menos una opción.", "error");
        return;
      }
      try {
        const r = await guardar({ tipo: "tramo", tramo_id: t.properties.id, cambios: { ...cambios } });
        if (r?.tramo) {
          Object.assign(t.properties, r.tramo);
          avisar(`Guardado: ${resumenCambios(cambios)}`);
        } else {
          avisar(`En cola: ${resumenCambios(cambios)}`);
        }
        cerrarHoja();
      } catch (e) {
        avisar((e as Error).message, "error");
      }
    }),
  ));
}

function tramoCercano() {
  if (!yo) return avisar("Todavía no hay ubicación.", "error");
  const t = tramoMasCercano(yo.p, tramos, RADIO_CERCANO);
  if (!t) return avisar(`No hay tramos a menos de ${RADIO_CERCANO} m. Toca el tramo en el mapa.`, "error");
  mapa.easeTo({ center: yo.p });
  abrirTramo(t);
}

function abrirPunto() {
  if (!yo) return avisar("Todavía no hay ubicación.", "error");
  const posicion = yo;
  let elegido: TipoPunto | undefined;
  const nota = el("input", { type: "text", maxLength: 200, placeholder: "Nota (opcional)", id: "nota" });
  abrirHoja("punto", el("div", {},
    titulo("Marcar un punto aquí"),
    el("p", { className: "actual", textContent: `En tu posición (GPS ± ${Math.round(posicion.precision)} m).` }),
    grupo<TipoPunto>("Qué hay", Object.entries(PUNTOS) as [TipoPunto, string][], v => { elegido = v; }),
    el("label", { className: "nota", htmlFor: "nota", textContent: "Nota" }), nota,
    botonesFinales("Guardar punto", async () => {
      if (!elegido) return avisar("Elige qué hay.", "error");
      try {
        const r = await guardar({ tipo: "punto", lat: posicion.p[1], lon: posicion.p[0], punto: elegido, nota: nota.value.trim() });
        avisar(r ? `${PUNTOS[elegido]} guardado.` : `${PUNTOS[elegido]} en cola.`);
        cerrarHoja();
        void refrescar();
      } catch (e) {
        avisar((e as Error).message, "error");
      }
    }),
  ));
}

function abrirObjetivo(o: Objetivo) {
  const { nombre, revisar, adentro, fuente: origen } = o.properties;
  const cerca = Object.entries(marcasCerca(o, marcasPunto)) as [TipoPunto, number][];
  const distancia = yo ? `A ${Math.round(metros(yo.p, o.geometry.coordinates))} m de ti. ` : "";
  abrirHoja("objetivo", el("div", {},
    titulo(nombre),
    el("p", { className: "actual", textContent: `${distancia}Ubicación aproximada (±15 m), de ${origen}.` }),
    el("fieldset", { className: "grupo" }, el("legend", { textContent: "Qué revisar" }),
      el("ul", {}, ...revisar.map(t => el("li", { textContent: t })))),
    ...(adentro?.length ? [el("p", { textContent: `Adentro: ${adentro.join(", ")}.` })] : []),
    el("p", { className: "actual", textContent: cerca.length
      ? `Ya marcado a menos de ${RADIO_OBJETIVO} m: ${cerca.map(([t, n]) => `${PUNTOS[t]}${n > 1 ? ` ×${n}` : ""}`).join(", ")}.`
      : "Nadie ha marcado nada aquí todavía." }),
    botonesFinales("Marcar un punto", () => abrirPunto(), "Cerrar"),
  ));
}

// ---------- Grabar un camino ----------

function largoTrazo(t: Punto[]) {
  let m = 0;
  for (let i = 1; i < t.length; i++) m += metros(t[i - 1], t[i]);
  return m;
}

function pintarTrazo() {
  fuente("trazo")?.setData(trazo && trazo.length > 1
    ? { type: "Feature", geometry: { type: "LineString", coordinates: trazo }, properties: {} } : VACIO);
  const info = document.getElementById("trazo-info");
  if (info && trazo) info.textContent = `${trazo.length} puntos · ${Math.round(largoTrazo(trazo))} m`;
}

function grabarCamino() {
  trazo = [];
  if (yo) trazo = agregarAlTrazo(trazo, yo.p, yo.precision);
  pintarTrazo();
  abrirHoja("trazo", el("div", {},
    titulo("Grabando un camino"),
    el("p", { className: "actual" }, "Camina por el camino que falta, de un cruce a otro. Empieza y termina cerca de un camino que ya esté en el mapa."),
    el("p", { id: "trazo-info", className: "grande", textContent: "0 puntos · 0 m" }),
    botonesFinales("Terminar y guardar", async () => {
      const t = trazo ?? [];
      if (t.length < 2 || largoTrazo(t) < 5) return avisar("Camina al menos 5 m con buen GPS.", "error");
      try {
        const r = await guardar({ tipo: "trazo", coords: t });
        avisar(r ? "Camino guardado. Ahora puedes etiquetarlo." : "Camino en cola.");
        terminarTrazo();
        void refrescar();
      } catch (e) {
        avisar((e as Error).message, "error");
      }
    }, "Descartar", terminarTrazo),
  ));
  pintarTrazo();
}

function terminarTrazo() {
  trazo = null;
  pintarTrazo();
  cerrarHoja();
}

// ---------- Últimas marcas ----------

let ultimas: api.Marca[] = [];

function textoMarca(m: api.Marca): string {
  if (m.tipo === "punto") return `${PUNTOS[m.cambios.punto as TipoPunto] ?? "Punto"}${m.cambios.nota ? `: ${m.cambios.nota}` : ""}`;
  if (m.tipo === "trazo") return "Camino grabado";
  return resumenCambios(m.cambios);
}

function abrirUltimas() {
  const lista = el("ul", { className: "ultimas" });
  for (const m of ultimas) {
    const hora = new Date(m.creado_en).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
    const ver = el("button", { type: "button", className: "enlace", textContent: textoMarca(m) });
    ver.addEventListener("click", () => mapa.easeTo({ center: m.centro, zoom: 18 }));
    const borrar = el("button", { type: "button", textContent: "Deshacer" });
    borrar.addEventListener("click", async () => {
      if (!confirm(`¿Deshacer «${textoMarca(m)}»?`)) return;
      try {
        await api.deshacer(codigo, m.id);
        avisar("Marca deshecha.");
        await refrescar();
      } catch (e) {
        avisar((e as Error).message, "error");
      }
    });
    lista.append(el("li", {}, ver, el("span", { className: "meta", textContent: `${m.autor ?? "?"} · ${hora}` }), borrar));
  }
  const pendientes = cola.pendientes().length;
  abrirHoja("ultimas", el("div", {},
    titulo("Últimas marcas"),
    el("p", { className: "actual", textContent: pendientes ? `${pendientes} marcas esperan conexión para enviarse.` : "Todo enviado." }),
    ultimas.length ? lista : el("p", { textContent: "Todavía no hay marcas en esta zona." }),
    botonesFinales("Cerrar", cerrarHoja, "Salir del equipo", () => { if (confirm("¿Salir? Tendrás que escribir el código otra vez.")) salir(); }),
  ));
}

// ---------- Medir la inclinación del terreno ----------
// Con el acelerómetro: el teléfono se apoya en el suelo y se guarda el % en el tramo.

const inclinometro = new Inclinometro();
let midiendo = false;

function alMoverse(ev: DeviceMotionEvent) {
  const g = ev.accelerationIncludingGravity;
  if (g?.x == null || g.y == null || g.z == null) return;
  inclinometro.agregar(performance.now(), g.x, g.y, g.z);
}

async function permisoMovimiento(): Promise<boolean> {
  const D = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<"granted" | "denied"> };
  if (typeof D?.requestPermission !== "function") return true;   // Android: no se pide
  try {
    return (await D.requestPermission()) === "granted";          // iPhone: hay que pedirlo con un toque
  } catch {
    return false;
  }
}

function botonMedir(t: Tramo) {
  const b = el("button", { type: "button", className: "medir", textContent: "Medir la pendiente con el teléfono" });
  b.addEventListener("click", () => void abrirPendiente(t));
  return b;
}

function dejarDeMedir() {
  midiendo = false;
  window.removeEventListener("devicemotion", alMoverse);
}

async function abrirPendiente(destino?: Tramo) {
  if (typeof DeviceMotionEvent === "undefined") return avisar("Este teléfono no da la inclinación.", "error");
  if (!(await permisoMovimiento())) return avisar("Sin permiso para leer la inclinación del teléfono.", "error");
  inclinometro.reiniciar();
  window.addEventListener("devicemotion", alMoverse);
  midiendo = true;

  const lectura = el("p", { className: "lectura", textContent: "—" });
  const detalle = el("p", { className: "actual", textContent: "Apoya el teléfono en el suelo, con la pantalla hacia arriba, y no lo toques." });
  const noAccesible = el("input", { type: "checkbox", id: "pend-no-accesible" });
  const filaNoAccesible = el("label", { className: "casilla", htmlFor: "pend-no-accesible" }, noAccesible, " Marcar no accesible en silla (pendiente)");
  filaNoAccesible.hidden = true;
  let fija: { pct: number } | null = null;
  const guardarBtn = el("button", { type: "button", className: "principal", textContent: "Guardar en el tramo", disabled: true });
  const volver = el("button", { type: "button", textContent: "Medir otra vez" });
  volver.addEventListener("click", () => { fija = null; inclinometro.reiniciar(); guardarBtn.disabled = true; });
  const cancelar = el("button", { type: "button", textContent: "Cancelar" });
  cancelar.addEventListener("click", () => { dejarDeMedir(); cerrarHoja(); });
  guardarBtn.addEventListener("click", async () => {
    if (!fija) return;
    const t = destino ?? (yo ? tramoMasCercano(yo.p, tramos, RADIO_CERCANO) : null);
    if (!t) return avisar(yo ? `No hay tramos a menos de ${RADIO_CERCANO} m.` : "Todavía no hay ubicación.", "error");
    const cambios: Cambios = { pendiente_pct: fija.pct };
    if (noAccesible.checked) { cambios.accesible_silla = "no"; cambios.motivo = "pendiente"; }
    try {
      const r = await guardar({ tipo: "tramo", tramo_id: t.properties.id, cambios });
      if (r?.tramo) Object.assign(t.properties, r.tramo);
      avisar(`${r ? "Guardado" : "En cola"}: ${resumenCambios(cambios)}`);
      dejarDeMedir();
      cerrarHoja();
    } catch (e) {
      avisar((e as Error).message, "error");
    }
  });

  if (destino) { seleccion = destino; pintarTramos(); }
  abrirHoja("pendiente", el("div", {},
    titulo(destino ? "Medir la pendiente de este tramo" : "Medir la pendiente donde estoy"),
    detalle, lectura, filaNoAccesible,
    el("div", { className: "acciones-hoja" }, cancelar, volver, guardarBtn),
  ));

  const tick = () => {
    if (!midiendo || $("hoja").dataset.modo !== "pendiente") return dejarDeMedir();
    const e = inclinometro.estado();
    if (!fija && e) {
      lectura.textContent = formatoPct(e.pct);
      if (e.estable) {
        fija = { pct: e.pct };
        const c = clasificarPendiente(e.pct);
        detalle.textContent = `Medido: ${c.texto}. Si el camino cambia de inclinación, mide en otro punto y guarda la mayor.`;
        filaNoAccesible.hidden = e.pct <= 8;
        noAccesible.checked = c.sugerirNoAccesible;
        guardarBtn.disabled = false;
        navigator.vibrate?.(80);
      } else {
        detalle.textContent = "Midiendo… deja el teléfono quieto en el suelo.";
      }
    } else if (!e) {
      detalle.textContent = "Esperando el sensor… (en algunos teléfonos hay que mover el teléfono una vez)";
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------- Reconocer con la cámara ----------
// El modelo corre en el teléfono (las imágenes no salen de él). Solo sugiere: la persona confirma.

let detector: DetectorRelevamiento | null = null;
let camaraAbierta = false;
const estabilizador = new Estabilizador();
/** Clases ya guardadas hace poco: no se vuelven a sugerir de inmediato. */
const recienGuardadas = new Map<string, number>();
const PAUSA_SUGERENCIA_MS = 20_000;

function cuadroChico(video: HTMLVideoElement): ImageData | null {
  if (!video.videoWidth) return null;
  const ancho = 320;
  const alto = Math.round((video.videoHeight * ancho) / video.videoWidth);
  const c = document.createElement("canvas");
  c.width = ancho; c.height = alto;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, ancho, alto);
  return ctx.getImageData(0, 0, ancho, alto);
}

/** Dibuja las cajas sobre el video (object-fit: contain: hay bandas a los lados o arriba). */
function dibujarCajas(video: HTMLVideoElement, lienzo: HTMLCanvasElement, dets: { clase: string; conf: number; caja: number[] }[]) {
  const w = lienzo.clientWidth, h = lienzo.clientHeight;
  lienzo.width = w; lienzo.height = h;
  const ctx = lienzo.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  if (!video.videoWidth) return;
  const k = Math.min(w / video.videoWidth, h / video.videoHeight);
  const vw = video.videoWidth * k, vh = video.videoHeight * k;
  const ox = (w - vw) / 2, oy = (h - vh) / 2;
  ctx.lineWidth = 3;
  ctx.font = "600 15px system-ui, sans-serif";
  for (const d of dets) {
    const [x1, y1, x2, y2] = d.caja;
    const x = ox + x1 * vw, y = oy + y1 * vh;
    const color = accionesDe(d.clase, d.conf).length ? "#f2c200" : "#9ca3af";
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, (x2 - x1) * vw, (y2 - y1) * vh);
    const texto = `${ETIQUETAS[d.clase] ?? d.clase} ${Math.round(d.conf * 100)} %`;
    ctx.fillStyle = color;
    ctx.fillRect(x, Math.max(0, y - 20), ctx.measureText(texto).width + 8, 20);
    ctx.fillStyle = "#111";
    ctx.fillText(texto, x + 4, Math.max(15, y - 5));
  }
}

function mostrarSugerencias(sugs: { clase: string; conf: number }[]) {
  const ahora = Date.now();
  const caja = $("sugerencias");
  const visibles = sugs.filter(s => (recienGuardadas.get(s.clase) ?? 0) < ahora - PAUSA_SUGERENCIA_MS).slice(0, 3);
  const firma = visibles.map(s => s.clase).join();
  const texto = (s: { clase: string; conf: number }) => `${ETIQUETAS[s.clase] ?? s.clase} (${Math.round(s.conf * 100)} %): guardar`;
  if (caja.dataset.firma === firma) {
    // Solo se actualiza el porcentaje: rehacer los botones bajo el dedo haría perder el toque.
    for (const s of visibles) {
      const b = caja.querySelector<HTMLButtonElement>(`[data-clase="${s.clase}"]`);
      if (b) { b.dataset.conf = String(s.conf); b.textContent = texto(s); }
    }
    return;
  }
  caja.dataset.firma = firma;
  caja.replaceChildren(...visibles.map(s => {
    const b = el("button", { type: "button", textContent: texto(s) });
    b.dataset.clase = s.clase;
    b.dataset.conf = String(s.conf);
    b.addEventListener("click", () => void aceptarSugerencia(s.clase, Number(b.dataset.conf)));
    return b;
  }));
}

async function aceptarSugerencia(clase: string, conf: number) {
  if (!yo) return avisar("Todavía no hay ubicación: no puedo ubicar la marca.", "error");
  const posicion = yo;
  const acciones = accionesDe(clase, conf);
  const tramo = tramoMasCercano(posicion.p, tramos, RADIO_CERCANO);
  const posibles = acciones.filter(a => a.tipo === "punto" || tramo);
  if (!posibles.length) return avisar(`No hay tramos a menos de ${RADIO_CERCANO} m.`, "error");
  const lista = posibles.map(a => `• ${describirAccion(a)}`).join("\n");
  if (!confirm(`${ETIQUETAS[clase]} (${Math.round(conf * 100)} %). ¿Guardar?\n${lista}`)) return;
  recienGuardadas.set(clase, Date.now());
  $("sugerencias").dataset.firma = "";
  let enCola = false;
  try {
    for (const a of posibles) {
      const op: Operacion = a.tipo === "punto"
        ? { tipo: "punto", lat: posicion.p[1], lon: posicion.p[0], punto: a.punto, nota: a.nota }
        : { tipo: "tramo", tramo_id: tramo!.properties.id, cambios: a.cambios };
      const r = await guardar(op);
      if (!r) enCola = true;
      if (r?.tramo && tramo) Object.assign(tramo.properties, r.tramo);
    }
    avisar((enCola ? `${ETIQUETAS[clase]}: en cola.` : `${ETIQUETAS[clase]} guardado.`)
      + (clase === "rampa" ? " Mide su inclinación con «Pendiente»." : ""));
    pintarTramos();
    void refrescar();
  } catch (e) {
    avisar((e as Error).message, "error");
  }
}

async function abrirCamaraRelevamiento() {
  const video = $<HTMLVideoElement>("video");
  const lienzo = $<HTMLCanvasElement>("cajas");
  const estado = $("camara-estado");
  $("camara").hidden = false;
  camaraAbierta = true;
  estabilizador.reiniciar();
  $("sugerencias").replaceChildren();
  $("sugerencias").dataset.firma = "";
  try {
    estado.textContent = "Abriendo la cámara…";
    await abrirCamara(video, () => true);
  } catch (e) {
    const nombre = (e as DOMException).name;
    estado.textContent = nombre === "NotAllowedError"
      ? "Sin permiso para la cámara: actívalo en el candado de la barra de direcciones y vuelve a abrir."
      : nombre === "NotReadableError" ? "Otra app está usando la cámara. Ciérrala y vuelve a intentar."
      : `No se pudo abrir la cámara (${nombre || (e as Error).message}).`;
    return;
  }
  if (!detector) {
    estado.textContent = "Cargando el reconocimiento (11 MB, solo la primera vez)…";
    try {
      detector = await DetectorRelevamiento.crear(import.meta.env.BASE_URL);
    } catch (e) {
      estado.textContent = `La cámara abrió, pero no cargó el reconocimiento (${(e as Error).message}). Revisa la conexión y vuelve a abrir.`;
      return;
    }
  }
  if (!camaraAbierta) return;
  estado.textContent = "Apunta a escaleras, rampas, guías podotáctiles, ascensores, bancas u obstáculos. Las imágenes no salen del teléfono.";
  while (camaraAbierta) {
    const inicio = performance.now();
    const imagen = cuadroChico(video);
    if (imagen) {
      try {
        const dets = await detector.detectar(imagen);
        if (!camaraAbierta) break;
        dibujarCajas(video, lienzo, dets);
        mostrarSugerencias(estabilizador.agregar(dets));
      } catch {
        estado.textContent = "El reconocimiento falló en este cuadro; sigo intentando.";
      }
    }
    await new Promise(r => setTimeout(r, Math.max(0, 300 - (performance.now() - inicio))));
  }
}

function cerrarCamaraRelevamiento() {
  camaraAbierta = false;
  cerrarCamara($<HTMLVideoElement>("video"));
  $("camara").hidden = true;
}

// ---------- Arranque ----------

async function mantenerPantalla() {
  try {
    await (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<unknown> } }).wakeLock?.request("screen");
  } catch { /* sin wake lock: no importa */ }
}

function iniciar() {
  $("entrada").hidden = true;
  $("app").hidden = false;
  $("equipo").textContent = `${localStorage.getItem("relevar.equipo") || "Equipo"} · ${autor}`;
  iniciarMapa();
  iniciarGps();
  $("btn-cercano").addEventListener("click", tramoCercano);
  $("btn-punto").addEventListener("click", abrirPunto);
  $("btn-camara").addEventListener("click", () => void abrirCamaraRelevamiento());
  $("btn-pendiente").addEventListener("click", () => void abrirPendiente());
  $("btn-cerrar-camara").addEventListener("click", cerrarCamaraRelevamiento);
  $("btn-camino").addEventListener("click", () => (trazo ? null : grabarCamino()));
  $("btn-ultimas").addEventListener("click", abrirUltimas);
  window.addEventListener("online", () => void vaciarCola());
  window.addEventListener("offline", mostrarEstado);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { void mantenerPantalla(); void vaciarCola(); void refrescar(); }
  });
  setInterval(() => { void vaciarCola(); void refrescar(); }, REFRESCO_MS);
  mapa.on("moveend", () => void refrescar());
  void mantenerPantalla();
  void vaciarCola();
  mostrarEstado();
}

$("form-entrada").addEventListener("submit", ev => void entrar(ev as SubmitEvent));
($("autor") as HTMLInputElement).value = autor;
if (codigo && autor) iniciar();
