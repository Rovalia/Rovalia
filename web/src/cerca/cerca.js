// Aúna (de miru-crami), conectado al backend de Rovalia. Dos paneles:
// · Ir a un lugar: buscar un lugar habilitado (capas) o una dirección (Nominatim) → ficha del destino →
//   guía con el trazado (ruta), avisos de peligro (peligros) y pausa cercana (safepoint_cercano) → encuesta del trayecto.
// · Mi perfil: ficha de apoyo y contactos de emergencia (fichas), carnet y seguimiento con tutor (simulado).
// "Pedir apoyo" está siempre a mano: 131/132/133, mis contactos con mi ubicación, mensajes, cámara y pausa.
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import QrCreator from "qr-creator";
import { urlCarnet } from "../carnet/enlace";
import "./cerca.css";
import { assistance } from "./asistencia.js";
import { drawPlacesPreview, drawRoutePreview } from "./route-preview.js";
import * as rovalia from "./backend";
import { agregarMascaraUdd, CENTRO_UDD, direccionesEnCampus, MODO_UDD, opcionesMapaUdd, soloCampus } from "./udd";
// La clave de la guía anterior (src/guia/viaje.ts), que la guía nueva ya no usa.
const CLAVE_VIAJE = "cerca.viaje";
import { guardarTrayecto, guardarUltimoPerfil, trayectoDesdeRuta } from "../trayecto/almacen";
import {
  cajaParaCapas, describirEstadoMetro, describirPeligro, describirProtocolo, describirResumen, distanciaARuta,
  describirEtapa, distanciaMetros, ErrorRovalia, mensajeDeApoyo, mensajeDeError, PERFILES_RUTA, textoEtiqueta, validarContactos
} from "./textos";

const routeColor = "#235660";
const hazardColor = "#b45309";
const profileStorageKey = "cerca.support-profile.v1";
const profileFields = { alias: 50, condition: 100, communication: 80, needs: 300, avoid: 200, directAlertLocation: 100, guardianName: 50 };

// Recorridos de muestra en Bellas Artes (fuera de la zona de Rovalia): los usa el seguimiento simulado con tutor.
const start = [-70.64454, -33.43675];
const crossing = [-70.64455, -33.43579];
const samplePlaces = [
  { name: "Parque Forestal", path: [start, crossing, [-70.64395, -33.43569], [-70.64355, -33.43555]] },
  { name: "Sector Museo de Bellas Artes", path: [start, crossing, [-70.64408, -33.43588]] },
  { name: "Plaza Mulato Gil de Castro", path: [start, [-70.64453, -33.43705], [-70.64231, -33.43731], [-70.64171, -33.43783]] }
];
const sampleSelected = 0;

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
const mapCenter = MODO_UDD ? CENTRO_UDD : [-70.609, -33.425];
const listLimit = 40;
const typeNames = {
  comercio: "Comercio", parada: "Parada", banca: "Banca", parque: "Parque o plaza", templo: "Templo", bano: "Baño público",
  ascensor: "Ascensor de Metro", biblioteca: "Biblioteca", municipal: "Oficina municipal", safepoint: "Lugar de pausa"
};
const unrated = new Set(["ascensor", "parada", "banca"]);
// Cada vista pertenece a un panel; las pestañas marcan el panel, no la vista.
const panelOf = { mapa: "viaje", lugar: "viaje", guia: "viaje", encuesta: "viaje", perfil: "perfil", carnet: "perfil", tutores: "perfil" };
const mapViews = new Set(["mapa", "lugar", "guia"]);
const ARRIVAL_M = 25;
const OFF_ROUTE_M = 40;
const HAZARD_ROUTE_M = 50;

const byId = id => document.getElementById(id);
const screens = [...document.querySelectorAll(".sidebar > section")];
const tabButtons = [...document.querySelectorAll("#app-navigation [data-view]")];
let filter = "all";
let map;
let mapReady = false;
let mapBaseFailed = false;
let currentView;
let guardianJourney;
const guardianNotices = [];
let profile = {};
// Lo simulado (seguimiento con tutor) solo aparece con ?demo en la dirección.
const demoMode = new URLSearchParams(location.search).has("demo");
let hasSavedProfile = false;
let mapInitialized = false;
// Lugares del backend.
let placesInView = [];
let listedPlaces = [];
let selectedPlace;
let placeRequest;
let layersRequest;
let barriersRequest;
let hazardsRequest;
let addressRequest;
// Viaje: destino elegido, trayecto en curso y lo que pasa durante la guía.
let destination;
let originPoint;
let originMarker;
let hazardPoint;
let hazardMarker;
let tripRequest;
let trip;
let lastSurveyTrip;
let watchId;
let lastPosition;
let routeHazards = [];
let communicationMessage = "write";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const normalize = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const meters = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
const errorText = error => error instanceof ErrorRovalia ? error.message : error?.message || mensajeDeError("otro");
const roundMeters = value => value < 100 ? Math.max(5, Math.round(value / 5) * 5) : Math.round(value / 50) * 50;

