// Captura del acelerómetro para diseñar la detección de golpecitos en la parte de atrás del celular.
// Lógica pura (lo que se graba y cómo se guarda); la página está en pagina.ts.

/** Una lectura: tiempo (ms desde el inicio del tramo) y aceleración en m/s² (x, y, z). */
export type Muestra = [t: number, x: number, y: number, z: number];

export type Tramo = {
  id: string;
  /** Qué estaba haciendo la persona (el paso del protocolo). */
  etiqueta: string;
  inicio: string;
  duracionMs: number;
  /** `devicemotion`: aceleración con gravedad. */
  movimiento: Muestra[];
  /** `devicemotion`: aceleración sin gravedad (si el celular la da). */
  movimientoLineal: Muestra[];
  /** Generic Sensor `Accelerometer` (Chrome Android), a la frecuencia más alta que acepte. */
  acelerometro: Muestra[];
};

export type Paso = { id: string; etiqueta: string; segundos: number; indicacion: string };

/** El protocolo de grabación: cada paso graba un tiempo fijo, con el celular pegado al pecho. */
export const PASOS: Paso[] = [
  { id: "quieto", etiqueta: "Quieto, sin golpes", segundos: 20, indicacion: "De pie, quieto, con el celular al pecho. No toques nada." },
  { id: "quieto-dobles", etiqueta: "Quieto, golpecitos dobles", segundos: 60, indicacion: "Quieto. Cada ~5 s, dos golpecitos seguidos en la parte de atrás (unas 10 veces)." },
  { id: "caminar", etiqueta: "Caminando, sin golpes", segundos: 45, indicacion: "Camina normal, con el celular al pecho. No toques nada." },
  { id: "caminar-dobles", etiqueta: "Caminando, golpecitos dobles", segundos: 60, indicacion: "Camina. Cada ~5 s, dos golpecitos seguidos en la parte de atrás (unas 10 veces)." },
  { id: "caminar-simples", etiqueta: "Caminando, golpecitos simples", segundos: 45, indicacion: "Camina. Cada ~5 s, un solo golpecito en la parte de atrás." },
  { id: "otro", etiqueta: "Otra cosa, sin golpes", segundos: 45, indicacion: "Algo que pueda confundirse: bajar escaleras, trotar, subir a la micro, ajustar el celular." },
];

const r3 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 0 : Math.round(v * 1000) / 1000);

/** Una muestra con 3 decimales (el archivo queda ~3 veces más chico). */
export function muestra(t: number, x: number | null | undefined, y: number | null | undefined, z: number | null | undefined): Muestra {
  return [Math.round(t * 10) / 10, r3(x), r3(y), r3(z)];
}

/** Lecturas por segundo de una serie (mediana de los intervalos); 0 si hay menos de 2. */
export function frecuenciaHz(serie: readonly Muestra[]): number {
  if (serie.length < 2) return 0;
  const dts = serie.slice(1).map((m, i) => m[0] - serie[i][0]).filter((d) => d > 0).sort((a, b) => a - b);
  if (!dts.length) return 0;
  return Math.round(1000 / dts[Math.floor(dts.length / 2)]);
}

/** El mayor salto de aceleración entre dos lecturas seguidas (m/s²): un golpe se ve como un salto grande. */
export function mayorSalto(serie: readonly Muestra[]): number {
  let max = 0;
  for (let i = 1; i < serie.length; i++) {
    const [, x0, y0, z0] = serie[i - 1];
    const [, x1, y1, z1] = serie[i];
    max = Math.max(max, Math.hypot(x1 - x0, y1 - y0, z1 - z0));
  }
  return Math.round(max * 10) / 10;
}

export function nombreArchivo(fecha: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `golpes-${fecha.getFullYear()}${p(fecha.getMonth() + 1)}${p(fecha.getDate())}-${p(fecha.getHours())}${p(fecha.getMinutes())}.json`;
}

/** El archivo que se descarga o se comparte. */
export function archivo(tramos: readonly Tramo[], dispositivo: string): string {
  return JSON.stringify({ version: 1, dispositivo, tramos });
}
