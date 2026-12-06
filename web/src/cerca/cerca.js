// Cerca (de miru-crami), conectado al backend de Rovalia: lugares (capas, lugar, etiquetas, calificaciones,
// estado de Metro), trayectos (ruta, puntos_falla), pausa más cercana (safepoint_cercano) y ficha de apoyo (fichas).
// La red de voluntariado, los dispositivos y el seguimiento con tutor siguen simulados.
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import QrCreator from "qr-creator";
import "./cerca.css";
import { assistance } from "./asistencia.js";
import { drawPlacesPreview, drawRoutePreview } from "./route-preview.js";
import * as rovalia from "./backend";
import { guardarTrayecto, guardarUltimoPerfil, rutaConRecorrido, trayectoDesdeRuta } from "../trayecto/almacen";
import {
  cajaParaCapas, describirEstadoMetro, describirProtocolo, describirResumen, ErrorRovalia, mensajeDeError, textoEtiqueta
} from "./textos";

const routeColor = "#235660";
const profileStorageKey = "cerca.support-profile.v1";
const profileFields = { alias: 50, condition: 100, communication: 80, needs: 300, avoid: 200, directAlertLocation: 100, guardianName: 50 };

// Recorridos de muestra en Bellas Artes (fuera de la zona de Rovalia): los usa el seguimiento simulado con tutor.
const start = [-70.64454, -33.43675];
const crossing = [-70.64455, -33.43579];
const samplePlaces = [
  {
    name: "Parque Forestal",
    path: [start, crossing, [-70.64395, -33.43569], [-70.64355, -33.43555]],
    steps: "Sal del entorno de Metro Bellas Artes por Mosqueto hacia el norte. Sigue hacia el sector del parque."
  },
  {
    name: "Sector Museo de Bellas Artes",
    path: [start, crossing, [-70.64408, -33.43588]],
    steps: "Desde Metro Bellas Artes, avanza hacia el norte por Mosqueto hasta el entorno del museo."
  },
  {
    name: "Plaza Mulato Gil de Castro",
    path: [start, [-70.64453, -33.43705], [-70.64231, -33.43731], [-70.64171, -33.43783]],
    steps: "Desde el entorno del metro, sigue hacia el este por Merced. Continúa hacia el sector de calle Lastarria."
  }
];

// Puntos de partida conocidos (estaciones de Metro de la zona, posición de la base de Rovalia).
const presetPoints = [
  { name: "Metro Tobalaba", position: [-70.60193, -33.41812] },
  { name: "Metro Los Leones", position: [-70.60833, -33.42135] },
  { name: "Metro Pedro de Valdivia", position: [-70.61382, -33.42523] },
  { name: "Metro Manuel Montt", position: [-70.61963, -33.42865] },
  { name: "Metro Salvador", position: [-70.62594, -33.43282] },
  { name: "Metro Escuela Militar", position: [-70.58341, -33.41380] },
  { name: "Hospital del Salvador", position: [-70.62487, -33.43402] }
];
const mapCenter = [-70.609, -33.425];
const listLimit = 40;
const typeNames = {
  comercio: "Comercio", parada: "Parada", banca: "Banca", parque: "Parque o plaza", templo: "Templo", bano: "Baño público",
  ascensor: "Ascensor de Metro", biblioteca: "Biblioteca", municipal: "Oficina municipal", safepoint: "Lugar de pausa"
};
const unrated = new Set(["ascensor", "parada", "banca"]);

const volunteers = [
  { name: "Daniela", area: "Bellas Artes", position: [-70.64528, -33.43624], support: "Puede comunicarse por texto y acompañarte a un lugar de pausa." },
  { name: "Simón", area: "Lastarria", position: [-70.64106, -33.43853], support: "Puede ayudarte a ubicar una salida o un punto de encuentro." },
  { name: "Camila", area: "Parque Forestal", position: [-70.64098, -33.43520], support: "Puede ofrecer acompañamiento y comunicarse en lengua de señas chilena." }
];

const byId = id => document.getElementById(id);
const screens = [...document.querySelectorAll(".sidebar > section")];
const tabButtons = [...document.querySelectorAll("[data-view]")];
let sampleSelected = 0;
let filter = "all";
let map;
let mapReady = false;
let mapBaseFailed = false;
let currentView;
let guardianJourney;
const guardianNotices = [];
let selectedVolunteer = 0;
let routeVisible = false;
let backendRoute;
let backendRequest;
let registered = false;
let profileCompleted = false;
let profile = {};
let hasSavedProfile = false;
let mapInitialized = false;
let pendingAlert;
let currentAlert = {
  alias: "Alex",
  location: "Metro Bellas Artes · junto al acceso",
  needs: "Dame espacio y dime por escrito dónde puedo sentarme.",
  communication: "Por texto",
  device: "Reloj inteligente simulado"
};
let volunteered = false;
let ownRequest = false;
let requestClosed = false;
let communicationMessage = "write";
// Lugares del backend.
let placesInView = [];
let listedPlaces = [];
let selectedPlace;
let placeRequest;
let layersRequest;
let barriersRequest;
let mapPoint;
let mapPointMarker;
const volunteerMarkers = [];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const normalize = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const meters = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
const errorText = error => error instanceof ErrorRovalia ? error.message : mensajeDeError("otro");