function showView(view, focus = true) {
  if (view === "tutores" && !demoMode) view = "perfil";
  const changedMapMode = currentView === "tutores" || view === "tutores";
  currentView = view;
  assistance.showView(view);
  for (const screen of screens) screen.hidden = screen.id !== view;
  for (const button of tabButtons) {
    const active = button.dataset.panel ? button.dataset.panel === panelOf[view] : button.dataset.view === view;
    button.setAttribute("aria-pressed", active);
  }
  const showMap = mapViews.has(view) || (view === "tutores" && profile.guardianConsent);
  byId("map-area").hidden = !showMap;
  byId("workspace").classList.toggle("full-width", !showMap);
  byId("status").textContent = "";
  if (view === "lugar") showDestination();
  if (view === "comunicar") updateCommunicationCard();
  if (view === "carnet") updateSupportCard();
  if (view === "tutores") updateGuardianView();
  if (view !== "guia") closeHazardForm();
  if (showMap) updateMapMode();
  if (showMap && !mapInitialized) {
    mapInitialized = true;
    initMap();
  } else if (map && showMap) {
    requestAnimationFrame(() => {
      map.resize();
      if (currentView !== view || !mapReady) return;
      if (changedMapMode) focusMapMode();
      if (view === "guia" && trip) focusTrip();
    });
  }
  if (focus) {
    const heading = byId(view).querySelector("h2");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

/** Aúna abre directo en el mapa: el perfil es opcional y se completa cuando la persona quiera. */
function openApp(destinationView = "mapa") {
  for (const element of document.querySelectorAll("[data-demo]")) element.hidden = !demoMode;
  byId("vista").hidden = false;
  byId("portada").hidden = false;
  byId("app-navigation").hidden = false;
  byId("help-trigger").hidden = false;
  updateOrientationShortcut();
  showView(destinationView, false);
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
    startWithOrientation: data?.startWithOrientation === true || data?.startWithOrientation === "on",
    contacts: Array.isArray(data?.contacts) ? validarContactos(data.contacts).contactos : [],
    routeProfile: PERFILES_RUTA.includes(data?.routeProfile) ? data.routeProfile : "normal"
  };
}

// ---------- Contactos de emergencia (en el perfil y en "Pedir apoyo") ----------

function addContactRow(contact = {}) {
  const list = byId("contacts-list");
  if (list.children.length >= 5) return;
  const row = document.createElement("div");
  row.className = "contact-row";
  const field = (label, className, value, attrs) => {
    const wrapper = document.createElement("label");
    wrapper.append(label + " ");
    const input = document.createElement("input");
    input.className = className;
    input.value = value || "";
    for (const [key, attr] of Object.entries(attrs)) input.setAttribute(key, attr);
    wrapper.append(input);
    return wrapper;
  };
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "link-button";
  remove.textContent = "Quitar";
  remove.addEventListener("click", () => {
    row.remove();
    updateContactLabels();
    (list.querySelector("input") || byId("contact-add")).focus();
  });
  row.append(
    field("Nombre", "contact-name", contact.nombre, { maxlength: 50, autocomplete: "off" }),
    field("Teléfono", "contact-phone", contact.telefono, { maxlength: 24, type: "tel", inputmode: "tel", autocomplete: "off", placeholder: "+56 9 1234 5678" }),
    field("Relación (opcional)", "contact-relation", contact.relacion, { maxlength: 40, placeholder: "Ej. Hermana" }),
    remove
  );
  list.append(row);
  updateContactLabels();
}

function updateContactLabels() {
  const rows = [...byId("contacts-list").children];
  rows.forEach((row, index) => {
    row.querySelector(".link-button").setAttribute("aria-label", "Quitar el contacto " + (index + 1));
  });
  byId("contact-add").disabled = rows.length >= 5;
}

function renderContacts(contacts) {
  byId("contacts-list").replaceChildren();
  for (const contact of contacts) addContactRow(contact);
  updateContactLabels();
}

function readContacts() {
  return [...byId("contacts-list").children].map(row => ({
    nombre: row.querySelector(".contact-name").value,
    telefono: row.querySelector(".contact-phone").value,
    relacion: row.querySelector(".contact-relation").value
  }));
}

function contactLink(text, href, label) {
  const link = document.createElement("a");
  link.className = "button";
  link.href = href;
  link.textContent = text;
  link.setAttribute("aria-label", label);
  return link;
}

function renderHelpContacts(position) {
  const contacts = profile.contacts || [];
  const message = mensajeDeApoyo(profile.alias || "", profile.needs || "", position);
  byId("help-contacts").replaceChildren(...contacts.map(contact => {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = contact.nombre + (contact.relacion ? " · " + contact.relacion : "");
    const phone = contact.telefono.replace(/\s/g, "");
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      contactLink("Llamar", "tel:" + phone, "Llamar a " + contact.nombre),
      contactLink("Mensaje con mi ubicación", "sms:" + phone + "?&body=" + encodeURIComponent(message),
        "Enviar un mensaje con mi ubicación a " + contact.nombre)
    );
    if (phone.startsWith("+")) {
      const whatsapp = contactLink("WhatsApp", "https://wa.me/" + phone.slice(1) + "?text=" + encodeURIComponent(message),
        "Enviar mi ubicación por WhatsApp a " + contact.nombre);
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener";
      actions.append(whatsapp);
    }
    item.append(name, actions);
    return item;
  }));
  byId("help-contacts").hidden = !contacts.length;
  byId("help-contacts-empty").hidden = Boolean(contacts.length);
}

async function openHelp() {
  byId("help-dialog").showModal();
  renderHelpContacts(lastPosition || null);
  if (!profile.contacts?.length || lastPosition) {
    byId("help-location").textContent = lastPosition ? "Los mensajes incluyen tu ubicación." : "";
    return;
  }
  byId("help-location").textContent = "Buscando tu ubicación para los mensajes.";
  try {
    const position = await geolocate();
    renderHelpContacts(position);
    byId("help-location").textContent = "Los mensajes incluyen tu ubicación.";
  } catch {
    byId("help-location").textContent = "No se pudo obtener tu ubicación: los mensajes van sin ella.";
  }
}

