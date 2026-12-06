import { describe, expect, it } from "vitest";
import {
  cajaParaCapas,
  describirPeligro,
  distanciaARuta,
  distanciaMetros,
  leerNominatim,
  mensajeDeApoyo,
  normalizarTelefono,
  validarContactos,
  describirDetecciones,
  describirEstadoMetro,
  describirProtocolo,
  describirResumen,
  ErrorRovalia,
  fichaAFila,
  filaAFicha,
  mensajeDeError,
  textoEtiqueta,
  validarRuta,
} from "../../src/cerca/textos";

const linea = (coords: number[][]) => ({ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} });

describe("validarRuta", () => {
  const base = {
    perfil: "silla",
    geojson: { type: "FeatureCollection", features: [linea([[-70.6, -33.4], [-70.61, -33.41]])] },
    largo_m: 120.4, costo: 130, ruido_medio: 0.3, tramos_desconocidos: 2,
    safepoints: [{ id: 1, nombre: "Plaza", tipo: "parque", lat: -33.4, lon: -70.6, protocolo: null, fuente_url: null },
                 { id: 2, nombre: "Malo", tipo: "parque", lat: 200, lon: -70.6 }],
  };

  it("acepta la respuesta de ruta y descarta safepoints con coordenadas inválidas", () => {
    const r = validarRuta(base);
    expect(r.largo_m).toBe(120.4);
    expect(r.geojson.features).toHaveLength(1);
    expect(r.safepoints.map(s => s.nombre)).toEqual(["Plaza"]);
  });

  it("convierte los errores del backend en ErrorRovalia con su código", () => {
    expect(() => validarRuta({ error: "fuera_de_area" })).toThrow(ErrorRovalia);
    try { validarRuta({ error: "muy_lejos" }); } catch (e) { expect((e as ErrorRovalia).codigo).toBe("muy_lejos"); }
  });

  it("rechaza tramos con coordenadas inválidas", () => {
    const malo = { ...base, geojson: { type: "FeatureCollection", features: [linea([[-70.6, -33.4], [500, 1]])] } };
    expect(() => validarRuta(malo)).toThrow(ErrorRovalia);
  });

  it("una ruta sin tramos (origen y destino en el mismo nodo) es válida", () => {
    expect(validarRuta({ ...base, geojson: { type: "FeatureCollection", features: [] } }).geojson.features).toEqual([]);
  });
});

describe("mensajeDeError", () => {
  it("tiene texto para los códigos del backend y uno genérico", () => {
    for (const c of ["fuera_de_area", "muy_lejos", "sin_ruta", "perfil_invalido", "sin_safepoint", "no_autenticado",
                     "sesion_no_disponible", "clave_desconocida"]) {
      expect(mensajeDeError(c)).not.toBe(mensajeDeError("otro"));
    }
  });
});

describe("describirProtocolo", () => {
  it("lista sala de calma, personal y hora silenciosa", () => {
    expect(describirProtocolo({ sala_calma: true, personal_capacitado: true,
      hora_silenciosa: { dias: "miércoles", desde: "10:30", hasta: "11:30" } }))
      .toEqual(["Sala de calma", "Personal capacitado", "Hora silenciosa: miércoles, de 10:30 a 11:30"]);
  });
  it("sin protocolo no dice nada", () => {
    expect(describirProtocolo(null)).toEqual([]);
    expect(describirProtocolo({ sala_calma: false })).toEqual([]);
  });
});

describe("describirResumen", () => {
  it("resume las calificaciones como en la spec", () => {
    const r = { n: 4, entrada_silla: { si: 3, no: 1, no_se: 0 }, bano_accesible: { si: 0, no: 0, no_se: 2 },
                protocolo_crisis: { si: 0, no: 0, no_se: 0 }, ruido_medio: 2.5, comentarios: [] };
    expect(describirResumen(r)).toEqual([
      "3 de 4 pudieron entrar en silla de ruedas.",
      "Ruido: alto (2,5 de 3).",
    ]);
  });
  it("sin calificaciones", () => {
    expect(describirResumen({ n: 0, entrada_silla: { si: 0, no: 0, no_se: 0 }, bano_accesible: { si: 0, no: 0, no_se: 0 },
      protocolo_crisis: { si: 0, no: 0, no_se: 0 }, ruido_medio: null, comentarios: [] }))
      .toEqual(["Nadie ha calificado este lugar todavía."]);
  });
});

describe("textoEtiqueta", () => {
  it("dice la etiqueta, el valor y la evidencia", () => {
    expect(textoEtiqueta({ etiqueta: "rampa", valor: "si", evidencia: "tiene una rampa por el costado" }))
      .toBe("Rampa: sí («tiene una rampa por el costado»)");
    expect(textoEtiqueta({ etiqueta: "entrada_con_escalon", valor: "no", evidencia: "entrada a nivel" }))
      .toBe("Entrada con escalón: no («entrada a nivel»)");
  });
});