function showView(view, focus = true) {
  if (!registered || (!profileCompleted && view !== "perfil")) return;
  const changedMapMode = ["red", "tutores"].includes(currentView) || ["red", "tutores"].includes(view);
  currentView = view;
  assistance.showView(view);
  for (const screen of screens) screen.hidden = screen.id !== view;
  for (const button of tabButtons) {
    button.setAttribute("aria-pressed", button.dataset.view === view);
  }
  const showMap = ["mapa", "rutas", "pausas", "lugar", "red"].includes(view)
    || (view === "tutores" && profile.guardianConsent);
  byId("map-area").hidden = !showMap;
  byId("workspace").classList.toggle("full-width", !showMap);
  byId("status").textContent = "";
  if (view === "lugar") showPlaceDetail();
  if (view === "rutas") updateRouteOptions();
  if (view === "comunicar") updateCommunicationCard();
  if (view === "carnet") updateSupportCard();
  if (view === "red") {
    updateVolunteerSelection();
    if (ownRequest && !requestClosed) byId("volunteer-request").open = true;
  }
  if (view === "tutores") updateGuardianView();
  if (showMap) updateMapMode();
  if (showMap && !mapInitialized) {
    mapInitialized = true;
    initMap();
  } else if (map && showMap) {
    requestAnimationFrame(() => {
      map.resize();
      if (changedMapMode && currentView === view && mapReady) focusMapMode();
      if (view === "rutas" && currentView === view && mapReady && backendRoute) focusBackendRoute();
    });
  }
  if (focus) {
    const heading = byId(view).querySelector("h2");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

function bindRegistration() {
  byId("registration-form").addEventListener("submit", event => {
    event.preventDefault();
    if (registered) return;
    const registration = normalizeProfile(Object.fromEntries(new FormData(event.currentTarget)));
    const { alias, guardianConsent, guardianName } = registration;
    if (!alias) {
      byId("registration-status").textContent = "Escribe un nombre o alias para continuar.";
      return;
    }
    if (guardianConsent && !guardianName) {
      byId("registration-status").textContent = "Indica el nombre o alias de la persona a quien das permiso.";
      return;
    }
    registered = true;
    byId("profile-alias").value = alias;
    byId("profile-start-orientation").checked = registration.startWithOrientation;
    byId("profile-guardian-consent").checked = guardianConsent;
    byId("profile-guardian-name").value = guardianName;
    updateGuardianFields("profile");
    byId("registro").hidden = true;
    byId("vista").hidden = false;
    showView("perfil");
    byId("perfil").scrollIntoView({ block: "start" });
  });
}

function unlockApp(destination = profile.startWithOrientation ? "orientacion" : "mapa") {
  profileCompleted = true;
  byId("vista").hidden = false;
  byId("returning").hidden = true;
  byId("portada").hidden = false;
  byId("app-navigation").hidden = false;
  byId("help-trigger").hidden = false;
  byId("profile-step").hidden = true;
  byId("profile-gate").hidden = true;
  byId("open-card").hidden = false;
  byId("save-profile").textContent = "Guardar cambios";
  updateOrientationShortcut();
  showView(destination);
  byId(destination).scrollIntoView({ block: "start" });
}

function normalizeProfile(data) {
  const fields = Object.fromEntries(Object.entries(profileFields).map(([field, limit]) => [
    field,
    typeof data?.[field] === "string" ? data[field].trim().slice(0, limit) : ""
  ]));
  const guardianConsent = data?.guardianConsent === true || data?.guardianConsent === "on";
  if (!guardianConsent) fields.guardianName = "";
  return {
    ...fields,
    guardianConsent,
    directAlert: data?.directAlert === true || data?.directAlert === "on",
    startWithOrientation: data?.startWithOrientation === true || data?.startWithOrientation === "on"
  };
}

// La ficha se guarda en línea (tabla fichas, solo la dueña la lee). Si no se puede, queda en este navegador.
function readLocalProfile() {
  try {
    const saved = normalizeProfile(JSON.parse(window.localStorage.getItem(profileStorageKey)));
    if (!saved.guardianName) saved.guardianConsent = false;
    return saved.alias && saved.needs ? saved : null;
  } catch {
    return null;
  }
}

function writeLocalProfile(nextProfile) {
  try {
    if (nextProfile) window.localStorage.setItem(profileStorageKey, JSON.stringify(nextProfile));
    else window.localStorage.removeItem(profileStorageKey);
    return true;
  } catch {
    return false;
  }
}

async function readSavedProfile() {
  try {
    const online = await rovalia.leerFicha();
    if (online) return normalizeProfile(online);
  } catch {
    // Sin conexión: se usa la copia del navegador, si la hay.
  }
  return readLocalProfile();
}

/** Guarda (o borra, con null) la copia de la ficha. Devuelve "online", "local" o false. */
async function writeSavedProfile(nextProfile) {
  if (!nextProfile) {
    let deleted = writeLocalProfile(null);
    try {
      await rovalia.borrarFicha();
    } catch {
      deleted = false;
    }
    hasSavedProfile = !deleted;
    return deleted ? "online" : false;
  }
  try {
    await rovalia.guardarFicha(nextProfile);
    writeLocalProfile(null);
    hasSavedProfile = true;
    return "online";
  } catch {
    const local = writeLocalProfile(nextProfile);
    if (local) hasSavedProfile = true;
    return local ? "local" : false;
  }
}

function updateStorageControls() {
  byId("remember-profile").checked = hasSavedProfile;
  byId("delete-profile-panel").hidden = !hasSavedProfile;
  byId("profile-storage-state").textContent = hasSavedProfile
    ? "Tu ficha está guardada en Cerca."
    : "La ficha se conserva solo mientras esta página esté abierta.";
}

async function bindSavedProfile() {
  let savedProfile = await readSavedProfile();
  hasSavedProfile = Boolean(savedProfile);
  byId("registro").hidden = hasSavedProfile;
  byId("returning").hidden = !hasSavedProfile;
  updateStorageControls();

  function resumeProfile(destination) {
    if (!savedProfile) return;
    registered = true;
    profile = savedProfile;
    const form = byId("profile");
    for (const [field, value] of Object.entries(profile)) {
      const input = form.elements.namedItem(field);
      if (!input) continue;
      if (input.type === "checkbox") input.checked = value;
      else input.value = value;
    }
    updateDirectAlertFields();
    updateGuardianFields("profile");
    updateHelpTrigger();
    savedProfile = null;
    unlockApp(destination);
  }

  const returnDestinations = { "return-card": "carnet", "return-profile": "perfil", "return-map": "mapa" };
  for (const [button, destination] of Object.entries(returnDestinations)) {
    byId(button).addEventListener("click", () => resumeProfile(destination));
  }
  if (savedProfile?.startWithOrientation) resumeProfile("orientacion");

  byId("delete-returning-profile").addEventListener("click", async () => {
    byId("returning-status").textContent = "Borrando la ficha guardada.";
    if (!(await writeSavedProfile(null))) {
      byId("returning-status").textContent = "No se pudo borrar la ficha guardada. Comprueba la conexión.";
      return;
    }
    savedProfile = null;
    updateStorageControls();
    byId("returning").hidden = true;
    byId("registro").hidden = false;
    byId("registration-status").textContent = "Ficha guardada borrada.";
    byId("registration-form").elements.namedItem("alias").focus();
  });

  byId("delete-profile").addEventListener("click", async () => {
    if (!(await writeSavedProfile(null))) {
      byId("status").textContent = "No se pudo borrar la ficha guardada. Comprueba la conexión.";
      return;
    }
    byId("delete-profile-panel").open = false;
    updateStorageControls();
    byId("remember-profile").focus();
    byId("status").textContent = "Copia borrada. Tu ficha sigue disponible durante esta sesión.";
  });
}

function updateCommunicationCard() {
  const messages = {
    write: "Por favor, comunícate conmigo por escrito.",
    quiet: "Necesito una pausa. ¿Puedes indicarme por escrito dónde puedo sentarme?",
    profile: [profile.needs?.trim(), profile.communication?.trim(), profile.avoid?.trim()].filter(Boolean).join("\n")
  };
  byId("communication-card").textContent = messages[communicationMessage] || "Agrega tus preferencias en Mi ficha para mostrarlas aquí.";
  for (const button of document.querySelectorAll("[data-message]")) {
    button.setAttribute("aria-pressed", button.dataset.message === communicationMessage);
  }
}

function updateSupportCard() {
  const hasCondition = Boolean(profile.condition?.trim());
  const includeCondition = byId("card-share-condition");
  byId("card-condition-option").hidden = !hasCondition;
  const fields = [
    ["Nombre", byId("card-share-alias").checked ? profile.alias : ""],
    ["Necesito", profile.needs],
    ["Cómo comunicarte conmigo", profile.communication],
    ["Por favor evita", profile.avoid],
    ["Condición", hasCondition && includeCondition.checked ? profile.condition : ""]
  ];
  const text = fields
    .filter(([, value]) => value?.trim())
    .map(([label, value]) => label + ": " + value.trim())
    .join("\n");

  byId("support-card-text").textContent = text;
  byId("card-qr-panel").hidden = true;
  byId("download-card").disabled = true;
  byId("card-qr-status").textContent = "";

  try {
    QrCreator.render({
      text: "Cerca · Carnet de apoyo\n" + text,
      radius: 0,
      ecLevel: "M",
      fill: "#000000",
      background: "#ffffff",
      size: 384
    }, byId("card-qr"));
    byId("card-qr-panel").hidden = false;
    byId("download-card").disabled = false;
  } catch {
    byId("card-qr-status").textContent = "No se pudo generar el código QR. Puedes mostrar el texto del carnet en pantalla.";
  }
}

function wrapCardText(context, text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const nextLine = line ? line + " " + word : word;
      if (context.measureText(nextLine).width <= maxWidth) {
        line = nextLine;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const character of word) {
        if (context.measureText(line + character).width > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function downloadSupportCard() {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  const context = canvas.getContext("2d");
  const margin = 44;
  const lineHeight = 42;
  const textFont = "28px system-ui, sans-serif";
  context.font = textFont;
  const lines = wrapCardText(context, byId("support-card-text").textContent, canvas.width - 2 * margin);
  const qrTop = 145 + lines.length * lineHeight;
  canvas.height = qrTop + 494;

  context.fillStyle = "#f8f2e2";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#235660";
  context.fillRect(0, 0, canvas.width, 104);
  context.fillStyle = "#fffdf4";
  context.font = "bold 38px Georgia, serif";
  context.fillText("Cerca · Carnet de apoyo", margin, 66);

  context.font = textFont;
  context.fillStyle = "#222d28";
  lines.forEach((line, index) => context.fillText(line, margin, 149 + index * lineHeight));

  const qr = byId("card-qr");
  const qrLeft = (canvas.width - qr.width) / 2;
  context.fillStyle = "#ffffff";
  context.fillRect(qrLeft - 32, qrTop, qr.width + 64, qr.height + 64);
  context.drawImage(qr, qrLeft, qrTop + 32);
  context.fillStyle = "#235660";
  context.textAlign = "center";
  context.font = "24px system-ui, sans-serif";
  context.fillText("Escanea para leer mi ficha", canvas.width / 2, canvas.height - 16);

  const link = document.createElement("a");
  link.download = "cerca-carnet-de-apoyo.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

// ---------- Lugares (capas) ----------

const placePosition = feature => feature.geometry.coordinates;
const placeName = props => props.nombre || typeNames[props.tipo] || "Lugar sin nombre";
const isAccess = props => Boolean(props.estado) || props.wheelchair === "yes" || props.toilets_wheelchair === "yes"
  || props.wheelchair_boarding === "accessible";
const isListed = props => !(props.tipo === "banca" || (props.tipo === "parada" && !props.clave.startsWith("metro:")));

function placeLabel(props) {
  const parts = [typeNames[props.tipo] || props.tipo];
  if (props.es_safepoint) parts.push("posible pausa");
  if (props.estado) parts.push("información municipal o pública");
  else if (props.wheelchair === "yes" || props.wheelchair_boarding === "accessible") parts.push("acceso en silla informado");
  return parts.join(" · ");
}

function currentCenter() {
  if (mapReady) {
    const { lng, lat } = map.getCenter();
    return [lng, lat];
  }
  return mapCenter;
}

function distance2(a, b) {
  const dx = (a[0] - b[0]) * Math.cos(b[1] * Math.PI / 180);
  return dx * dx + (a[1] - b[1]) ** 2;
}

function currentBox() {
  if (!mapReady) return cajaParaCapas({ oeste: mapCenter[0] - .02, sur: mapCenter[1] - .02, este: mapCenter[0] + .02, norte: mapCenter[1] + .02 });
  const b = map.getBounds();
  return cajaParaCapas({ oeste: b.getWest(), sur: b.getSouth(), este: b.getEast(), norte: b.getNorth() });
}

async function loadPlaces() {
  layersRequest?.abort();
  const request = new AbortController();
  layersRequest = request;
  const box = currentBox();
  byId("place-status").textContent = "Buscando lugares en esta zona.";
  try {
    const result = await rovalia.capas(box, request.signal);
    if (layersRequest !== request) return;
    placesInView = result.features;
    byId("place-status").textContent = box.recortada ? "Se muestran los lugares del centro del mapa. Acerca el mapa para ver otra zona." : "";
    if (mapReady) map.getSource("places").setData(result);
    updatePlaces();
    updateQuietList();
  } catch (error) {
    if (layersRequest !== request) return;
    byId("place-status").textContent = errorText(error);
  }
}

async function loadBarriers() {
  barriersRequest?.abort();
  if (!mapReady) return;
  if (!byId("show-barriers").checked) {
    map.getSource("barriers").setData({ type: "FeatureCollection", features: [] });
    return;
  }
  const request = new AbortController();
  barriersRequest = request;
  try {
    const result = await rovalia.puntosFalla(currentBox(), request.signal);
    if (barriersRequest === request) map.getSource("barriers").setData(result);
  } catch (error) {
    if (barriersRequest === request) byId("place-status").textContent = errorText(error);
  }
}

function matchesPlace(props, query) {
  if (!isListed(props)) return false;
  if (filter === "quiet" && !props.es_safepoint) return false;
  if (filter === "access" && !isAccess(props)) return false;
  return !query || normalize([props.nombre, typeNames[props.tipo], props.categoria].filter(Boolean).join(" ")).includes(query);
}

function updatePlaces() {
  const query = normalize(byId("search").value);
  const center = currentCenter();
  listedPlaces = placesInView
    .filter(feature => matchesPlace(feature.properties, query))
    .sort((a, b) => distance2(placePosition(a), center) - distance2(placePosition(b), center))
    .slice(0, listLimit);
  byId("places").replaceChildren();
  listedPlaces.forEach((feature, index) => {
    const props = feature.properties;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "place";
    button.dataset.place = props.clave;
    button.innerHTML = '<span class="place-icon" aria-hidden="true"></span><strong></strong><small></small>';
    button.children[0].textContent = String(index + 1);
    button.children[1].textContent = placeName(props);
    button.children[2].textContent = placeLabel(props);
    button.addEventListener("click", () => choosePlace(feature, "lugar"));
    byId("places").append(button);
  });
  if (!listedPlaces.length && placesInView.length) {
    byId("place-status").textContent = "No hay lugares para esta búsqueda en esta zona. Prueba otro filtro, otro nombre o mueve el mapa.";
  }
  if (mapReady) {
    const visible = new Set(listedPlaces.map(feature => feature.properties.clave));
    map.setFilter("places-dots", query || filter !== "all"
      ? ["in", ["get", "clave"], ["literal", [...visible]]]
      : null);
  }
  updatePlaceButtons();
  updateRoutePreview();
}

function updatePlaceButtons() {
  document.querySelectorAll("[data-place]").forEach(button => {
    button.setAttribute("aria-pressed", button.dataset.place === selectedPlace?.properties.clave);
  });
  if (mapReady) {
    map.getSource("selected-place").setData({ type: "FeatureCollection", features: selectedPlace ? [selectedPlace] : [] });
  }
}

function choosePlace(feature, view) {
  selectedPlace = feature;
  updatePlaceButtons();
  if (view) showView(view);
  if (mapReady) map.easeTo({ center: placePosition(feature), zoom: Math.max(map.getZoom(), 15.2), duration: reducedMotion.matches ? 0 : 350 });
}

function updateQuietList() {
  const center = currentCenter();
  const quiet = placesInView
    .filter(feature => feature.properties.es_safepoint)
    .sort((a, b) => distance2(placePosition(a), center) - distance2(placePosition(b), center))
    .slice(0, 20);
  byId("quiet-list").replaceChildren();
  for (const feature of quiet) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-place";
    const title = document.createElement("strong");
    title.textContent = placeName(feature.properties);
    const detail = document.createElement("small");
    detail.textContent = placeLabel(feature.properties);
    button.append(title, detail);
    button.addEventListener("click", () => choosePlace(feature, "lugar"));
    byId("quiet-list").append(button);
  }
  byId("quiet-status").textContent = quiet.length ? "" : "No hay lugares de pausa en esta zona del mapa.";
}

// ---------- Ficha del lugar (lugar, etiquetas, calificaciones, estado de Metro) ----------

function listItems(list, texts) {
  list.replaceChildren(...texts.map(text => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
  list.hidden = !texts.length;
}

function setLink(id, href) {
  byId(id).hidden = !href;
  if (href) byId(id).href = href;
}

function osmLink(place) {
  const match = /^osm:(node|way|relation)\/(\d+)$/.exec(place.clave);
  return match
    ? "https://www.openstreetmap.org/" + match[1] + "/" + match[2]
    : "https://www.openstreetmap.org/?mlat=" + place.lat + "&mlon=" + place.lon + "#map=18/" + place.lat + "/" + place.lon;
}

function placeData(place) {
  const data = [];
  if (place.accesibilidad?.detalle) data.push(place.accesibilidad.detalle);
  const osm = { yes: "sí", limited: "con limitaciones", no: "no" };
  if (osm[place.wheelchair]) data.push("Entrada en silla de ruedas (OpenStreetMap): " + osm[place.wheelchair] + ".");
  if (osm[place.toilets_wheelchair]) data.push("Baño accesible (OpenStreetMap): " + osm[place.toilets_wheelchair] + ".");
  if (place.wheelchair_boarding === "accessible") data.push("Estación accesible en silla de ruedas, según la red de transporte.");
  if (place.lineas?.length) data.push("Líneas: " + place.lineas.join(", ") + ".");
  for (const text of describirProtocolo(place.protocolo)) data.push(text + ".");
  if (place.pendiente) data.push("Por confirmar: " + place.pendiente);
  if (place.fuente_url) {
    data.push(place.estado === "verificado"
      ? "Verificado por el equipo de Rovalia el " + place.verificado_en + "."
      : "Dato de una fuente pública, sin verificar en terreno.");
  }
  return data;
}

function renderComments(comments) {
  const list = byId("place-comments");
  list.replaceChildren();
  for (const comment of comments) {
    const item = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = "«" + comment.texto + "» ";
    const report = document.createElement("button");
    report.type = "button";
    report.className = "link-button";
    report.textContent = "Reportar";
    report.setAttribute("aria-label", "Reportar el comentario «" + comment.texto + "»");
    report.addEventListener("click", async () => {
      report.disabled = true;
      try {
        await rovalia.reportar(comment.id);
        report.textContent = "Reportado";
        byId("place-detail-status").textContent = "Gracias. Con varios reportes, el comentario se oculta.";
      } catch (error) {
        report.disabled = false;
        byId("place-detail-status").textContent = errorText(error);
      }
    });
    item.append(text, report);
    list.append(item);
  }
  byId("place-comments-title").hidden = !comments.length;
}

async function showPlaceDetail() {
  placeRequest?.abort();
  const feature = selectedPlace;
  byId("place-content").hidden = !feature;
  byId("place-empty").hidden = Boolean(feature);
  if (!feature) {
    byId("place-title").textContent = "Elige un lugar";
    return;
  }
  const props = feature.properties;
  const request = new AbortController();
  placeRequest = request;
  byId("place-title").textContent = placeName(props);
  byId("place-description").textContent = placeLabel(props);
  byId("place-address").textContent = "";
  listItems(byId("place-data"), []);
  listItems(byId("place-ratings"), []);
  listItems(byId("place-tags"), []);
  renderComments([]);
  byId("place-metro").hidden = true;
  byId("place-tags-panel").hidden = true;
  byId("rate-panel").hidden = unrated.has(props.tipo);
  byId("rate-panel").open = false;
  byId("place-detail-status").textContent = "Cargando la información del lugar.";

  const [place, summary, tags] = await Promise.allSettled([
    rovalia.lugar(props.clave, request.signal),
    rovalia.resumen(props.clave, request.signal),
    rovalia.etiquetas(props.clave, request.signal)
  ]);
  if (placeRequest !== request) return;
  byId("place-detail-status").textContent = place.status === "rejected" ? errorText(place.reason) : "";

  if (place.status === "fulfilled") {
    const p = place.value;
    byId("place-address").textContent = p.contacto?.direccion || "";
    listItems(byId("place-data"), placeData(p));
    if (!byId("place-data").children.length) listItems(byId("place-data"), ["Sin datos de accesibilidad todavía."]);
    setLink("place-source", p.fuente_url);
    setLink("place-location", osmLink(p));
    setLink("place-google", p.google_place_id
      ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(p.nombre || "lugar") + "&query_place_id=" + p.google_place_id
      : null);
    setLink("place-phone", p.contacto?.telefono ? "tel:" + p.contacto.telefono.replace(/\s/g, "") : null);
    if (p.estacion && (p.tipo === "ascensor" || p.clave.startsWith("metro:"))) {
      byId("place-metro").hidden = false;
      byId("place-metro").textContent = "Consultando el estado de la estación.";
      rovalia.estadoMetro(p.estacion, request.signal)
        .then(state => { if (placeRequest === request) byId("place-metro").textContent = "Metro · " + describirEstadoMetro(state); })
        .catch(() => { if (placeRequest === request) byId("place-metro").textContent = "Metro · Sin dato del estado de la estación."; });
    }
  }
  if (summary.status === "fulfilled") {
    listItems(byId("place-ratings"), describirResumen(summary.value));
    renderComments(summary.value.comentarios);
  } else if (!unrated.has(props.tipo)) {
    listItems(byId("place-ratings"), ["No se pudieron cargar las calificaciones."]);
  }
  if (tags.status === "fulfilled" && tags.value.length) {
    byId("place-tags-panel").hidden = false;
    listItems(byId("place-tags"), tags.value.map(textoEtiqueta));
  }
}

function bindRating() {
  byId("rate").addEventListener("submit", async event => {
    event.preventDefault();
    if (!selectedPlace) return;
    const form = new FormData(event.currentTarget);
    const answer = name => form.get(name) || null;
    const noise = Number(form.get("ruido"));
    const rating = {
      entrada_silla: answer("entrada_silla"),
      bano_accesible: answer("bano_accesible"),
      protocolo_crisis: answer("protocolo_crisis"),
      ruido: noise >= 1 && noise <= 3 ? noise : null,
      comentario: form.get("comentario").trim() || null
    };
    if (Object.values(rating).every(value => value === null)) {
      byId("rate-status").textContent = "Responde al menos una pregunta o escribe un comentario.";
      return;
    }
    byId("rate-submit").disabled = true;
    byId("rate-status").textContent = "Guardando tu calificación.";
    try {
      await rovalia.calificar(selectedPlace.properties.clave, rating);
      event.currentTarget.reset();
      byId("rate-panel").open = false;
      byId("rate-status").textContent = "";
      await showPlaceDetail();
      byId("place-detail-status").textContent = "Gracias. Tu calificación quedó guardada; si vuelves a calificar, reemplaza a la anterior.";
    } catch (error) {
      byId("rate-status").textContent = errorText(error);
    } finally {
      byId("rate-submit").disabled = false;
    }
  });
}

// ---------- Trayectos (ruta) y pausa más cercana (safepoint_cercano) ----------

function geolocate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este navegador no comparte la ubicación. Elige un punto de la lista o del mapa."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve([position.coords.longitude, position.coords.latitude]),
      () => reject(new Error("No se pudo obtener tu ubicación. Elige un punto de la lista o del mapa.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

function updateRouteOptions() {
  for (const id of ["backend-origin", "backend-destination"]) {
    const select = byId(id);
    const previous = select.value;
    const options = [
      ["ubicacion", "Mi ubicación"],
      ...(selectedPlace ? [["lugar", "Lugar elegido · " + placeName(selectedPlace.properties)]] : []),
      ...(mapPoint ? [["mapa", "Punto marcado en el mapa"]] : []),
      ...presetPoints.map((point, index) => ["p" + index, point.name])
    ];
    select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
    const fallback = id === "backend-origin" ? "p0" : selectedPlace ? "lugar" : "p6";
    select.value = options.some(([value]) => value === previous) ? previous : fallback;
  }
}

async function resolvePoint(value) {
  if (value === "ubicacion") return { name: "Mi ubicación", position: await geolocate() };
  if (value === "lugar" && selectedPlace) return { name: placeName(selectedPlace.properties), position: placePosition(selectedPlace) };
  if (value === "mapa" && mapPoint) return { name: "Punto marcado en el mapa", position: mapPoint };
  return presetPoints[Number(value.slice(1))] || presetPoints[0];
}

function focusBackendRoute() {
  const bounds = new maplibregl.LngLatBounds();
  for (const feature of backendRoute.geojson.features) {
    for (const coordinate of feature.geometry.coordinates) bounds.extend(coordinate);
  }
  bounds.extend(backendRoute.origin);
  bounds.extend(backendRoute.destination);
  map.fitBounds(bounds, { padding: 60, maxZoom: 17, duration: reducedMotion.matches ? 0 : 450 });
}

function renderSafepoints(list, safepoints) {
  list.replaceChildren();
  for (const place of safepoints) {
    const item = document.createElement("li");
    item.append(place.nombre ? place.nombre + " · " + (typeNames[place.tipo] || place.tipo) : typeNames[place.tipo] || "Lugar de pausa");
    const protocol = describirProtocolo(place.protocolo);
    if (protocol.length) item.append(" · " + protocol.join(" · "));
    if (place.fuente_url) {
      const source = document.createElement("a");
      source.href = place.fuente_url;
      source.target = "_blank";
      source.rel = "noopener";
      source.textContent = "fuente";
      item.append(" (", source, ")");
    }
    list.append(item);
  }
  if (!safepoints.length) {
    const item = document.createElement("li");
    item.textContent = "Rovalia no encontró lugares de pausa junto a este trayecto.";
    list.append(item);
  }
}

function renderBackendRoute(result) {
  const profileName = rovalia.PERFILES[result.perfil] || result.perfil;
  byId("backend-route-summary").textContent = result.originName + " → " + result.destinationName
    + " · " + meters.format(result.largo_m) + " m · " + profileName + ".";
  const notes = [];
  if (result.reference && result.perfil !== "normal") {
    const extra = result.largo_m - result.reference.largo_m;
    notes.push(extra > 20
      ? "Es " + meters.format(extra) + " m más largo que el camino directo (línea gris), para evitar tramos difíciles con este perfil."
      : "Coincide casi con el camino directo.");
  }
  if (result.tramos_desconocidos) notes.push(result.tramos_desconocidos + " tramos sin datos de accesibilidad: confírmalos en terreno.");
  if (result.ruido_medio != null) {
    notes.push("Ruido estimado del trayecto: " + (result.ruido_medio < .35 ? "bajo" : result.ruido_medio < .6 ? "medio" : "alto") + ".");
  }
  notes.push("Ruido y aglomeración son estimaciones, no mediciones en vivo.");
  byId("backend-route-coverage").textContent = notes.join(" ");
  renderSafepoints(byId("backend-safepoints"), result.safepoints);
  // Sin tramos (origen y destino en el mismo punto de la red) no hay recorrido que guiar.
  byId("guide-route").hidden = !rutaConRecorrido(result);
  byId("backend-route-result").hidden = false;
}

function clearBackendRoute() {
  backendRequest?.abort();
  backendRequest = undefined;
  backendRoute = undefined;
  byId("backend-submit").disabled = false;
  byId("nearest-pause").disabled = false;
  byId("backend-route-result").hidden = true;
  byId("backend-route-status").textContent = "";
  updateMapMode();
}

/** Corre una consulta de trayecto con tiempo máximo y muestra el resultado en Trayectos. */
async function runRouteRequest(statusId, query) {
  routeVisible = false;
  clearBackendRoute();
  const request = new AbortController();
  backendRequest = request;
  byId("backend-submit").disabled = true;
  byId("nearest-pause").disabled = true;
  byId(statusId).textContent = "Consultando a Rovalia.";
  const timeout = setTimeout(() => request.abort(), 20000);
  try {
    const result = await query(request.signal);
    if (backendRequest !== request) return;
    backendRoute = result;
    if (currentView !== "rutas") showView("rutas");
    renderBackendRoute(result);
    byId("backend-route-status").textContent = rutaConRecorrido(result)
      ? "Trayecto calculado por Rovalia."
      : "El origen y el destino quedan en el mismo punto: no hay trayecto que guiar.";
    if (statusId !== "backend-route-status") byId(statusId).textContent = "";
    updateMapMode();
    if (mapReady) focusBackendRoute();
  } catch (error) {
    if (backendRequest !== request) return;
    byId(statusId).textContent = error instanceof ErrorRovalia ? error.message : error.message || mensajeDeError("otro");
  } finally {
    clearTimeout(timeout);
    if (backendRequest === request) {
      backendRequest = undefined;
      byId("backend-submit").disabled = false;
      byId("nearest-pause").disabled = false;
    }
  }
}

function bindBackendRoutes() {
  const profileSelect = byId("backend-profile");
  profileSelect.replaceChildren(...Object.entries(rovalia.PERFILES).map(([value, text]) => new Option(text, value)));
  profileSelect.value = "silla";
  updateRouteOptions();
  for (const id of ["backend-origin", "backend-destination", "backend-profile"]) {
    byId(id).addEventListener("change", clearBackendRoute);
  }
  byId("place-backend-route").addEventListener("click", () => {
    routeVisible = false;
    clearBackendRoute();
    showView("rutas");
    byId("backend-destination").value = "lugar";
    byId("rutas").scrollIntoView({ block: "start" });
  });
  byId("backend-route-form").addEventListener("submit", event => {
    event.preventDefault();
    const profileValue = profileSelect.value;
    runRouteRequest("backend-route-status", async signal => {
      const [origin, destination] = await Promise.all([
        resolvePoint(byId("backend-origin").value),
        resolvePoint(byId("backend-destination").value)
      ]);
      if (origin.position.join() === destination.position.join()) throw new Error("Elige un origen y un destino distintos.");
      const [result, reference] = await Promise.all([
        rovalia.ruta(origin.position, destination.position, profileValue, signal),
        profileValue === "normal" ? null : rovalia.ruta(origin.position, destination.position, "normal", signal).catch(() => null)
      ]);
      return {
        ...result, reference, origin: origin.position, destination: destination.position,
        originName: origin.name, destinationName: destination.name
      };
    });
  });
  byId("nearest-pause").addEventListener("click", () => {
    runRouteRequest("nearest-pause-status", async signal => {
      let origin;
      try {
        origin = { name: "Mi ubicación", position: await geolocate() };
      } catch {
        origin = mapPoint
          ? { name: "Punto marcado en el mapa", position: mapPoint }
          : { name: "Centro del mapa", position: currentCenter() };
      }
      const { safepoint, ruta } = await rovalia.safepointCercano(origin.position, signal);
      return {
        ...ruta, safepoints: [safepoint, ...ruta.safepoints.filter(place => place.id !== safepoint.id)],
        origin: origin.position, destination: [safepoint.lon, safepoint.lat],
        originName: origin.name, destinationName: safepoint.nombre || typeNames[safepoint.tipo] || "Lugar de pausa"
      };
    });
  });
  // Guiarme: el trayecto queda guardado en el celular y la guía lo sigue por GPS, aunque se corte la red.
  byId("guide-route").addEventListener("click", async () => {
    if (!backendRoute || !rutaConRecorrido(backendRoute)) return;
    try {
      const trayecto = trayectoDesdeRuta(backendRoute, {
        origen: backendRoute.origin, origenNombre: backendRoute.originName,
        destino: backendRoute.destination, destinoNombre: backendRoute.destinationName
      });
      guardarUltimoPerfil(profileSelect.value); // el que eligió la persona: la ruta a un lugar de pausa es siempre neuro
      await guardarTrayecto(trayecto);
      location.href = "guia.html?trayecto=" + encodeURIComponent(trayecto.id);
    } catch {
      byId("backend-route-status").textContent = "No pude guardar el trayecto en este celular.";
    }
  });
}

function setMapPoint(position) {
  mapPoint = position;
  if (!mapPointMarker) {
    const element = document.createElement("div");
    element.className = "map-point";
    element.setAttribute("aria-hidden", "true");
    mapPointMarker = new maplibregl.Marker({ element });
  }
  mapPointMarker.setLngLat(position).addTo(map);
  updateRouteOptions();
  byId("backend-route-status").textContent = "Punto marcado. Elígelo como origen o destino.";
}

// ---------- Mapa ----------

function updateRoute() {
  const place = samplePlaces[sampleSelected];

  byId("route").textContent = "Metro Bellas Artes → " + place.name + ".";
  byId("route-steps").textContent = place.steps;
  byId("draw").setAttribute("aria-pressed", routeVisible);
  byId("draw").textContent = routeVisible ? "Ocultar recorrido" : "Trazar recorrido";
  if (!mapReady) return;
  const sharedPath = guardianJourney && samplePlaces[guardianJourney.place].path;
  const path = currentView === "tutores" ? sharedPath : routeVisible && currentView !== "red" ? place.path : null;
  const features = path ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } }] : [];
  if (currentView === "tutores" && sharedPath) {
    features.push({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: sharedPath[guardianJourney.step] }
    });
  }
  map.getSource("route").setData({ type: "FeatureCollection", features });
}

function updateMapMode() {
  const network = currentView === "red";
  const tracking = currentView === "tutores";
  const liveRoute = currentView === "rutas" && backendRoute;
  byId("map-note").textContent = liveRoute
    ? "Trayecto de Rovalia · verde: lugares de pausa · gris: camino directo"
    : tracking ? "Seguimiento simulado · sin ubicación en vivo"
    : network ? "Sectores de voluntariado · demostración"
    : currentView === "rutas" ? "Toca el mapa para marcar un punto de origen o destino"
    : "Providencia y Las Condes · verde: posibles pausas · granate: acceso informado";
  byId("map").setAttribute("aria-label", tracking ? "Mapa del trayecto compartido de prueba" : network ? "Mapa de voluntariado de ejemplo" : "Mapa de Santiago");
  updateRoutePreview();
  if (!mapReady) return;
  volunteerMarkers.forEach(marker => { marker.getElement().hidden = !network; });
  const showPlaces = !network && !tracking ? "visible" : "none";
  for (const layer of ["places-dots", "selected-place"]) map.setLayoutProperty(layer, "visibility", showPlaces);
  if (mapPointMarker) mapPointMarker.getElement().hidden = currentView !== "rutas";
  updateRoute();
  const features = liveRoute ? [
    ...(backendRoute.reference?.geojson.features || []).map(feature => ({ ...feature, properties: { reference: true } })),
    ...backendRoute.geojson.features.map(feature => ({ ...feature, properties: { reference: false } })),
    ...backendRoute.safepoints.map(place => ({ type: "Feature", properties: { kind: "pause" }, geometry: { type: "Point", coordinates: [place.lon, place.lat] } })),
    { type: "Feature", properties: { kind: "end", label: "A" }, geometry: { type: "Point", coordinates: backendRoute.origin } },
    { type: "Feature", properties: { kind: "end", label: "B" }, geometry: { type: "Point", coordinates: backendRoute.destination } }
  ] : [];
  map.getSource("backend-route").setData({ type: "FeatureCollection", features });
}

function updateRoutePreview() {
  const unavailable = !mapReady || mapBaseFailed;
  const hasPreview = unavailable && currentView === "rutas" && backendRoute
    && drawRoutePreview(byId("route-preview-canvas"), backendRoute);
  if (hasPreview) {
    byId("route-preview-canvas").setAttribute("aria-label", "Ruta desde " + backendRoute.originName + " hasta " + backendRoute.destinationName);
    byId("route-preview-caption").textContent = "Trayecto de Rovalia sin mapa base. A: " + backendRoute.originName
      + " · B: " + backendRoute.destinationName + " · Puntos verdes: lugares de pausa.";
  }
  let hasPlaces = false;
  if (unavailable && ["mapa", "pausas", "lugar"].includes(currentView)) {
    const shown = currentView === "lugar" ? listedPlaces.filter(feature => feature === selectedPlace) : listedPlaces;
    const points = shown.map(feature => ({
      position: placePosition(feature),
      number: listedPlaces.indexOf(feature) + 1,
      access: !feature.properties.es_safepoint
    }));
    hasPlaces = drawPlacesPreview(byId("places-preview-canvas"), points);
  }
  byId("route-preview").hidden = !hasPreview;
  byId("places-preview").hidden = !hasPlaces;
  byId("map-message").hidden = Boolean(hasPreview || hasPlaces);
  byId("fallback").hidden = !unavailable;
}

function markMapUnavailable() {
  mapBaseFailed = true;
  byId("map-message").textContent = "No se pudo cargar la cartografía de Santiago.";
  updateRoutePreview();
}

function focusMapMode() {
  if (currentView === "tutores" && guardianJourney) {
    const bounds = new maplibregl.LngLatBounds();
    samplePlaces[guardianJourney.place].path.forEach(point => bounds.extend(point));
    map.fitBounds(bounds, { padding: 64, maxZoom: 16, duration: 0 });
  } else if (currentView === "red") {
    const bounds = new maplibregl.LngLatBounds();
    volunteers.forEach(volunteer => bounds.extend(volunteer.position));
    map.fitBounds(bounds, { padding: 64, maxZoom: 16, duration: 0 });
  } else {
    map.jumpTo({ center: selectedPlace ? placePosition(selectedPlace) : mapCenter, zoom: 15.1 });
  }
}

function updateVolunteerSelection() {
  const person = volunteers[selectedVolunteer];
  byId("volunteer-selection").textContent = person.name + " · " + person.area + ". " + person.support;
  for (const button of document.querySelectorAll("[data-volunteer]")) {
    button.setAttribute("aria-pressed", Number(button.dataset.volunteer) === selectedVolunteer);
  }
}

function selectVolunteer(index) {
  selectedVolunteer = index;
  updateVolunteerSelection();
  if (mapReady) {
    map.easeTo({ center: volunteers[index].position, duration: reducedMotion.matches ? 0 : 350 });
  }
}

function renderVolunteerList() {
  volunteers.forEach((volunteer, index) => {
    const entry = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.volunteer = index;
    const name = document.createElement("strong");
    name.textContent = volunteer.name;
    const area = document.createElement("small");
    area.textContent = volunteer.area + " · Disponible de ejemplo";
    button.append(name, area);
    button.addEventListener("click", () => selectVolunteer(index));
    entry.append(button);
    byId("volunteer-list").append(entry);
  });
  updateVolunteerSelection();
}

function updateGuardianFields(form) {
  const enabled = byId(form + "-guardian-consent").checked;
  byId(form + "-guardian-field").hidden = !enabled;
  const name = byId(form + "-guardian-name");
  name.disabled = !enabled;
  name.required = enabled;
}

function updateGuardianView() {
  const consent = profile.guardianConsent;
  byId("guardian-off").hidden = consent;
  byId("guardian-on").hidden = !consent;
  if (!consent) return;
  byId("guardian-person").textContent = "Permiso activo para " + profile.guardianName;
  const place = samplePlaces[guardianJourney ? guardianJourney.place : sampleSelected];
  const end = place.path.length - 1;
  byId("guardian-route-summary").textContent = "Metro Bellas Artes → " + place.name;
  byId("guardian-position").textContent = guardianJourney
    ? guardianJourney.step === end
      ? "Llegada simulada a " + place.name + "."
      : "Trayecto compartido · punto " + (guardianJourney.step + 1) + " de " + place.path.length + "."
    : "No hay un recorrido compartido.";
  byId("guardian-share").disabled = Boolean(guardianJourney);
  byId("guardian-advance").disabled = !guardianJourney || guardianJourney.step === end;
  byId("guardian-deviation").disabled = !guardianJourney || guardianJourney.step === end;
  byId("guardian-stop").disabled = !guardianJourney;
  byId("guardian-notices").replaceChildren();
  for (const notice of guardianNotices) {
    const item = document.createElement("li");
    item.textContent = notice;
    byId("guardian-notices").append(item);
  }
}

function notifyGuardian(message) {
  if (!profile.guardianConsent) return;
  guardianNotices.unshift(message);
  if (guardianNotices.length > 5) guardianNotices.pop();
  updateGuardianView();
}

function clearGuardianSession() {
  guardianJourney = undefined;
  guardianNotices.length = 0;
  byId("guardian-message").textContent = "";
}

function bindGuardian() {
  for (const form of ["registration", "profile"]) {
    byId(form + "-guardian-consent").addEventListener("change", () => updateGuardianFields(form));
  }
  byId("guardian-share").addEventListener("click", () => {
    if (!profile.guardianConsent || guardianJourney) return;
    guardianJourney = { place: sampleSelected, step: 0 };
    updateGuardianView();
    updateRoute();
    if (mapReady) focusMapMode();
  });
  byId("guardian-advance").addEventListener("click", () => {
    if (!profile.guardianConsent || !guardianJourney) return;
    const end = samplePlaces[guardianJourney.place].path.length - 1;
    guardianJourney.step = Math.min(end, guardianJourney.step + 1);
    updateGuardianView();
    updateRoute();
  });
  byId("guardian-stop").addEventListener("click", () => {
    guardianJourney = undefined;
    updateGuardianView();
    updateRoute();
  });
  byId("guardian-deviation").addEventListener("click", () => {
    if (!profile.guardianConsent || !guardianJourney) return;
    const place = samplePlaces[guardianJourney.place];
    if (guardianJourney.step >= place.path.length - 1) return;
    notifyGuardian("Posible desorientación · Se simuló un desvío en el trayecto hacia " + place.name + ".");
    byId("guardian-message").textContent = "Aviso de posible desorientación visible en la vista de prueba.";
  });
  byId("guardian-lost").addEventListener("click", () => {
    if (!profile.guardianConsent) return;
    const location = guardianJourney
      ? " · Trayecto compartido hacia " + samplePlaces[guardianJourney.place].name
      : " · Sin ubicación compartida";
    notifyGuardian("Desorientación · " + profile.alias + " pidió ayuda" + location + ".");
    byId("guardian-message").textContent = "Aviso de desorientación visible en la vista de prueba de " + profile.guardianName + ".";
  });
  byId("guardian-revoke").addEventListener("click", async () => {
    if (!profile.guardianConsent) return;
    profile.guardianConsent = false;
    profile.guardianName = "";
    clearGuardianSession();
    byId("profile-guardian-consent").checked = false;
    byId("profile-guardian-name").value = "";
    updateGuardianFields("profile");
    showView("tutores");
    byId("status").textContent = "Permiso retirado. El recorrido y los avisos dejaron de compartirse.";
    if (hasSavedProfile && !(await writeSavedProfile(profile))) {
      byId("status").textContent = "Permiso retirado durante esta sesión. No se pudo actualizar la copia guardada.";
    }
    updateStorageControls();
  });
}

function placeColor() {
  return ["case",
    ["get", "es_safepoint"], "#376948",
    ["any", ["to-boolean", ["get", "estado"]], ["==", ["get", "wheelchair"], "yes"],
      ["==", ["get", "wheelchair_boarding"], "accessible"]], "#71334e",
    "#59646b"];
}

function initMap() {
  try {
    map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: mapCenter,
      zoom: 15,
      cooperativeGestures: true
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("error", event => {
      if (!mapReady) markMapUnavailable();
      else console.warn(event.error);
    });
    map.on("load", () => {
      const empty = { type: "FeatureCollection", features: [] };
      for (const source of ["route", "backend-route", "places", "selected-place", "barriers"]) {
        map.addSource(source, { type: "geojson", data: empty });
      }
      map.addLayer({
        id: "barriers-lines", type: "line", source: "barriers", filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": ["match", ["get", "accesible_silla"], "no", "#b3261e", "#8a8a8a"],
          "line-width": 4, "line-dasharray": [1.5, 1]
        }
      });
      map.addLayer({
        id: "barriers-points", type: "circle", source: "barriers", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 4, "circle-color": "#b3261e", "circle-stroke-color": "#fffaf0", "circle-stroke-width": 1 }
      });
      // Pausas (verde) y acceso informado (granate) grandes y encima; el resto, chico y tenue.
      const highlighted = ["any", ["get", "es_safepoint"], ["to-boolean", ["get", "estado"]],
        ["==", ["get", "wheelchair"], "yes"], ["==", ["get", "wheelchair_boarding"], "accessible"]];
      map.addLayer({
        id: "places-dots", type: "circle", source: "places",
        layout: { "circle-sort-key": ["case", highlighted, 1, 0] },
        paint: {
          "circle-radius": ["case", ["get", "es_safepoint"], 7.5, highlighted, 6.5,
            ["in", ["get", "tipo"], ["literal", ["banca", "parada"]]], 2.5, 3.5],
          "circle-color": placeColor(),
          "circle-opacity": ["case", highlighted, 1, .55],
          "circle-stroke-color": "#fffaf0", "circle-stroke-width": ["case", highlighted, 2, .5]
        }
      });
      map.addLayer({
        id: "selected-place", type: "circle", source: "selected-place",
        paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#843941", "circle-stroke-width": 4 }
      });
      map.addLayer({
        id: "route-outline", type: "line", source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#fffaf0", "line-width": 10 }
      });
      map.addLayer({
        id: "route-line", type: "line", source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": routeColor, "line-width": 5 }
      });
      map.addLayer({
        id: "shared-position", type: "circle", source: "route", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 9, "circle-color": "#843941", "circle-stroke-color": "#fffaf0", "circle-stroke-width": 3 }
      });
      map.addLayer({
        id: "backend-reference-line", type: "line", source: "backend-route",
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "reference"], true]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#7d7d7d", "line-width": 4, "line-dasharray": [1, 1.5] }
      });
      map.addLayer({
        id: "backend-route-line", type: "line", source: "backend-route",
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "reference"], false]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#146283", "line-width": 6 }
      });
      map.addLayer({
        id: "backend-safepoints", type: "circle", source: "backend-route", filter: ["==", ["get", "kind"], "pause"],
        paint: { "circle-radius": 7, "circle-color": "#376948", "circle-stroke-color": "#fffaf0", "circle-stroke-width": 2 }
      });
      map.addLayer({
        id: "backend-ends", type: "circle", source: "backend-route", filter: ["==", ["get", "kind"], "end"],
        paint: {
          "circle-radius": 10, "circle-color": ["match", ["get", "label"], "A", "#235660", "#843941"],
          "circle-stroke-color": "#fffaf0", "circle-stroke-width": 2
        }
      });
      map.on("click", "places-dots", event => {
        if (currentView === "rutas") return;
        const clave = event.features[0]?.properties.clave;
        const feature = placesInView.find(item => item.properties.clave === clave);
        if (feature) choosePlace(feature, "lugar");
      });
      map.on("click", event => {
        if (currentView === "rutas") setMapPoint([event.lngLat.lng, event.lngLat.lat]);
      });
      map.on("mouseenter", "places-dots", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "places-dots", () => { map.getCanvas().style.cursor = ""; });
      let moveTimer;
      map.on("moveend", () => {
        clearTimeout(moveTimer);
        moveTimer = setTimeout(() => {
          if (!["mapa", "pausas", "lugar", "rutas"].includes(currentView)) return;
          loadPlaces();
          loadBarriers();
        }, 350);
      });
      volunteers.forEach((volunteer, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "marker volunteer-marker";
        button.dataset.volunteer = index;
        button.textContent = volunteer.name[0];
        button.setAttribute("aria-label", volunteer.name + ", voluntariado de ejemplo en " + volunteer.area);
        button.addEventListener("click", () => selectVolunteer(index));
        volunteerMarkers.push(new maplibregl.Marker({ element: button }).setLngLat(volunteer.position).addTo(map));
      });
      mapReady = true;
      map.getSource("places").setData({ type: "FeatureCollection", features: placesInView });
      updateMapMode();
      updatePlaces();
      updateVolunteerSelection();
      loadPlaces();
      if (["red", "tutores"].includes(currentView)) focusMapMode();
      if (currentView === "rutas" && backendRoute) focusBackendRoute();
    });
  } catch {
    markMapUnavailable();
  }
}