// La ficha se guarda en línea (tabla fichas, solo la dueña la lee). Si no se puede, queda en este navegador.
function readLocalProfile() {
  try {
    const saved = normalizeProfile(JSON.parse(window.localStorage.getItem(profileStorageKey)));
    if (!saved.guardianName) saved.guardianConsent = false;
    return saved.alias || saved.needs || saved.contacts.length ? saved : null;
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
    ? "Tu ficha está guardada en Aúna."
    : "El perfil se conserva solo mientras esta página esté abierta.";
}

function fillProfileForm() {
  const form = byId("profile");
  for (const [field, value] of Object.entries(profile)) {
    const input = form.elements.namedItem(field);
    if (!input || input instanceof RadioNodeList) continue;
    if (input.type === "checkbox") input.checked = value;
    else input.value = value;
  }
  updateGuardianFields("profile");
  renderContacts(profile.contacts || []);
}

async function bindSavedProfile() {
  byId("delete-profile").addEventListener("click", async () => {
    if (!(await writeSavedProfile(null))) {
      byId("status").textContent = "No se pudo borrar el perfil guardado. Comprueba la conexión.";
      return;
    }
    byId("delete-profile-panel").open = false;
    updateStorageControls();
    byId("remember-profile").focus();
    byId("status").textContent = "Copia borrada. Tu perfil sigue disponible durante esta sesión.";
  });

  const saved = await readSavedProfile();
  hasSavedProfile = Boolean(saved);
  updateStorageControls();
  if (!saved) return;
  profile = saved;
  fillProfileForm();
  updateOrientationShortcut();
  if (currentView === "lugar") updateTripOptions();
  // Quien pidió abrir con la cámara llega ahí, si todavía no empezó a usar otra cosa.
  if (profile.startWithOrientation && currentView === "mapa" && !destination) {
    showView("orientacion");
    byId("orientacion").scrollIntoView({ block: "start" });
  }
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
  byId("card-empty").hidden = Boolean(text);
  byId("card-intro").hidden = !text;
  byId("support-card").hidden = !text;
  byId("download-card").hidden = !text;
  byId("card-condition-option").hidden ||= !text;
  if (!text) return;
  byId("card-qr-panel").hidden = true;
  byId("download-card").disabled = true;
  byId("card-qr-status").textContent = "";

  try {
    // Con dirección pública, el QR abre carnet.html con la ficha; si no (localhost, app Android), lleva el texto.
    const link = urlCarnet(text, location.href, import.meta.env.VITE_URL_PUBLICA);
    QrCreator.render({
      text: link || "Aúna · Carnet de apoyo\n" + text,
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
  context.fillText("Aúna · Carnet de apoyo", margin, 66);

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

// ---------- Buscar: lugares (capas) y direcciones (Nominatim) ----------

const placePosition = feature => feature.geometry.coordinates;
const placeName = props => props.nombre || typeNames[props.tipo] || "Lugar sin nombre";
const isAccess = props => Boolean(props.estado) || props.wheelchair === "yes" || props.toilets_wheelchair === "yes"
  || props.wheelchair_boarding === "accessible";
const isListed = props => !(props.tipo === "banca" || (props.tipo === "parada" && !props.clave.startsWith("metro:")));

function placeLabel(props) {
  const parts = [typeNames[props.tipo] || props.tipo];
  if (props.es_safepoint) parts.push("lugar de pausa");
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
    const result = soloCampus(await rovalia.capas(box, request.signal));
    if (layersRequest !== request) return;
    placesInView = result.features;
    byId("place-status").textContent = box.recortada ? "Se muestran los lugares del centro del mapa. Acerca el mapa para ver otra zona." : "";
    if (mapReady) map.getSource("places").setData(result);
    updatePlaces();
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
    const result = soloCampus(await rovalia.puntosFalla(currentBox(), request.signal));
    if (barriersRequest === request) map.getSource("barriers").setData(result);
  } catch (error) {
    if (barriersRequest === request) byId("place-status").textContent = errorText(error);
  }
}

/** Peligros vigentes en la zona del mapa (y, durante la guía, los del trayecto). */
async function loadHazards() {
  hazardsRequest?.abort();
  if (!mapReady) return;
  const request = new AbortController();
  hazardsRequest = request;
  try {
    const result = soloCampus(await rovalia.peligros(currentBox(), request.signal));
    if (hazardsRequest !== request) return;
    const ids = new Set(result.features.map(feature => feature.properties.id));
    const features = [...result.features, ...routeHazards.filter(feature => !ids.has(feature.properties.id))];
    map.getSource("hazards").setData({ type: "FeatureCollection", features });
  } catch {
    // Los peligros son un apoyo: si no cargan, el mapa sigue funcionando.
  }
}

function matchesPlace(props, query) {
  if (!isListed(props)) return false;
  if (filter === "quiet" && !props.es_safepoint) return false;
  if (filter === "access" && !isAccess(props)) return false;
  return !query || normalize([props.nombre, typeNames[props.tipo], props.categoria].filter(Boolean).join(" ")).includes(query);
}

function resultButton(icon, title, detail, onClick, key) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "place";
  if (key) button.dataset.place = key;
  button.innerHTML = '<span class="place-icon" aria-hidden="true"></span><strong></strong><small></small>';
  button.children[0].textContent = icon;
  button.children[1].textContent = title;
  button.children[2].textContent = detail;
  button.addEventListener("click", onClick);
  return button;
}

function updatePlaces() {
  const query = normalize(byId("search").value);
  const center = currentCenter();
  listedPlaces = placesInView
    .filter(feature => matchesPlace(feature.properties, query))
    .sort((a, b) => distance2(placePosition(a), center) - distance2(placePosition(b), center))
    .slice(0, listLimit);
  byId("places").replaceChildren(...listedPlaces.map((feature, index) =>
    resultButton(String(index + 1), placeName(feature.properties), placeLabel(feature.properties),
      () => choosePlace(feature), feature.properties.clave)));
  if (!listedPlaces.length && placesInView.length) {
    byId("place-status").textContent = query
      ? "No hay lugares con ese nombre en esta zona. Pulsa «Buscar» para buscarlo como dirección, o mueve el mapa."
      : "No hay lugares con este filtro en esta zona. Prueba otro filtro o mueve el mapa.";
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

async function searchAddresses() {
  const text = byId("search").value.trim();
  addressRequest?.abort();
  byId("address-results").hidden = true;
  if (text.length < 3) {
    byId("address-status").textContent = text ? "Escribe al menos 3 letras para buscar una dirección." : "";
    return;
  }
  const request = new AbortController();
  addressRequest = request;
  byId("address-status").textContent = "Buscando la dirección.";
  try {
    const results = direccionesEnCampus(await rovalia.buscarDireccion(text, request.signal));
    if (addressRequest !== request) return;
    byId("addresses").replaceChildren(...results.map(result =>
      resultButton("→", result.nombre, result.detalle || "Dirección", () => chooseAddress(result))));
    byId("address-results").hidden = !results.length;
    byId("address-status").textContent = results.length
      ? results.length + (results.length === 1 ? " dirección encontrada." : " direcciones encontradas.")
      : mensajeDeError("sin_direccion");
  } catch (error) {
    if (addressRequest === request) byId("address-status").textContent = errorText(error);
  }
}

// ---------- Destino ----------

function setDestination(next) {
  destination = next;
  selectedPlace = next.kind === "lugar" ? next.feature : undefined;
  updatePlaceButtons();
  showView("lugar");
  if (mapReady) map.easeTo({ center: next.position, zoom: Math.max(map.getZoom(), 15.2), duration: reducedMotion.matches ? 0 : 350 });
}

function choosePlace(feature) {
  setDestination({
    kind: "lugar", feature, clave: feature.properties.clave, position: placePosition(feature),
    name: placeName(feature.properties), detail: placeLabel(feature.properties)
  });
}

function chooseAddress(result) {
  setDestination({ kind: "direccion", name: result.nombre, detail: result.detalle, position: result.posicion });
}

function choosePoint(position) {
  setDestination({
    kind: "punto", name: "Punto marcado en el mapa", position,
    detail: position[1].toFixed(5) + ", " + position[0].toFixed(5)
  });
}

function showDestination() {
  const kinds = { lugar: "Lugar de Aúna", direccion: "Dirección", punto: "Punto en el mapa", pausa: "Lugar de pausa" };
  byId("destination-kind").textContent = destination ? "Destino · " + kinds[destination.kind] : "Destino";
  byId("place-title").textContent = destination?.name || "Elige un destino";
  byId("place-description").textContent = destination?.detail || "Busca un lugar o una dirección, o toca el mapa.";
  byId("trip-form").hidden = !destination;
  byId("trip-status").textContent = "";
  byId("place-content").hidden = destination?.kind !== "lugar";
  byId("place-detail-status").textContent = "";
  updateTripOptions();
  if (destination?.kind === "lugar") showPlaceDetail();
}

function updateTripOptions() {
  const select = byId("trip-origin");
  const previous = select.value;
  const options = [
    ["ubicacion", "Mi ubicación"],
    ...(originPoint ? [["mapa", "Punto marcado en el mapa"]] : []),
    ...(MODO_UDD ? [] : presetPoints.map((point, index) => ["p" + index, point.name]))
  ];
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
  select.value = options.some(([value]) => value === previous) ? previous : "ubicacion";
  byId("trip-profile").value = byId("trip-profile").dataset.touched ? byId("trip-profile").value : profile.routeProfile || "normal";
  updateTripSummary();
}

function updateTripSummary() {
  const origin = byId("trip-origin").value === "ubicacion" ? "tu ubicación" : byId("trip-origin").selectedOptions[0]?.text;
  const mode = byId("trip-mode").value === "transporte" ? " · a pie, en Metro y micro" : " · solo a pie";
  byId("trip-summary").textContent = "Desde " + origin + " · " + (rovalia.PERFILES[byId("trip-profile").value] || "") + mode + ".";
}

async function resolveOrigin(value) {
  if (value === "ubicacion") return { name: "Mi ubicación", position: await geolocate() };
  if (value === "mapa" && originPoint) return { name: "Punto marcado en el mapa", position: originPoint };
  return presetPoints[Number(value.slice(1))] || presetPoints[0];
}

function setOriginPoint(position) {
  originPoint = position;
  originMarker ??= new maplibregl.Marker({ element: markerElement("map-point") });
  originMarker.setLngLat(position).addTo(map);
  updateTripOptions();
  byId("trip-origin").value = "mapa";
  updateTripSummary();
  byId("trip-status").textContent = "Punto de partida marcado en el mapa.";
}

function markerElement(className) {
  const element = document.createElement("div");
  element.className = className;
  element.setAttribute("aria-hidden", "true");
  return element;
}

// ---------- Guía: trayecto, posición, peligros ----------

function geolocate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este navegador no comparte la ubicación. Elige una estación o toca el mapa."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve([position.coords.longitude, position.coords.latitude]),
      () => reject(new Error("No se pudo obtener tu ubicación. Elige una estación o toca el mapa.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

const routeLines = route => route.geojson.features.map(feature => feature.geometry.coordinates);

function focusTrip() {
  const bounds = new maplibregl.LngLatBounds(trip.origin, trip.origin);
  for (const line of routeLines(trip)) for (const coordinate of line) bounds.extend(coordinate);
  bounds.extend(trip.destination);
  map.fitBounds(bounds, { padding: 60, maxZoom: 17, duration: reducedMotion.matches ? 0 : 450 });
}

/** Calcula un trayecto y abre la guía. `query` devuelve la ruta con origen y destino. */
async function startTrip(statusId, query) {
  tripRequest?.abort();
  const request = new AbortController();
  tripRequest = request;
  for (const id of ["trip-start", "nearest-pause", "help-pause"]) byId(id).disabled = true;
  byId(statusId).textContent = "Consultando a Aúna.";
  const timeout = setTimeout(() => request.abort(), 20000);
  try {
    const result = await query(request.signal);
    if (tripRequest !== request) return;
    endTrip();
    trip = result;
    routeHazards = [];
    byId(statusId).textContent = "";
    renderTrip();
    showView("guia");
    byId("guia").scrollIntoView({ block: "start" });
    if (mapReady) focusTrip();
    openCameraGuide();
    loadRouteHazards();
    startWatch();
  } catch (error) {
    if (tripRequest === request) byId(statusId).textContent = errorText(error);
  } finally {
    clearTimeout(timeout);
    if (tripRequest === request) {
      tripRequest = undefined;
      for (const id of ["trip-start", "nearest-pause", "help-pause"]) byId(id).disabled = false;
    }
  }
}

function renderTrip() {
  const profileName = rovalia.PERFILES[trip.perfil] || trip.perfil;
  byId("guide-title").textContent = "Hacia " + trip.destinationName;
  const transit = trip.etapas?.some(stage => stage.modo !== "a_pie");
  byId("guide-summary").textContent = "Desde " + trip.originName + " · "
    + (trip.etapas ? "unos " + Math.max(1, trip.minutos) + " min · " + meters.format(trip.largo_pie_m) + " m a pie"
      : meters.format(trip.largo_m) + " m") + " · " + profileName + ".";
  const stages = byId("guide-stages");
  stages.hidden = !transit;
  stages.replaceChildren(...(transit ? trip.etapas.map(stage => {
    const item = listItem(describirEtapa(stage));
    item.className = "stage stage-" + stage.modo;
    if (stage.color) item.style.setProperty("--stage-color", stage.color);
    if (stage.afluencia?.indice >= .8) item.classList.add("stage-crowded");
    return item;
  }) : []));
  const notes = [];
  if (trip.etapas && !transit) notes.push("A pie es lo más conveniente para este trayecto con este perfil.");
  if (transit && trip.reference) {
    notes.push("Solo a pie serían " + meters.format(trip.reference.largo_m) + " m (línea gris).");
  }
  if (transit) {
    notes.push("Tiempos de un día hábil típico (GTFS de Red Movilidad). La afluencia es una estimación por hora según las validaciones Bip!,"
      + (trip.perfil === "neuro" ? " y con tu perfil se evitan las líneas colapsadas a esta hora." : " no un conteo en vivo."));
  }
  if (trip.reference && trip.perfil !== "normal" && !trip.etapas) {
    const extra = trip.largo_m - trip.reference.largo_m;
    notes.push(extra > 20
      ? "Es " + meters.format(extra) + " m más largo que el camino directo (línea gris), para evitar tramos difíciles con este perfil."
      : "Coincide casi con el camino directo.");
  }
  if (trip.tramos_desconocidos) notes.push(trip.tramos_desconocidos + " tramos sin datos de accesibilidad: confírmalos en terreno.");
  if (trip.ruido_medio != null) {
    notes.push("Ruido estimado del trayecto: " + (trip.ruido_medio < .35 ? "bajo" : trip.ruido_medio < .6 ? "medio" : "alto") + ".");
  }
  notes.push("Ruido y aglomeración son estimaciones, no mediciones en vivo.");
  byId("guide-coverage").textContent = notes.join(" ");
  renderSafepoints(byId("guide-safepoints"), trip.safepoints);
  renderRouteHazards();
  byId("guide-finish").textContent = "Terminar recorrido";
  byId("guide-status").textContent = "";
  updateMapMode();
}

async function loadRouteHazards() {
  if (!trip) return;
  const current = trip;
  const lines = routeLines(trip);
  const points = [trip.origin, trip.destination, ...lines.flat()];
  const lons = points.map(point => point[0]);
  const lats = points.map(point => point[1]);
  const box = cajaParaCapas({
    oeste: Math.min(...lons) - .001, este: Math.max(...lons) + .001,
    sur: Math.min(...lats) - .001, norte: Math.max(...lats) + .001
  }, .09);
  try {
    const result = await rovalia.peligros(box);
    if (trip !== current) return;
    routeHazards = result.features.filter(feature =>
      distanciaARuta(feature.geometry.coordinates, lines.length ? lines : [[trip.origin, trip.destination]]) <= HAZARD_ROUTE_M);
  } catch {
    if (trip !== current) return;
    byId("guide-hazards").replaceChildren(listItem("No se pudieron cargar los avisos de peligro."));
    return;
  }
  updateGuideHazards();
  updateProgress();
  loadHazards();
}

function listItem(text) {
  const item = document.createElement("li");
  item.textContent = text;
  return item;
}

function renderRouteHazards() {
  const list = byId("guide-hazards");
  list.replaceChildren(...routeHazards.map(feature => {
    const item = listItem(describirPeligro(feature.properties));
    if (lastPosition) item.append(" · a unos " + meters.format(roundMeters(distanciaMetros(lastPosition, feature.geometry.coordinates))) + " m");
    return item;
  }));
  if (!routeHazards.length) list.append(listItem("Nadie ha avisado peligros junto a este camino en los últimos días."));
}

function updateGuideHazards() {
  renderRouteHazards();
  sendHazardsToGuide();
}

// La posición en Aúna sirve para el mapa, la distancia a los peligros y marcar avisos; las indicaciones
// habladas las da la guía por cámara (src/guia/viaje.ts), que sigue su propia posición y la brújula.
function startWatch() {
  if (!navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition(onPosition, () => undefined,
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

// ---------- Guía por cámara incrustada, con el trayecto ----------

/** Las etapas en Metro o micro, para que la guía diga dónde se sube y dónde se baja. */
const guideStages = () => (trip.etapas || []).filter(stage => stage.modo !== "a_pie").map(stage => ({
  modo: stage.modo, linea: stage.linea, linea_nombre: stage.linea_nombre, direccion: stage.direccion, paradas: stage.paradas,
  desde: { nombre: stage.desde.nombre, punto: [stage.desde.lon, stage.desde.lat] },
  hasta: { nombre: stage.hasta.nombre, punto: [stage.hasta.lon, stage.hasta.lat] },
  afluencia: stage.afluencia?.nivel || null
}));

const guideHazards = () => routeHazards.map(feature => ({
  id: feature.properties.id, punto: feature.geometry.coordinates,
  texto: describirPeligro({ tipo: feature.properties.tipo, descripcion: feature.properties.descripcion })
}));

function saveTripForGuide() {
  if (!trip) return;
  try {
    sessionStorage.setItem(CLAVE_VIAJE, JSON.stringify({
      destino: trip.destinationName, puntoDestino: trip.destination, origen: trip.origin, tramos: routeLines(trip),
      peligros: guideHazards(), largo_m: trip.largo_m, etapas: guideStages()
    }));
  } catch {
    // Sin sessionStorage la guía por cámara abre sin trayecto: sigue describiendo lo que ve.
  }
}

async function openCameraGuide() {
  saveTripForGuide();
  // La guía nueva (voz, doble toque para hablar) sigue el trayecto guardado en el celular (IndexedDB).
  let src = "guia.html?viaje=" + Date.now();
  if (trip) {
    try {
      const trayecto = trayectoDesdeRuta(trip, {
        origen: trip.origin, origenNombre: trip.originName || "Tu ubicación",
        destino: trip.destination, destinoNombre: trip.destinationName
      });
      guardarUltimoPerfil(trip.perfil);
      await guardarTrayecto(trayecto);
      src += "&trayecto=" + encodeURIComponent(trayecto.id);
    } catch {
      // Sin IndexedDB la guía abre sin trayecto.
    }
  }
  byId("guide-frame").src = src;
  showCameraGuide(true);
}

/** La guía va a pantalla completa; minimizada sigue funcionando (voz, cámara y GPS) mientras se ve el mapa. */
function showCameraGuide(visible) {
  byId("camera-guide").hidden = !visible;
  byId("camera-return").hidden = visible || !trip;
  document.body.classList.toggle("camera-open", visible);
  if (visible) byId("guide-frame").focus();
  else if (map) requestAnimationFrame(() => map.resize());
}

async function reportHazardFromGuide(type) {
  const reply = (ok, mensaje) => byId("guide-frame").contentWindow?.postMessage({ tipo: "cerca-peligro-enviado", ok, mensaje }, location.origin);
  try {
    const position = lastPosition || await geolocate();
    await rovalia.avisarPeligro(position, type, "");
    reply(true, "Aviso de peligro enviado. Gracias.");
    loadRouteHazards();
  } catch (error) {
    reply(false, "No se pudo enviar el aviso. " + errorText(error));
  }
}

function closeCameraGuide() {
  const frame = byId("guide-frame");
  // Descargar la página apaga la cámara, el GPS y la voz de la guía.
  frame.removeAttribute("src");
  frame.src = "about:blank";
  showCameraGuide(false);
  byId("camera-return").hidden = true;
  try {
    sessionStorage.removeItem(CLAVE_VIAJE);
  } catch {
    // Nada que borrar.
  }
}

function sendHazardsToGuide() {
  saveTripForGuide();
  byId("guide-frame").contentWindow?.postMessage({ tipo: "cerca-peligros", peligros: guideHazards() }, location.origin);
}

function bindCameraGuide() {
  byId("camera-return").addEventListener("click", () => showCameraGuide(true));
  window.addEventListener("message", event => {
    const frame = byId("guide-frame");
    if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
    const message = event.data;
    if (message?.tipo === "cerca-guia-mapa") {
      showCameraGuide(false);
      showView("guia");
      byId("camera-return").focus();
    } else if (message?.tipo === "cerca-guia-peligro" && typeof message.peligro === "string") {
      reportHazardFromGuide(message.peligro);
    } else if (message?.tipo === "cerca-guia-llegada") {
      byId("guide-finish").textContent = "Terminar y valorar el camino";
    } else if (message?.tipo === "cerca-guia-terminar") {
      finishTrip();
    }
  });
}

function stopWatch() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = undefined;
}

function onPosition(event) {
  if (!trip) return;
  lastPosition = [event.coords.longitude, event.coords.latitude];
  if (mapReady) {
    map.getSource("me").setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: lastPosition } }] });
  }
  updateProgress();
}

/** Describe el avance: distancia a la llegada, si te alejaste del trayecto y los peligros que tienes cerca. */
function updateProgress() {
  if (!trip || !lastPosition) return;
  const toEnd = distanciaMetros(lastPosition, trip.destination);
  const lines = routeLines(trip);
  const offRoute = lines.length ? distanciaARuta(lastPosition, lines) : 0;
  if (toEnd <= ARRIVAL_M && !trip.arrived) {
    trip.arrived = true;
    byId("guide-finish").textContent = "Terminar y valorar el camino";
  }
  byId("map-note").textContent = offRoute > OFF_ROUTE_M
    ? "Estás a unos " + meters.format(roundMeters(offRoute)) + " m del trayecto marcado"
    : "Tu trayecto · faltan unos " + meters.format(roundMeters(toEnd)) + " m en línea recta · naranja: peligros avisados";
  renderRouteHazards();
}

function endTrip() {
  stopWatch();
  closeCameraGuide();
  trip = undefined;
  routeHazards = [];
  lastPosition = undefined;
  closeHazardForm();
  if (mapReady) {
    map.getSource("me").setData({ type: "FeatureCollection", features: [] });
    loadHazards();
  }
  updateMapMode();
}

function finishTrip() {
  if (!trip) return;
  lastSurveyTrip = { ...trip, destinationInfo: destination };
  endTrip();
  if (canSpeak) window.speechSynthesis.cancel();
  const profileName = rovalia.PERFILES[lastSurveyTrip.perfil] || lastSurveyTrip.perfil;
  byId("survey-trip").textContent = lastSurveyTrip.originName + " → " + lastSurveyTrip.destinationName
    + " · " + meters.format(lastSurveyTrip.largo_m) + " m · " + profileName + ".";
  byId("survey").reset();
  byId("survey").hidden = false;
  byId("survey-next").hidden = true;
  byId("survey-status").textContent = "";
  showView("encuesta");
  byId("encuesta").scrollIntoView({ block: "start" });
}

function runNearestPause(statusId) {
  return startTrip(statusId, async signal => {
    let origin;
    try {
      origin = { name: "Mi ubicación", position: lastPosition || await geolocate() };
    } catch {
      origin = { name: "Centro del mapa", position: currentCenter() };
    }
    const { safepoint, ruta } = await rovalia.safepointCercano(origin.position, signal);
    const name = safepoint.nombre || typeNames[safepoint.tipo] || "Lugar de pausa";
    destination = { kind: "pausa", name, position: [safepoint.lon, safepoint.lat], detail: typeNames[safepoint.tipo] || "Lugar de pausa" };
    selectedPlace = undefined;
    updatePlaceButtons();
    return {
      ...ruta, safepoints: [safepoint, ...ruta.safepoints.filter(place => place.id !== safepoint.id)],
      origin: origin.position, destination: destination.position, originName: origin.name, destinationName: name
    };
  });
}

function openHazardForm() {
  byId("hazard-form").hidden = false;
  byId("hazard-open").setAttribute("aria-expanded", "true");
  byId("hazard-status").textContent = "";
  byId("hazard-where").textContent = lastPosition
    ? "Se marca donde estás ahora. Si el peligro está en otro punto, tócalo en el mapa."
    : "Toca el mapa en el lugar del peligro. Si no lo marcas, Aúna intentará usar tu ubicación.";
  updateMapMode();
  byId("hazard-form").querySelector(".hazard-types button").focus();
}

function closeHazardForm() {
  byId("hazard-form").hidden = true;
  byId("hazard-open").setAttribute("aria-expanded", "false");
  hazardPoint = undefined;
  hazardMarker?.remove();
}

function setHazardPoint(position) {
  hazardPoint = position;
  hazardMarker ??= new maplibregl.Marker({ element: markerElement("map-point hazard-point") });
  hazardMarker.setLngLat(position).addTo(map);
  byId("hazard-where").textContent = "Peligro marcado en el mapa. Puedes tocar otro punto para corregirlo.";
}

function bindTrip() {
  const profileSelect = byId("trip-profile");
  profileSelect.replaceChildren(...Object.entries(rovalia.PERFILES).map(([value, text]) => new Option(text, value)));
  profileSelect.addEventListener("change", () => {
    profileSelect.dataset.touched = "1";
    updateTripSummary();
  });
  byId("trip-origin").addEventListener("change", updateTripSummary);
  byId("trip-mode").addEventListener("change", updateTripSummary);
  byId("trip-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!destination) return;
    const profileValue = profileSelect.value;
    const withTransit = byId("trip-mode").value === "transporte";
    const target = destination;
    startTrip("trip-status", async signal => {
      let origin;
      try {
        origin = await resolveOrigin(byId("trip-origin").value);
      } catch (error) {
        // Sin ubicación: se abren las opciones para elegir una estación o tocar el mapa.
        byId("trip-options").open = true;
        throw error;
      }
      if (distanciaMetros(origin.position, target.position) < ARRIVAL_M) throw new Error("Ya estás en el destino o muy cerca de él.");
      const [result, reference] = await Promise.all([
        (withTransit ? rovalia.rutaTransporte : rovalia.ruta)(origin.position, target.position, profileValue, signal),
        // Referencia gris: el camino directo a pie (con transporte, aunque el perfil sea el normal).
        profileValue === "normal" && !withTransit ? null : rovalia.ruta(origin.position, target.position, "normal", signal).catch(() => null)
      ]);
      return {
        ...result, reference, origin: origin.position, destination: target.position,
        originName: origin.name, destinationName: target.name
      };
    });
  });
  byId("nearest-pause").addEventListener("click", () => runNearestPause("guide-status"));
  byId("help-pause").addEventListener("click", () => {
    byId("help-dialog").close();
    showView(trip ? "guia" : "mapa");
    runNearestPause(trip ? "guide-status" : "place-status");
  });
  byId("guide-finish").addEventListener("click", finishTrip);
  byId("hazard-open").addEventListener("click", () => {
    if (byId("hazard-form").hidden) openHazardForm();
    else closeHazardForm();
  });
  byId("hazard-cancel").addEventListener("click", () => {
    closeHazardForm();
    byId("hazard-open").focus();
  });
  byId("hazard-form").addEventListener("submit", async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const type = event.submitter?.value;
    if (!type) {
      byId("hazard-status").textContent = mensajeDeError("peligro_invalido");
      return;
    }
    const typeButtons = [...formElement.querySelectorAll(".hazard-types button")];
    for (const button of typeButtons) button.disabled = true;
    byId("hazard-status").textContent = "Enviando el aviso.";
    try {
      const position = hazardPoint || lastPosition || await geolocate().catch(() => {
        throw new Error("No se pudo obtener tu ubicación. Toca el mapa en el lugar del peligro y vuelve a enviar.");
      });
      await rovalia.avisarPeligro(position, type, String(form.get("descripcion") || ""));
      formElement.reset();
      byId("hazard-status").textContent = "";
      closeHazardForm();
      byId("guide-status").textContent = "Aviso enviado. Gracias: otras personas lo verán en el mapa.";
      byId("hazard-open").focus();
      loadRouteHazards();
    } catch (error) {
      byId("hazard-status").textContent = errorText(error);
    } finally {
      for (const button of typeButtons) button.disabled = false;
    }
  });
}

function bindSurvey() {
  byId("survey").addEventListener("submit", async event => {
    event.preventDefault();
    if (!lastSurveyTrip) return;
    const form = new FormData(event.currentTarget);
    const noise = Number(form.get("ruido"));
    const survey = {
      perfil: lastSurveyTrip.perfil, origen: lastSurveyTrip.origin, destino: lastSurveyTrip.destination,
      destino_clave: lastSurveyTrip.destinationInfo?.clave || null, largo_m: lastSurveyTrip.largo_m,
      llego: form.get("llego"), valoracion: Number(form.get("valoracion")), accesible: form.get("accesible") || null,
      ruido: noise >= 1 && noise <= 3 ? noise : null, comentario: String(form.get("comentario") || "").trim() || null
    };
    if (!survey.llego || !survey.valoracion) {
      byId("survey-status").textContent = "Responde si llegaste y qué nota le das al trayecto.";
      return;
    }
    byId("survey-submit").disabled = true;
    byId("survey-status").textContent = "Guardando tu valoración.";
    try {
      await rovalia.valorarTrayecto(survey);
      byId("survey").hidden = true;
      byId("survey-next").hidden = false;
      const info = lastSurveyTrip.destinationInfo;
      byId("survey-rate-place").hidden = !(info?.kind === "lugar" && !unrated.has(info.feature.properties.tipo));
      byId("survey-trip").textContent = "Gracias. Tu valoración quedó guardada y ayuda a mejorar los trayectos de Aúna.";
      byId("survey-status").textContent = "";
      byId("survey-next").querySelector("button:not([hidden])").focus();
    } catch (error) {
      byId("survey-status").textContent = errorText(error);
    } finally {
      byId("survey-submit").disabled = false;
    }
  });
  byId("survey-skip").addEventListener("click", () => {
    lastSurveyTrip = undefined;
    showView("mapa");
  });
  byId("survey-rate-place").addEventListener("click", () => {
    destination = lastSurveyTrip.destinationInfo;
    selectedPlace = destination.feature;
    showView("lugar");
    byId("rate-panel").open = true;
    byId("rate-panel").scrollIntoView({ block: "start" });
  });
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
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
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
      formElement.reset();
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
    item.textContent = "Aúna no encontró lugares de pausa junto a este trayecto.";
    list.append(item);
  }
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
  byId("profile-guardian-consent").addEventListener("change", () => updateGuardianFields("profile"));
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

// ---------- Mapa ----------

/** Trayecto de muestra compartido con el tutor (solo en la vista del tutor). */
function updateRoute() {
  if (!mapReady) return;
  const sharedPath = currentView === "tutores" && guardianJourney && samplePlaces[guardianJourney.place].path;
  const features = sharedPath ? [
    { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: sharedPath } },
    { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: sharedPath[guardianJourney.step] } }
  ] : [];
  map.getSource("route").setData({ type: "FeatureCollection", features });
}

