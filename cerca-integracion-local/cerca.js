"use strict";

const routeColor = "#235660";
const profileStorageKey = "cerca.support-profile.v1";
const profileFields = { alias: 50, condition: 100, communication: 80, needs: 300, avoid: 200, directAlertLocation: 100, guardianName: 50 };

const start = [-70.64454, -33.43675];
const crossing = [-70.64455, -33.43579];
const samplePlaces = [
  {
    name: "Parque Forestal",
    type: "quiet",
    label: "Pausa al aire libre",
    path: [start, crossing, [-70.64395, -33.43569], [-70.64355, -33.43555]],
    steps: "Sal del entorno de Metro Bellas Artes por Mosqueto hacia el norte. Sigue hacia el sector del parque."
  },
  {
    name: "Sector Museo de Bellas Artes",
    type: "access",
    label: "Referencia para encontrarse",
    path: [start, crossing, [-70.64408, -33.43588]],
    steps: "Desde Metro Bellas Artes, avanza hacia el norte por Mosqueto hasta el entorno del museo."
  },
  {
    name: "Plaza Mulato Gil de Castro",
    type: "quiet",
    label: "Pausa en el barrio",
    path: [start, [-70.64453, -33.43705], [-70.64231, -33.43731], [-70.64171, -33.43783]],
    steps: "Desde el entorno del metro, sigue hacia el este por Merced. Continúa hacia el sector de calle Lastarria."
  }
];
const places = [...samplePlaces, ...documentedPlaces];
const backendPoints = [
  { name: "Metro Tobalaba", position: [-70.60165, -33.41812] },
  { name: "Hospital del Salvador", position: [-70.62487, -33.43402] },
  ...documentedPlaces
];
const browseOrder = [...documentedPlaces.map((_, index) => index + samplePlaces.length), ...samplePlaces.keys()];
const placePosition = place => place.position || place.path.at(-1);
const placeNumber = index => index - samplePlaces.length + 1;

const volunteers = [
  { name: "Daniela", area: "Bellas Artes", position: [-70.64528, -33.43624], support: "Puede comunicarse por texto y acompañarte a un lugar de pausa." },
  { name: "Simón", area: "Lastarria", position: [-70.64106, -33.43853], support: "Puede ayudarte a ubicar una salida o un punto de encuentro." },
  { name: "Camila", area: "Parque Forestal", position: [-70.64098, -33.43520], support: "Puede ofrecer acompañamiento y comunicarse en lengua de señas chilena." }
];

const byId = id => document.getElementById(id);
const screens = [...document.querySelectorAll(".sidebar > section")];
const tabButtons = [...document.querySelectorAll("[data-view]")];
let selected = samplePlaces.length;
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
const observations = new Map();
const markers = [];
const volunteerMarkers = [];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const normalize = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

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
  if (view === "lugar") updatePlaceDetail();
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

function readSavedProfile() {
  try {
    const saved = normalizeProfile(JSON.parse(window.localStorage.getItem(profileStorageKey)));
    if (!saved.guardianName) saved.guardianConsent = false;
    return saved.alias && saved.needs ? saved : null;
  } catch {
    return null;
  }
}

function writeSavedProfile(nextProfile) {
  try {
    if (nextProfile) {
      window.localStorage.setItem(profileStorageKey, JSON.stringify(nextProfile));
    } else {
      window.localStorage.removeItem(profileStorageKey);
    }
    hasSavedProfile = Boolean(nextProfile);
    return true;
  } catch {
    return false;
  }
}

function updateStorageControls() {
  byId("remember-profile").checked = hasSavedProfile;
  byId("delete-profile-panel").hidden = !hasSavedProfile;
  byId("profile-storage-state").textContent = hasSavedProfile
    ? "Hay una copia de tu ficha guardada en este navegador."
    : "La ficha se conserva solo mientras esta página esté abierta.";
}