function renderAlert(container, notice) {
  const fields = [["Persona", notice.alias], ["Ubicación", notice.location], ["Necesita", notice.needs], ["Comunicación", notice.communication], ["Origen", notice.device]];
  if (notice.avoid) fields.splice(3, 0, ["Qué evitar", notice.avoid]);
  if (notice.condition) fields.splice(2, 0, ["Condición compartida", notice.condition]);
  container.replaceChildren();
  for (const [label, value] of fields) {
    if (!value) continue;
    const paragraph = document.createElement("p");
    const title = document.createElement("strong");
    title.textContent = label + " · ";
    paragraph.append(title, value);
    container.append(paragraph);
  }
}

function refreshNetwork() {
  renderAlert(byId("network-text"), currentAlert);
  byId("offer").disabled = volunteered || requestClosed;
  byId("offer").textContent = volunteered ? "Apoyo ofrecido en la simulación" : "Ofrecer apoyo de prueba";
  byId("request-state").textContent = requestClosed ? "Cerrado" : volunteered ? "Apoyo ofrecido" : "A la espera de apoyo";
  byId("request-actions").hidden = !ownRequest || requestClosed;
  byId("open-current").hidden = !ownRequest;
  byId("back-to-request").hidden = !ownRequest;
  byId("help-follow-up").hidden = !ownRequest;
  byId("tracking-state").textContent = byId("request-state").textContent;
  renderAlert(byId("tracking-text"), currentAlert);
}