function updateMapMode() {
  const tracking = currentView === "tutores";
  const guiding = currentView === "guia" && trip;
  byId("map-note").textContent = guiding
    ? byId("hazard-form").hidden
      ? "Tu trayecto · verde: lugares de pausa · naranja: peligros avisados · gris: camino directo"
      : "Toca el mapa en el lugar del peligro"
    : tracking ? "Seguimiento simulado · sin ubicación en vivo"
    : currentView === "lugar" ? "Toca el mapa para marcar desde dónde sales"
    : (MODO_UDD ? "Campus UDD" : "Providencia y Las Condes") + " · verde: lugares de pausa · granate: acceso informado · naranja: peligros";
  byId("map").setAttribute("aria-label", tracking ? "Mapa del trayecto compartido de prueba" : "Mapa de Santiago");
  updateRoutePreview();
  if (!mapReady) return;
  const showPlaces = !tracking && !guiding ? "visible" : "none";
  for (const layer of ["places-dots", "selected-place"]) map.setLayoutProperty(layer, "visibility", showPlaces);
  map.setLayoutProperty("hazards-dots", "visibility", tracking ? "none" : "visible");
  if (originMarker) originMarker.getElement().hidden = currentView !== "lugar";
  updateRoute();
  const features = guiding ? [
    ...(trip.reference?.geojson.features || []).map(feature => ({ ...feature, properties: { reference: true } })),
    ...trip.geojson.features.map(feature => ({
      ...feature,
      properties: { reference: false, modo: feature.properties?.modo || "a_pie", color: feature.properties?.color || "#146283" }
    })),
    ...trip.safepoints.map(place => ({ type: "Feature", properties: { kind: "pause" }, geometry: { type: "Point", coordinates: [place.lon, place.lat] } })),
    { type: "Feature", properties: { kind: "end", label: "A" }, geometry: { type: "Point", coordinates: trip.origin } },
    { type: "Feature", properties: { kind: "end", label: "B" }, geometry: { type: "Point", coordinates: trip.destination } }
  ] : [];
  map.getSource("backend-route").setData({ type: "FeatureCollection", features });
}

