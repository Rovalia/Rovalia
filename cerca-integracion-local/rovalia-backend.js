"use strict";

const rovaliaBackend = (() => {
  const routeEndpoint = "https://kfysmokfvcqryupexher.supabase.co/rest/v1/rpc/ruta";
  const profiles = new Set(["normal", "silla", "ciego", "neuro", "mayor"]);
  const routeErrors = {
    fuera_de_area: "Uno de los puntos está fuera de la cobertura de Rovalia.",
    muy_lejos: "El origen y el destino superan la distancia que admite Rovalia.",
    sin_ruta: "Rovalia no encontró un trayecto para este perfil.",
    perfil_invalido: "El perfil seleccionado no está disponible en el backend."
  };

  function publicKeyHeaders(value) {
    const key = value.trim();
    if (!key) throw new Error("Ingresa la clave pública de Supabase para conectar con Rovalia.");
    if (/^sb_publishable_[\w-]+$/.test(key)) return { apikey: key };
    if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
      try {
        const payload = key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        if (JSON.parse(atob(payload)).role === "anon") {
          return { apikey: key, Authorization: "Bearer " + key };
        }
      } catch {
        // La clave se valida antes de enviarla.
      }
    }
    throw new Error("Usa una clave publicable o una clave anon de Supabase.");
  }

  async function route({ origin, destination, profile, key, signal }) {
    if (!profiles.has(profile)) throw new Error(routeErrors.perfil_invalido);
    const [o_lon, o_lat] = origin.position;
    const [d_lon, d_lat] = destination.position;
    if (o_lon === d_lon && o_lat === d_lat) throw new Error("Elige un origen y un destino distintos.");
    const headers = publicKeyHeaders(key);
    let response;
    try {
      response = await fetch(routeEndpoint, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ o_lat, o_lon, d_lat, d_lon, perfil: profile }),
        signal
      });
    } catch {
      if (signal.aborted) throw new Error("La consulta se canceló o tardó demasiado.");
      throw new Error("No se pudo conectar con Supabase. Comprueba la conexión e inténtalo de nuevo.");
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error("Supabase rechazó la clave o el acceso a la función ruta.");
    }
    if (response.status === 404) throw new Error("La función ruta no está publicada en este proyecto.");
    const result = await response.json().catch(() => null);
    const code = result?.error || result?.message;
    if (Object.hasOwn(routeErrors, code)) throw new Error(routeErrors[code]);
    if (!response.ok || code || result?.geojson?.type !== "FeatureCollection"
      || !Array.isArray(result.geojson.features)) {
      throw new Error("Rovalia devolvió una respuesta de ruta que Cerca no puede mostrar.");
    }

    const features = result.geojson.features.filter(feature =>
      feature?.geometry?.type === "LineString"
      && Array.isArray(feature.geometry.coordinates)
      && feature.geometry.coordinates.length >= 2
      && feature.geometry.coordinates.every(point =>
        Array.isArray(point) && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180
        && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90)
    );
    if (features.length !== result.geojson.features.length) {
      throw new Error("El recorrido contiene tramos con coordenadas inválidas.");
    }

    const pauses = (Array.isArray(result.safepoints) ? result.safepoints : []).filter(place =>
      Number.isFinite(place?.lat) && Math.abs(place.lat) <= 90
      && Number.isFinite(place.lon) && Math.abs(place.lon) <= 180
    );
    return {
      ...result,
      geojson: { type: "FeatureCollection", features },
      safepoints: pauses,
      origin: origin.position,
      destination: destination.position,
      originName: origin.name,
      destinationName: destination.name
    };
  }

  return { route };
})();