function bindNavigation() {
  for (const button of tabButtons) {
    button.addEventListener("click", () => {
      byId("app-menu").open = false;
      showView(button.dataset.view);
    });
  }
  const helpDialog = byId("help-dialog");
  byId("help-trigger").addEventListener("click", () => {
    if (!profile.directAlert) {
      helpDialog.showModal();
      return;
    }
    if (ownRequest && !requestClosed) {
      showView("seguimiento");
      byId("seguimiento").scrollIntoView({ block: "start" });
      return;
    }
    activateAlert({
      alias: profile.alias,
      location: profile.directAlertLocation
        ? "Referencia guardada · " + profile.directAlertLocation
        : "Ubicación no indicada",
      needs: profile.needs,
      communication: profile.communication,
      avoid: profile.avoid,
      device: "Botón web · un toque"
    });
  });
  byId("open-help-menu").addEventListener("click", () => helpDialog.showModal());
  for (const button of helpDialog.querySelectorAll("[data-help-view]")) {
    button.addEventListener("click", () => {
      const view = button.dataset.helpView;
      helpDialog.close();
      byId("app-menu").open = false;
      showView(view);
      byId(view).scrollIntoView({ block: "start" });
    });
  }
  byId("readability").addEventListener("click", event => {
    const active = document.body.classList.toggle("readable");
    event.currentTarget.setAttribute("aria-pressed", active);
    if (map) requestAnimationFrame(() => map.resize());
  });
  for (const button of document.querySelectorAll("[data-go]")) {
    button.addEventListener("click", () => showView(button.dataset.go));
  }
  for (const button of document.querySelectorAll("[data-message]")) {
    button.addEventListener("click", () => {
      communicationMessage = button.dataset.message;
      updateCommunicationCard();
    });
  }
  byId("card-share-alias").addEventListener("change", updateSupportCard);
  byId("card-share-condition").addEventListener("change", updateSupportCard);
  byId("download-card").addEventListener("click", downloadSupportCard);
}