function updateRoutePreview() {
  const unavailable = !mapReady || mapBaseFailed;
  const hasPreview = unavailable && currentView === "guia" && trip && drawRoutePreview(byId("route-preview-canvas"), trip);
  if (hasPreview) {
    byId("route-preview-canvas").setAttribute("aria-label", "Ruta desde " + trip.originName + " hasta " + trip.destinationName);
    byId("route-preview-caption").textContent = "Trayecto de Aúna sin mapa base. A: " + trip.originName
      + " · B: " + trip.destinationName + " · Puntos verdes: lugares de pausa.";
  }
  let hasPlaces = false;
  if (unavailable && ["mapa", "lugar"].includes(currentView)) {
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
  } else if (currentView === "guia" && trip) {
    focusTrip();
  } else {
    map.jumpTo({ center: destination ? destination.position : mapCenter, zoom: MODO_UDD ? 16.6 : 15.1 });
  }
}

function hazardPopup(feature, lngLat) {
  const props = feature.properties;
  const content = document.createElement("div");
  content.className = "hazard-popup";
  const text = document.createElement("p");
  text.textContent = describirPeligro(props);
  content.append(text);
  if (props.propio === true || props.propio === "true") {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Ya no está: quitar mi aviso";
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await rovalia.quitarPeligro(Number(props.id));
        popup.remove();
        routeHazards = routeHazards.filter(hazard => hazard.properties.id !== Number(props.id));
        updateGuideHazards();
        loadHazards();
      } catch (error) {
        text.textContent = errorText(error);
        remove.disabled = false;
      }
    });
    content.append(remove);
  }
  const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(lngLat).setDOMContent(content).addTo(map);
}

