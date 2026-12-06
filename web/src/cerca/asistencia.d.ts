// Tipos de asistencia.js (Comunicar e Identificar objetos), para usarlo desde TypeScript y los tests.
export declare const assistance: {
  /** Conecta los botones y formularios de las vistas «comunicar» y «orientacion». Una sola vez. */
  bind(): void;
  /** Avisa qué vista se muestra: apaga la cámara o la voz al salir y precalienta la voz al entrar. */
  showView(view: string): void;
};