function bindMapAndPlaces() {
  byId("route-destination").addEventListener("change", event => {
    sampleSelected = Number(event.currentTarget.value);
    routeVisible = false;
    updateRoute();
  });
  byId("search").addEventListener("input", updatePlaces);
  byId("show-barriers").addEventListener("change", loadBarriers);
  document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(option => option.setAttribute("aria-pressed", option === button));
    updatePlaces();
  }));
  byId("draw").addEventListener("click", () => {
    if (backendRoute || backendRequest) clearBackendRoute();
    routeVisible = !routeVisible;
    updateRoute();
    if (mapReady && routeVisible) {
      const bounds = samplePlaces[sampleSelected].path.reduce((box, point) => box.extend(point), new maplibregl.LngLatBounds(start, start));
      map.fitBounds(bounds, { padding: 65, maxZoom: 16.5, duration: reducedMotion.matches ? 0 : 450 });
    }
  });
  byId("speak").hidden = !canSpeak;
  byId("speak").addEventListener("click", () => {
    if (!canSpeak) return;
    const place = samplePlaces[sampleSelected];
    const speech = new SpeechSynthesisUtterance("Trayecto de muestra. Desde Metro Bellas Artes hasta " + place.name + ". " + place.steps);
    speech.lang = "es-CL";
    speech.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  });
  samplePlaces.forEach((place, index) => byId("route-destination").append(new Option(place.name, String(index))));
}