function initMap() {
  try {
    map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: mapCenter,
      zoom: 15,
      cooperativeGestures: true,
      ...opcionesMapaUdd()
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("error", event => {
      if (!mapReady) markMapUnavailable();
      else console.warn(event.error);
    });
    map.on("load", () => {
      const empty = { type: "FeatureCollection", features: [] };
      for (const source of ["route", "backend-route", "places", "selected-place", "barriers", "hazards", "me"]) {
        map.addSource(source, { type: "geojson", data: empty });
      }
      agregarMascaraUdd(map);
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
        // A pie en azul; en Metro o micro, con el color de la línea y más grueso.
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#146283"],
          "line-width": ["case", ["==", ["get", "modo"], "a_pie"], 6, 8]
        }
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
      map.addLayer({
        id: "hazards-dots", type: "circle", source: "hazards",
        paint: { "circle-radius": 8, "circle-color": hazardColor, "circle-stroke-color": "#1f1a14", "circle-stroke-width": 2 }
      });
      map.addLayer({
        id: "me-halo", type: "circle", source: "me",
        paint: { "circle-radius": 16, "circle-color": "#146283", "circle-opacity": .18 }
      });
      map.addLayer({
        id: "me-dot", type: "circle", source: "me",
        paint: { "circle-radius": 7, "circle-color": "#146283", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 }
      });
      map.on("click", event => {
        const [hazard] = map.queryRenderedFeatures(event.point, { layers: ["hazards-dots"] });
        if (currentView === "guia" && !byId("hazard-form").hidden) {
          setHazardPoint([event.lngLat.lng, event.lngLat.lat]);
          return;
        }
        if (hazard) {
          hazardPopup(hazard, event.lngLat);
          return;
        }
        if (currentView === "lugar") {
          setOriginPoint([event.lngLat.lng, event.lngLat.lat]);
          return;
        }
        if (currentView !== "mapa") return;
        const [dot] = map.queryRenderedFeatures(event.point, { layers: ["places-dots"] });
        const feature = dot && placesInView.find(item => item.properties.clave === dot.properties.clave);
        if (feature) choosePlace(feature);
        else choosePoint([event.lngLat.lng, event.lngLat.lat]);
      });
      for (const layer of ["places-dots", "hazards-dots"]) {
        map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
      }
      let moveTimer;
      map.on("moveend", () => {
        clearTimeout(moveTimer);
        moveTimer = setTimeout(() => {
          if (!mapViews.has(currentView)) return;
          loadPlaces();
          loadBarriers();
          loadHazards();
        }, 350);
      });
      mapReady = true;
      map.getSource("places").setData({ type: "FeatureCollection", features: placesInView });
      updateMapMode();
      updatePlaces();
      loadPlaces();
      loadHazards();
      if (currentView === "tutores" || (currentView === "guia" && trip)) focusMapMode();
    });
  } catch {
    markMapUnavailable();
  }
}