function bindSavedProfile() {
  let savedProfile = readSavedProfile();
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

  byId("delete-returning-profile").addEventListener("click", () => {
    if (!writeSavedProfile(null)) {
      byId("returning-status").textContent = "No se pudo borrar la ficha guardada en este navegador.";
      return;
    }
    savedProfile = null;
    updateStorageControls();
    byId("returning").hidden = true;
    byId("registro").hidden = false;
    byId("registration-status").textContent = "Ficha guardada borrada.";
    byId("registration-form").elements.namedItem("alias").focus();
  });

  byId("delete-profile").addEventListener("click", () => {
    if (!writeSavedProfile(null)) {
      byId("status").textContent = "No se pudo borrar la ficha guardada en este navegador.";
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
    window.QrCreator.render({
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

function updatePlaceDetail() {
  const place = places[selected];
  byId("place-title").textContent = place.name;
  byId("place-description").textContent = place.label;
  const observation = observations.get(selected);
  byId("place-observation").textContent = observation ? "Observación de prueba · " + observation : "Sin observaciones de prueba para este lugar.";
  byId("place-address").textContent = place.address ? place.address + " · " + place.area : "Ubicación de muestra.";
  byId("place-notes").textContent = place.detail || "";
  byId("place-pending").textContent = place.pending || "Ruido y accesibilidad por verificar.";
  byId("place-links").hidden = !place.source;
  byId("place-sample-route").hidden = !place.path;
  byId("place-backend-route").hidden = !place.source;
  if (place.source) {
    byId("place-source").href = place.source;
    byId("place-extra-source").hidden = !place.extraSource;
    if (place.extraSource) byId("place-extra-source").href = place.extraSource;
    const [lon, lat] = place.position;
    byId("place-location").href = place.location || "https://www.openstreetmap.org/?mlat=" + lat + "&mlon=" + lon + "#map=17/" + lat + "/" + lon;
    byId("place-phone").hidden = !place.phone;
    if (place.phone) byId("place-phone").href = "tel:" + place.phone;
  }
}

function updateQuietList() {
  byId("quiet-list").replaceChildren();
  browseOrder.forEach(index => {
    const place = places[index];
    const observation = observations.get(index);
    if (place.type !== "quiet" && !observation) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-place";
    const title = document.createElement("strong");
    title.textContent = (place.source ? placeNumber(index) + " · " : "") + place.name;
    const detail = document.createElement("small");
    detail.textContent = observation || place.label;
    button.append(title, detail);
    button.addEventListener("click", () => choosePlace(index, "lugar"));
    byId("quiet-list").append(button);
  });
}

function matchesPlace(index, query) {
  const place = places[index];
  const observation = observations.get(index);
  if (filter === "quiet" && place.type !== "quiet" && !observation) return false;
  if (filter === "access" && (place.type !== "access" || !place.source)) return false;
  return normalize([place.name, place.area, place.address, place.label, place.detail].filter(Boolean).join(" ")).includes(query);
}

function updatePlaces() {
  byId("places").replaceChildren();
  const query = normalize(byId("search").value);
  let count = 0;
  browseOrder.forEach(index => {
    const place = places[index];
    const observation = observations.get(index);
    const visible = matchesPlace(index, query);
    const symbol = place.source ? String(placeNumber(index)) : place.type === "quiet" || observation ? "P" : "A";
    if (markers[index]) {
      const marker = markers[index].getElement();
      marker.hidden = !visible || ["red", "tutores"].includes(currentView);
      marker.textContent = symbol;
      marker.setAttribute("aria-label", place.name + ", " + (observation ? "pausa reportada en la demostración" : place.label));
    }
    if (!visible) return;
    count++;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "place";
    button.dataset.place = index;
    button.innerHTML = '<span class="place-icon" aria-hidden="true"></span><strong></strong><small></small>';
    button.children[0].textContent = symbol;
    button.children[1].textContent = place.name;
    button.children[2].textContent = observation ? "Pausa reportada · " + observation
      : (place.area || "Lugar de muestra") + " · " + place.label;
    button.addEventListener("click", () => choosePlace(index, "lugar"));
    byId("places").append(button);
  });
  byId("place-status").textContent = count === 0 ? "No hay lugares para esta búsqueda. Prueba otro filtro o nombre." : "";
  updatePlaceButtons();
  updateRoutePreview();
}

function updatePlaceButtons() {
  document.querySelectorAll("[data-place]").forEach(button => {
    button.setAttribute("aria-pressed", Number(button.dataset.place) === selected);
  });
}

function choosePlace(index, view) {
  selected = index;
  routeVisible = false;
  if (view) showView(view);
  if (places[index].path) {
    sampleSelected = index;
    byId("route-destination").value = String(index);
  }
  updatePlaceButtons();
  updateRoute();
  if (mapReady) map.easeTo({ center: placePosition(places[index]), zoom: 15.2, duration: reducedMotion.matches ? 0 : 350 });
}

function updateRoute() {
  const place = samplePlaces[sampleSelected];

  byId("route").textContent = "Metro Bellas Artes → " + place.name + ".";
  byId("route-steps").textContent = place.steps;
  byId("draw").setAttribute("aria-pressed", routeVisible);
  byId("draw").textContent = routeVisible ? "Ocultar recorrido" : "Trazar recorrido";
  if (!mapReady) return;
  const sharedPath = guardianJourney && places[guardianJourney.place].path;
  const path = currentView === "tutores" ? sharedPath : routeVisible && currentView !== "red" ? place.path : null;
  const route = {
    type: "Feature",
    properties: {},
    geometry: { type: "LineString", coordinates: path }
  };
  const features = path ? [route] : [];
  if (currentView === "tutores" && sharedPath) {
    features.push({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: sharedPath[guardianJourney.step] }
    });
  }
  map.getSource("route").setData({
    type: "FeatureCollection",
    features
  });
}

function updateMapMode() {
  const network = currentView === "red";
  const tracking = currentView === "tutores";
  const liveRoute = currentView === "rutas" && backendRoute;
  byId("map-note").textContent = liveRoute ? "Ruta calculada por Rovalia · puntos verdes: lugares de pausa" : tracking ? "Seguimiento simulado · sin ubicación en vivo" : network
    ? "Sectores de voluntariado · demostración"
    : "Santiago · los marcadores numerados tienen fuente municipal";
  byId("map").setAttribute("aria-label", tracking ? "Mapa del trayecto compartido de prueba" : network ? "Mapa de voluntariado de ejemplo" : "Mapa de Santiago");
  updateRoutePreview();
  if (!mapReady) return;
  volunteerMarkers.forEach(marker => { marker.getElement().hidden = !network; });
  updatePlaces();
  updateRoute();
  const features = liveRoute ? [...backendRoute.geojson.features, ...backendRoute.safepoints.map(place => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates: [place.lon, place.lat] }
  }))] : [];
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
    const query = normalize(byId("search").value);
    const points = browseOrder.filter(index => {
      const place = places[index];
      if (!place.source) return false;
      if (currentView === "lugar") return index === selected;
      if (currentView === "pausas") return place.type === "quiet" || observations.has(index);
      return matchesPlace(index, query);
    }).map(index => ({ position: places[index].position, number: placeNumber(index), access: places[index].type === "access" }));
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

function focusBackendRoute() {
  const bounds = new maplibregl.LngLatBounds();
  for (const feature of backendRoute.geojson.features) {
    for (const coordinate of feature.geometry.coordinates) bounds.extend(coordinate);
  }
  if (!bounds.isEmpty()) {
    map.fitBounds(bounds, { padding: 60, maxZoom: 17, duration: reducedMotion.matches ? 0 : 450 });
  }
}

function renderBackendRoute(result) {
  const distance = Number.isFinite(result.largo_m)
    ? new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 }).format(result.largo_m) + " m."
    : "Distancia sin informar.";
  byId("backend-route-summary").textContent = result.originName + " → " + result.destinationName + " · " + distance;
  const coverage = ["tramos_desconocidos", "tramos_probables"]
    .filter(field => Number.isFinite(result[field]))
    .map(field => result[field] + (field === "tramos_desconocidos" ? " tramos sin datos de accesibilidad" : " tramos con accesibilidad probable"));
  byId("backend-route-coverage").textContent = coverage.length
    ? coverage.join(" · ") + ". Accesibilidad por confirmar. Ruido y aglomeración se basan en estimaciones."
    : "Ruido y aglomeración se basan en estimaciones.";
  const list = byId("backend-safepoints");
  list.replaceChildren();
  for (const place of result.safepoints) {
    const item = document.createElement("li");
    item.textContent = (place.nombre || "Lugar sin nombre") + (place.tipo ? " · " + place.tipo : "");
    list.append(item);
  }
  if (!result.safepoints.length) {
    const item = document.createElement("li");
    item.textContent = "Rovalia no informó lugares de pausa para esta ruta.";
    list.append(item);
  }
  byId("backend-route-result").hidden = false;
}

function clearBackendRoute() {
  backendRequest?.abort();
  backendRequest = undefined;
  backendRoute = undefined;
  byId("backend-submit").disabled = false;
  byId("backend-route-result").hidden = true;
  byId("backend-route-status").textContent = "";
  updateMapMode();
}

function bindBackendRoutes() {
  const origin = byId("backend-origin");
  const destination = byId("backend-destination");
  backendPoints.forEach((point, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = point.name;
    origin.append(option);
    destination.append(option.cloneNode(true));
  });
  origin.value = "0";
  destination.value = "1";
  origin.addEventListener("change", clearBackendRoute);
  destination.addEventListener("change", clearBackendRoute);
  byId("place-backend-route").addEventListener("click", () => {
    destination.value = String(backendPoints.indexOf(places[selected]));
    routeVisible = false;
    clearBackendRoute();
    showView("rutas");
    byId("rutas").scrollIntoView({ block: "start" });
  });
  byId("backend-profile").addEventListener("change", clearBackendRoute);
  byId("backend-key").addEventListener("input", clearBackendRoute);
  byId("backend-route-form").addEventListener("submit", async event => {
    event.preventDefault();
    routeVisible = false;
    clearBackendRoute();
    const request = new AbortController();
    backendRequest = request;
    byId("backend-submit").disabled = true;
    byId("backend-route-status").textContent = "Consultando el backend de Rovalia.";
    const timeout = setTimeout(() => request.abort(), 15000);
    try {
      const result = await rovaliaBackend.route({
        origin: backendPoints[Number(origin.value)],
        destination: backendPoints[Number(destination.value)],
        profile: byId("backend-profile").value,
        key: byId("backend-key").value,
        signal: request.signal
      });
      if (backendRequest !== request) return;
      backendRoute = result;
      renderBackendRoute(result);
      byId("backend-route-status").textContent = "Ruta recibida desde Supabase.";
      byId("backend-settings").open = false;
      if (currentView === "rutas") {
        updateMapMode();
        if (mapReady) focusBackendRoute();
      }
    } catch (error) {
      if (backendRequest !== request) return;
      byId("backend-route-status").textContent = error.message;
      if (!byId("backend-key").value.trim()) {
        byId("backend-settings").open = true;
      }
    } finally {
      clearTimeout(timeout);
      if (backendRequest === request) {
        backendRequest = undefined;
        byId("backend-submit").disabled = false;
      }
    }
  });
}

function focusMapMode() {
  if (currentView === "tutores" && guardianJourney) {
    const bounds = new maplibregl.LngLatBounds();
    places[guardianJourney.place].path.forEach(point => bounds.extend(point));
    map.fitBounds(bounds, { padding: 64, maxZoom: 16, duration: 0 });
  } else if (currentView === "red") {
    const bounds = new maplibregl.LngLatBounds();
    volunteers.forEach(volunteer => bounds.extend(volunteer.position));
    map.fitBounds(bounds, { padding: 64, maxZoom: 16, duration: 0 });
  } else {
    map.jumpTo({ center: placePosition(places[selected]), zoom: 15.1 });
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
  const place = guardianJourney ? places[guardianJourney.place] : samplePlaces[sampleSelected];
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
    const end = places[guardianJourney.place].path.length - 1;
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
    const place = places[guardianJourney.place];
    if (guardianJourney.step >= place.path.length - 1) return;
    notifyGuardian("Posible desorientación · Se simuló un desvío en el trayecto hacia " + place.name + ".");
    byId("guardian-message").textContent = "Aviso de posible desorientación visible en la vista de prueba.";
  });
  byId("guardian-lost").addEventListener("click", () => {
    if (!profile.guardianConsent) return;
    const location = guardianJourney
      ? " · Trayecto compartido hacia " + places[guardianJourney.place].name
      : " · Sin ubicación compartida";
    notifyGuardian("Desorientación · " + profile.alias + " pidió ayuda" + location + ".");
    byId("guardian-message").textContent = "Aviso de desorientación visible en la vista de prueba de " + profile.guardianName + ".";
  });
  byId("guardian-revoke").addEventListener("click", () => {
    if (!profile.guardianConsent) return;
    profile.guardianConsent = false;
    profile.guardianName = "";
    clearGuardianSession();
    byId("profile-guardian-consent").checked = false;
    byId("profile-guardian-name").value = "";
    updateGuardianFields("profile");
    let storageUpdated = true;
    if (hasSavedProfile) {
      const saved = readSavedProfile();
      storageUpdated = saved
        ? writeSavedProfile({ ...saved, guardianConsent: false, guardianName: "" })
        : writeSavedProfile(null);
      updateStorageControls();
    }
    showView("tutores");
    byId("status").textContent = storageUpdated
      ? "Permiso retirado. El recorrido y los avisos dejaron de compartirse."
      : "Permiso retirado durante esta sesión. No se pudo actualizar la copia guardada.";
  });
}