function clearDraft() {
  pendingAlert = undefined;
  byId("draft").hidden = true;
}

function updateOrientationShortcut() {
  const navigation = byId("app-navigation");
  const shortcut = byId("orientation-shortcut");
  if (profile.startWithOrientation) {
    navigation.prepend(shortcut);
  } else {
    navigation.querySelector('[data-view="mapa"]').after(shortcut);
  }
  shortcut.classList.toggle("orientation-priority", profile.startWithOrientation);
}

function updateDirectAlertFields() {
  const enabled = byId("direct-alert").checked;
  byId("direct-alert-location-field").hidden = !enabled;
  byId("direct-alert-location").disabled = !enabled;
}

function updateHelpTrigger() {
  const trigger = byId("help-trigger");
  const direct = Boolean(profile.directAlert);
  const active = ownRequest && !requestClosed;
  trigger.setAttribute("aria-haspopup", direct ? "false" : "dialog");
  trigger.setAttribute("aria-controls", direct ? "seguimiento" : "help-dialog");
  byId("help-trigger-label").textContent = direct && active ? "Ver mi aviso" : "Pedir apoyo";
  byId("open-help-menu").hidden = !direct;
}

function activateAlert(notice) {
  currentAlert = notice;
  clearDraft();
  volunteered = false;
  ownRequest = true;
  requestClosed = false;
  notifyGuardian("Aviso de crisis · " + profile.alias + " pidió apoyo · " + notice.location + ".");
  refreshNetwork();
  updateHelpTrigger();
  showView("seguimiento");
  byId("seguimiento").scrollIntoView({ block: "start" });
  byId("status").textContent = "Aviso simulado. Ya aparece en la red de voluntariado.";
}

