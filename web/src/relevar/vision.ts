// Reconocimiento por cámara del relevamiento: qué clase sugerir y qué se guarda al aceptarla.
// La cámara solo sugiere; la persona confirma. Las imágenes no salen del teléfono.
import { MOTIVOS, PUNTOS, type Cambios, type TipoPunto } from "./logica";

/** Clases del modelo (vision/exportar_relevar.py) en palabras. */
export const ETIQUETAS: Record<string, string> = {
  escalera: "Escalera", rampa: "Rampa", podotactil: "Guía podotáctil", ascensor: "Ascensor", puerta: "Puerta",
  simbolo_accesible: "Señal de accesibilidad", banca: "Banca", pilar: "Pilar", peldano: "Peldaño o solera", poste: "Poste",
  basurero: "Basurero", macetero: "Macetero", bicicleta: "Bicicleta",
};

// En fotos de escaleras el modelo chico también ve "rampa" (0,31–0,47) y "podotáctil" (0,29): umbrales
// sobre eso. Siguen bajo el de escalera (0,87 en las mismas fotos), y la persona confirma igual.
const UMBRALES: Record<string, number> = {
  escalera: 0.4, rampa: 0.5, podotactil: 0.35, ascensor: 0.3, puerta: 0.2, simbolo_accesible: 0.25,
  banca: 0.3, peldano: 0.3,
  // Pilar: 0,33–0,43 en fotos de pilares; también dio 0,51 en una de escaleras (la persona confirma).
  pilar: 0.3,
};
export const umbral = (clase: string) => UMBRALES[clase] ?? 0.35;

export type Accion =
  | { tipo: "punto"; punto: TipoPunto; nota: string }
  | { tipo: "tramo"; cambios: Cambios };

const OBSTACULOS = new Set(["poste", "basurero", "macetero", "bicicleta"]);

/** Lo que se guarda al aceptar la sugerencia: un punto en tu posición y/o el tramo donde estás. */
export function accionesDe(clase: string, conf: number): Accion[] {
  const nota = `cámara ${Math.round(conf * 100)} %`;
  switch (clase) {
    case "escalera":
      return [{ tipo: "punto", punto: "escalera", nota }, { tipo: "tramo", cambios: { accesible_silla: "no", motivo: "escalera" } }];
    case "peldano":
      return [{ tipo: "punto", punto: "otro", nota: `Peldaño (${nota})` }, { tipo: "tramo", cambios: { accesible_silla: "no", motivo: "peldano" } }];
    case "rampa":
      return [{ tipo: "punto", punto: "rampa", nota }];
    case "ascensor":
      return [{ tipo: "punto", punto: "ascensor", nota }];
    case "podotactil":
      return [{ tipo: "punto", punto: "podotactil", nota }, { tipo: "tramo", cambios: { podotactil: true } }];
    case "simbolo_accesible":
      return [{ tipo: "punto", punto: "entrada_accesible", nota: `Señal de accesibilidad (${nota})` }];
    case "banca":
      return [{ tipo: "punto", punto: "banca", nota }, { tipo: "tramo", cambios: { banca: true } }];
    case "pilar":
      return [{ tipo: "punto", punto: "pilar", nota }];
    default:
      return OBSTACULOS.has(clase) ? [{ tipo: "punto", punto: "otro", nota: `Obstáculo: ${clase} (${nota})` }] : [];
  }
}

export function describirAccion(a: Accion): string {
  if (a.tipo === "punto") return `punto «${a.punto === "otro" ? a.nota.replace(/ \(cámara.*\)$/, "") : PUNTOS[a.punto]}» aquí`;
  const c = a.cambios;
  if (c.accesible_silla === "no") return `tramo donde estás: no accesible (${c.motivo ? MOTIVOS[c.motivo] : "sin motivo"})`;
  if (c.podotactil) return "tramo donde estás: con guía podotáctil";
  if (c.banca) return "tramo donde estás: banca cerca";
  return "tramo donde estás";
}

type Det = { clase: string; conf: number };

/** Sugiere una clase cuando se ve en `minimo` de los últimos `ventana` cuadros (evita parpadeos). */
export class Estabilizador {
  private cuadros: Map<string, number>[] = [];
  constructor(private readonly ventana = 4, private readonly minimo = 2) {}

  agregar(dets: Det[]): Det[] {
    const mejor = new Map<string, number>();
    for (const d of dets) {
      if (d.conf < umbral(d.clase) || accionesDe(d.clase, d.conf).length === 0) continue;
      mejor.set(d.clase, Math.max(mejor.get(d.clase) ?? 0, d.conf));
    }
    this.cuadros = [...this.cuadros, mejor].slice(-this.ventana);
    const vistas = new Map<string, { n: number; conf: number }>();
    for (const c of this.cuadros) {
      for (const [clase, conf] of c) {
        const v = vistas.get(clase) ?? { n: 0, conf: 0 };
        vistas.set(clase, { n: v.n + 1, conf: Math.max(v.conf, conf) });
      }
    }
    return [...vistas].filter(([, v]) => v.n >= this.minimo)
      .map(([clase, v]) => ({ clase, conf: v.conf }))
      .sort((a, b) => b.conf - a.conf);
  }

  reiniciar() {
    this.cuadros = [];
  }
}