// ---------- Navegación, perfil y apoyo ----------

function bindNavigation() {
  for (const button of tabButtons) {
    button.addEventListener("click", () => {
      // "Ir a un lugar" vuelve a la guía si hay un trayecto en curso.
      showView(button.dataset.view === "mapa" && trip ? "guia" : button.dataset.view);
    });
  }
  const helpDialog = byId("help-dialog");
  byId("help-trigger").addEventListener("click", openHelp);
  for (const button of helpDialog.querySelectorAll("[data-help-view]")) {
    button.addEventListener("click", () => {
      const view = button.dataset.helpView;
      helpDialog.close();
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

function bindSearch() {
  byId("search").addEventListener("input", () => {
    updatePlaces();
    addressRequest?.abort();
    byId("address-results").hidden = true;
    byId("address-status").textContent = "";
  });
  byId("search-form").addEventListener("submit", event => {
    event.preventDefault();
    updatePlaces();
    searchAddresses();
  });
  byId("show-barriers").addEventListener("change", loadBarriers);
  document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(option => option.setAttribute("aria-pressed", option === button));
    updatePlaces();
  }));
}

function updateOrientationShortcut() {
  const shortcut = byId("orientation-shortcut");
  shortcut.hidden = !profile.startWithOrientation;
  shortcut.classList.toggle("orientation-priority", Boolean(profile.startWithOrientation));
}

function bindProfile() {
  byId("contact-add").addEventListener("click", () => {
    addContactRow();
    const rows = byId("contacts-list").children;
    rows[rows.length - 1]?.querySelector("input").focus();
  });
  byId("profile").addEventListener("submit", async event => {
    event.preventDefault();
    const { contactos, error } = validarContactos(readContacts());
    if (error) {
      byId("status").textContent = error;
      return;
    }
    const nextProfile = { ...normalizeProfile(Object.fromEntries(new FormData(event.currentTarget))), contacts: contactos };
    if (!nextProfile.alias || !nextProfile.needs) {
      byId("status").textContent = "Para tu carnet, escribe tu nombre o alias y qué necesitas.";
      return;
    }
    if (nextProfile.guardianConsent && !nextProfile.guardianName) {
      byId("status").textContent = "Indica el nombre o alias de la persona a quien das permiso.";
      return;
    }
    if (profile.guardianName !== nextProfile.guardianName || !nextProfile.guardianConsent) clearGuardianSession();
    const enableOrientation = nextProfile.startWithOrientation && !profile.startWithOrientation;
    const wasEmpty = !profile.alias;
    profile = nextProfile;
    delete byId("trip-profile").dataset.touched;
    renderContacts(profile.contacts);
    const remember = byId("remember-profile").checked;
    byId("save-profile").disabled = true;
    if (remember) byId("status").textContent = "Guardando tu perfil.";
    const stored = remember || hasSavedProfile ? await writeSavedProfile(remember ? profile : null) : "session";
    byId("save-profile").disabled = false;
    updateStorageControls();
    byId("card-share-condition").checked = true;
    updateOrientationShortcut();
    if (enableOrientation) {
      showView("orientacion");
      byId("orientacion").scrollIntoView({ block: "start" });
    } else if (wasEmpty) {
      byId("open-card").focus();
    }
    byId("status").textContent = {
      online: remember ? "Perfil guardado en Aúna. Solo tú puedes leerlo." : "Perfil guardado durante esta sesión. Se borró la copia guardada.",
      local: "No se pudo guardar en línea: el perfil quedó guardado en este navegador.",
      session: "Perfil guardado durante esta sesión.",
      false: "Perfil actualizado para esta sesión. No se pudo guardar una copia."
    }[stored];
  });
}

bindGuardian();
bindNavigation();
bindSearch();
bindTrip();
bindSurvey();
bindCameraGuide();
bindRating();
bindProfile();
assistance.bind();
renderContacts([]);
loadPlaces();
openApp();
bindSavedProfile();