function bindSupport() {
  byId("direct-alert").addEventListener("change", updateDirectAlertFields);
  for (const button of document.querySelectorAll("[data-device]")) {
    button.addEventListener("click", () => {
      if (ownRequest && !requestClosed) {
        showView("seguimiento");
        byId("status").textContent = "Ya tienes un aviso abierto.";
        return;
      }
      byId("alert-source").value = button.dataset.device;
      byId("alert-form").dispatchEvent(new Event("input"));
      showView("alerta");
      byId("status").textContent = "Señal de prueba recibida. Confirma tu ubicación y lo que necesitas.";
    });
  }

  byId("profile").addEventListener("submit", async event => {
    event.preventDefault();
    if (!registered) return;
    const nextProfile = normalizeProfile(Object.fromEntries(new FormData(event.currentTarget)));
    if (!nextProfile.alias || !nextProfile.needs) {
      byId("status").textContent = "Completa tu nombre o alias y qué apoyo necesitas.";
      return;
    }
    if (nextProfile.guardianConsent && !nextProfile.guardianName) {
      byId("status").textContent = "Indica el nombre o alias de la persona a quien das permiso.";
      return;
    }
    if (profile.guardianName !== nextProfile.guardianName || !nextProfile.guardianConsent) clearGuardianSession();
    const enableOrientation = nextProfile.startWithOrientation && !profile.startWithOrientation;
    profile = nextProfile;
    updateHelpTrigger();
    const remember = byId("remember-profile").checked;
    byId("save-profile").disabled = true;
    if (remember) byId("status").textContent = "Guardando tu ficha.";
    const stored = remember || hasSavedProfile ? await writeSavedProfile(remember ? profile : null) : "session";
    byId("save-profile").disabled = false;
    updateStorageControls();
    byId("card-share-condition").checked = true;
    clearDraft();
    if (!profileCompleted) {
      unlockApp();
    } else {
      updateOrientationShortcut();
      if (enableOrientation) {
        showView("orientacion");
        byId("orientacion").scrollIntoView({ block: "start" });
      }
    }
    byId("status").textContent = {
      online: remember ? "Ficha guardada en Cerca. Solo tú puedes leerla." : "Ficha guardada durante esta sesión. Se borró la copia guardada.",
      local: "No se pudo guardar en línea: la ficha quedó guardada en este navegador.",
      session: "Ficha guardada durante esta sesión.",
      false: "Ficha actualizada para esta sesión. No se pudo guardar una copia."
    }[stored];
  });
  byId("alert-form").addEventListener("input", () => {
    clearDraft();
  });
  byId("alert-form").addEventListener("submit", event => {
    event.preventDefault();
    if (ownRequest && !requestClosed) {
      showView("seguimiento");
      byId("status").textContent = "Ya tienes un aviso abierto. Ciérralo para enviar otro.";
      return;
    }
    const form = new FormData(event.currentTarget);
    if (!form.get("location").trim()) {
      byId("status").textContent = "Escribe una ubicación para compartir.";
      return;
    }
    pendingAlert = {
      alias: profile.alias?.trim() || "Persona de prueba",
      location: form.get("location").trim(),
      needs: form.get("needs")?.trim() || profile.needs?.trim() || "Acércate con calma y pregúntame cómo puedes ayudar.",
      avoid: profile.avoid?.trim(),
      communication: profile.communication,
      device: form.get("device"),
      condition: form.has("share") ? profile.condition?.trim() : ""
    };
    renderAlert(byId("draft-text"), pendingAlert);
    byId("draft").hidden = false;
    showView("revision");
  });
  byId("cancel").addEventListener("click", () => {
    clearDraft();
    showView("alerta");
  });
  byId("send").addEventListener("click", () => {
    if (pendingAlert) activateAlert(pendingAlert);
  });
  byId("end-request").addEventListener("click", () => {
    requestClosed = true;
    refreshNetwork();
    updateHelpTrigger();
    showView("seguimiento");
    byId("status").textContent = "Aviso de prueba cerrado.";
  });
  byId("offer").addEventListener("click", () => {
    volunteered = true;
    refreshNetwork();
    byId("status").textContent = "Respuesta de voluntariado registrada en la simulación.";
  });
}

bindRegistration();
bindGuardian();
bindNavigation();
bindMapAndPlaces();
bindBackendRoutes();
bindRating();
bindSupport();
assistance.bind();
updateRoute();
renderVolunteerList();
refreshNetwork();
loadPlaces();
bindSavedProfile();