describe("describirEstadoMetro", () => {
  it("cuenta ascensores fuera de servicio", () => {
    expect(describirEstadoMetro({ estacion: "TB", abierta: true, ascensores_fuera: 1, ascensores_total: 3 }))
      .toBe("Estación abierta. 1 de 3 ascensores fuera de servicio.");
    expect(describirEstadoMetro({ estacion: "TB", abierta: false, ascensores_fuera: null, ascensores_total: null }))
      .toBe("Estación cerrada. Sin dato de ascensores.");
    expect(describirEstadoMetro({ error: "sin_dato" })).toBe("Sin dato del estado de la estación.");
  });
});

describe("ficha", () => {
  const ficha = {
    alias: "Alex", condition: "", communication: "Por texto", needs: "Dame espacio.", avoid: "",
    directAlertLocation: "", guardianName: "", guardianConsent: false, directAlert: false, startWithOrientation: true,
    contacts: [{ nombre: "Ana", telefono: "+56 9 1234 5678", relacion: "Hermana" }, { nombre: "Sam", telefono: "226543162", relacion: "" }],
    routeProfile: "silla" as const,
  };
  it("va y vuelve de la fila de Supabase sin perder datos", () => {
    const fila = fichaAFila(ficha);
    expect(fila).toEqual({
      alias: "Alex", condicion: null, comunicacion: "Por texto", necesidades: "Dame espacio.", evitar: null,
      ubicacion_aviso: null, permiso_tutor: false, nombre_tutor: null, aviso_directo: false, abrir_orientacion: true,
      contactos: [{ nombre: "Ana", telefono: "+56 9 1234 5678", relacion: "Hermana" }, { nombre: "Sam", telefono: "226543162" }],
      perfil_ruta: "silla",
    });
    const deSupabase = { ...fila, usuario_id: "x", actualizado_en: "hoy" };
    expect(filaAFicha(deSupabase)).toEqual(ficha);
  });
  it("sin permiso no manda el nombre del tutor", () => {
    expect(fichaAFila({ ...ficha, guardianName: "Sam" }).nombre_tutor).toBeNull();
    expect(fichaAFila({ ...ficha, guardianName: "Sam", guardianConsent: true }).nombre_tutor).toBe("Sam");
  });
});

describe("contactos de emergencia", () => {
  it("descarta filas vacías y normaliza el teléfono", () => {
    expect(validarContactos([{ nombre: " Ana ", telefono: "+56 (9) 1234-5678" }, { nombre: "", telefono: "" }]))
      .toEqual({ contactos: [{ nombre: "Ana", telefono: "+56 9 1234 5678", relacion: "" }] });
  });
  it("avisa si falta el nombre o el teléfono no sirve", () => {
    expect(validarContactos([{ nombre: "", telefono: "12345" }]).error).toMatch(/nombre/);
    expect(validarContactos([{ nombre: "Ana", telefono: "llámame" }]).error).toMatch(/Ana/);
    expect(validarContactos(Array(6).fill({ nombre: "Ana", telefono: "123456" })).error).toMatch(/5/);
  });
  it("normalizarTelefono deja un solo + al inicio", () => {
    expect(normalizarTelefono("+56+9 1234")).toBe("+569 1234");
    expect(normalizarTelefono("12")).toBeNull();
  });
  it("el mensaje de apoyo lleva la ubicación como enlace, o dice que no la hay", () => {
    expect(mensajeDeApoyo("Alex", "Dame espacio.", [-70.6, -33.42]))
      .toBe("Soy Alex y necesito apoyo. Dame espacio. Estoy aquí: https://www.openstreetmap.org/?mlat=-33.42000&mlon=-70.60000#map=18/-33.42000/-70.60000 (Enviado desde Cerca)");
    expect(mensajeDeApoyo("", "", null)).toBe("Soy yo y necesito apoyo. No pude compartir mi ubicación. (Enviado desde Cerca)");
  });
});

describe("peligros", () => {
  it("describe el tipo, la nota y hace cuánto", () => {
    const ahora = Date.parse("2026-12-06T12:00:00Z");
    expect(describirPeligro({ tipo: "obra", descripcion: " Vereda cerrada ", creado_en: "2026-12-06T10:00:00Z" }, ahora))
      .toBe("Obra o desvío · Vereda cerrada (hace 2 h)");
    expect(describirPeligro({ tipo: "x", descripcion: null })).toBe("Peligro");
  });
  it("distancias en metros", () => {
    expect(distanciaMetros([-70.6, -33.42], [-70.6, -33.421])).toBeCloseTo(111, 0);
    const linea: [number, number][] = [[-70.6, -33.42], [-70.599, -33.42]];
    expect(distanciaARuta([-70.5995, -33.4201], [linea])).toBeCloseTo(11, 0);
    expect(distanciaARuta([-70.598, -33.42], [linea])).toBeCloseTo(93, 0);
  });
});