function initMap() {
  if (!window.maplibregl) {
    markMapUnavailable();
    return;
  }
  try {
    map = new maplibregl.Map({
      container: "map",
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-70.609, -33.425],
      zoom: 12.35,
      cooperativeGestures: true
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("error", markMapUnavailable);
    map.on("load", () => {
      map.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("backend-route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "route-outline",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#fffaf0", "line-width": 10 }
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": routeColor, "line-width": 5 }
      });
      map.addLayer({
        id: "shared-position",
        type: "circle",
        source: "route",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 9, "circle-color": "#843941", "circle-stroke-color": "#fffaf0", "circle-stroke-width": 3 }
      });
      map.addLayer({
        id: "backend-route-line",
        type: "line",
        source: "backend-route",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#146283", "line-width": 6 }
      });
      map.addLayer({
        id: "backend-safepoints",
        type: "circle",
        source: "backend-route",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 7, "circle-color": "#376948", "circle-stroke-color": "#fffaf0", "circle-stroke-width": 2 }
      });
      places.forEach((place, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = place.source ? "marker documented-marker " + place.type : "marker";
        button.dataset.place = index;
        button.textContent = place.type === "quiet" ? "P" : "A";
        button.setAttribute("aria-label", place.name + ", " + place.label);
        button.addEventListener("click", () => choosePlace(index, "lugar"));
        markers.push(new maplibregl.Marker({ element: button }).setLngLat(placePosition(place)).addTo(map));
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
      updateMapMode();
      updateVolunteerSelection();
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
  byId("route-destination").addEventListener("change", event => choosePlace(Number(event.currentTarget.value)));
  byId("search").addEventListener("input", updatePlaces);
  document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
    filter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(option => option.setAttribute("aria-pressed", option === button));
    const query = normalize(byId("search").value);
    const first = browseOrder.find(index => matchesPlace(index, query));
    if (first !== undefined && !matchesPlace(selected, query)) {
      choosePlace(first);
    }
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
  places.forEach((place, index) => {
    const option = document.createElement("option");
    option.value = index;
    option.textContent = place.name;
    byId("report-place").append(option);
    if (place.path) byId("route-destination").append(option.cloneNode(true));
  });
  byId("report").addEventListener("submit", event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const note = form.get("note").trim();
    if (!note) {
      byId("status").textContent = "Escribe una observación para agregarla al lugar.";
      return;
    }
    const index = Number(form.get("place"));
    observations.set(index, note);
    updatePlaces();
    updateQuietList();
    choosePlace(index, "lugar");
    event.currentTarget.reset();
    byId("status").textContent = "Observación de prueba agregada a " + places[index].name + ".";
  });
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

  byId("profile").addEventListener("submit", event => {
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
    const storageUpdated = remember || hasSavedProfile ? writeSavedProfile(remember ? profile : null) : true;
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
    if (!storageUpdated) {
      byId("status").textContent = "Ficha actualizada para esta sesión. El navegador no pudo actualizar la copia del dispositivo.";
    } else {
      byId("status").textContent = remember ? "Ficha guardada en este dispositivo." : "Ficha guardada durante esta sesión.";
    }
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
bindSavedProfile();
bindNavigation();
bindMapAndPlaces();
bindBackendRoutes();
bindSupport();
assistance.bind();
updatePlaces();
updateRoute();
updateQuietList();
renderVolunteerList();
refreshNetwork();