describe("leerNominatim", () => {
  it("toma nombre y detalle, y descarta lo que está fuera de la zona", () => {
    const r = leerNominatim([
      { lat: "-33.4255", lon: "-70.6140", name: "", display_name: "1234, Avenida Providencia, Providencia, Región Metropolitana de Santiago, 7500000, Chile" },
      { lat: "-33.45", lon: "-70.66", name: "Plaza de Armas", display_name: "Plaza de Armas, Santiago, Chile" },
      { lat: "x", lon: "y" },
    ]);
    expect(r).toEqual([{
      nombre: "1234 Avenida Providencia",
      detalle: "1234, Avenida Providencia, Providencia, Región Metropolitana de Santiago",
      posicion: [-70.614, -33.4255],
    }]);
    expect(leerNominatim({ error: "x" })).toEqual([]);
  });
});

describe("cajaParaCapas", () => {
  it("deja igual una caja chica", () => {
    expect(cajaParaCapas({ oeste: -70.62, sur: -33.43, este: -70.60, norte: -33.41 }))
      .toEqual({ min_lat: -33.43, min_lon: -70.62, max_lat: -33.41, max_lon: -70.60, recortada: false });
  });
  it("recorta una caja grande alrededor del centro", () => {
    const c = cajaParaCapas({ oeste: -70.8, sur: -33.6, este: -70.4, norte: -33.2 });
    expect(c.recortada).toBe(true);
    expect(c.max_lon - c.min_lon).toBeCloseTo(0.04);
    expect(c.max_lat - c.min_lat).toBeCloseTo(0.04);
    expect((c.max_lon + c.min_lon) / 2).toBeCloseTo(-70.6);
  });
});

describe("describirDetecciones", () => {
  it("dice qué hay y hacia dónde, sin órdenes", () => {
    expect(describirDetecciones([
      { clase: "puerta", conf: 0.8, caja: [0.7, 0.2, 0.9, 0.8] },
      { clase: "persona", conf: 0.6, caja: [0.4, 0.2, 0.6, 0.9] },
      { clase: "puerta", conf: 0.5, caja: [0.0, 0.2, 0.2, 0.8] },
      { clase: "banca", conf: 0.2, caja: [0.0, 0.2, 0.2, 0.8] },
    ])).toBe("Veo puerta a la derecha y persona al centro.");
  });
  it("sin detecciones", () => {
    expect(describirDetecciones([])).toBe("No pude identificar objetos en esta imagen.");
  });
});

import { describirEtapa, nombreLinea } from "../../src/cerca/textos";

describe("etapas con transporte", () => {
  const parada = (nombre: string) => ({ id: nombre, nombre, lat: -33.42, lon: -70.6 });
  const metro = {
    modo: "metro" as const, linea: "L1", linea_nombre: "Línea 1", color: "#C8102E", direccion: "Los Dominicos",
    paradas: 6, desde: parada("Tobalaba"), hasta: parada("Los Dominicos"), espera_min: 1, viaje_min: 7, minutos: 8,
    largo_m: 5400, afluencia: { indice: 0.57, nivel: "media" as const },
  };

  it("describe cada etapa", () => {
    expect(describirEtapa({ modo: "a_pie", largo_m: 164, minutos: 2 })).toBe("A pie, unos 160 metros (2 minutos).");
    expect(describirEtapa(metro)).toBe("Línea 1 del Metro, dirección Los Dominicos: de Tobalaba a Los Dominicos, "
      + "6 estaciones (7 minutos, más 1 minuto de espera). Afluencia a esta hora: media.");
    expect(describirEtapa({ ...metro, modo: "bus", linea: "430", linea_nombre: null, paradas: 1, espera_min: 4, afluencia: null }))
      .toBe("La micro 430, dirección Los Dominicos: de Tobalaba a Los Dominicos, 1 parada (7 minutos, más unos 4 minutos de espera).");
    expect(nombreLinea({ modo: "metro", linea: "L4A", linea_nombre: null })).toBe("Línea 4A del Metro");
  });

  it("validarRuta conserva las etapas válidas de ruta_transporte", () => {
    const linea = { type: "Feature", geometry: { type: "LineString", coordinates: [[-70.6, -33.42], [-70.59, -33.41]] }, properties: {} };
    const r = validarRuta({
      perfil: "neuro", geojson: { type: "FeatureCollection", features: [linea] }, largo_m: 5600, minutos: 12, largo_pie_m: 252,
      etapas: [{ modo: "a_pie", largo_m: 164, minutos: 2 }, metro, { modo: "metro", linea: "L1" }],
    });
    expect(r.etapas).toHaveLength(2);
    expect([r.minutos, r.largo_pie_m]).toEqual([12, 252]);
    expect("etapas" in validarRuta({ geojson: { type: "FeatureCollection", features: [linea] } })).toBe(false);
  });
});
