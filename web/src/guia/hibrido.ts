// Usa el detector del notebook y cae al del celular si no responde.
import type { Cuadro, Deteccion, Detector } from "./tipos";

const REINTENTO_LOCAL_MS = 10_000;

type Opciones = { sondeoMs?: number; exitosParaVolver?: number };

export class DetectorHibrido implements Detector {
  modo: "remoto" | "local";
  private localListo: Promise<Detector> | null = null;
  private ultimoSondeo = 0;
  private exitos = 0;
  private sondeando = false;
  private readonly sondeoMs: number;
  private readonly exitosParaVolver: number;

  constructor(
    private readonly remoto: Detector | null,
    private readonly local: () => Promise<Detector>,
    private readonly avisar: (frase: string) => void,
    opciones: Opciones = {},
  ) {
    this.sondeoMs = opciones.sondeoMs ?? 2000;
    this.exitosParaVolver = opciones.exitosParaVolver ?? 3;
    this.modo = remoto ? "remoto" : "local";
    // Sin servidor se empieza en local: el aviso del detector local (si lo tiene) se dice al primer cuadro.
    if (!remoto) this.avisoPendiente = [];
  }

  /** Avisos por decir al entrar en modo local; null si no hay nada pendiente. */
  private avisoPendiente: string[] | null = null;

  async detectar(cuadro: Cuadro): Promise<Deteccion[]> {
    if (this.modo === "remoto" && this.remoto) {
      try {
        return await this.remoto.detectar(cuadro);
      } catch {
        this.pasarALocal();
      }
    } else {
      this.quizasSondear(cuadro);
    }
    let local: Detector;
    try {
      local = await this.obtenerLocalConEspera();
    } catch (e) {
      this.decirAvisoPendiente(null);
      throw e;
    }
    this.decirAvisoPendiente(local);
    return local.detectar(cuadro);
  }

  /**
   * Un solo aviso al entrar en modo local: "Modo sin conexión" y, si el detector local es
   * limitado (respaldo COCO), su propio aviso. Así uno no corta al otro.
   */
  private decirAvisoPendiente(local: Detector | null) {
    const partes = this.avisoPendiente;
    if (!partes) return;
    if (local) {
      this.avisoPendiente = null;
      const todas = local.aviso ? [...partes, local.aviso] : partes;
      if (todas.length) this.avisar(todas.join(". "));
    } else if (partes.length) {
      // Sin modelo local todavía: se dice lo que hay y el aviso del local queda para cuando cargue.
      this.avisar(partes.join(". "));
      this.avisoPendiente = [];
    }
  }

  /** Carga el detector local de antemano: si después se corta el wifi, ya no se puede descargar el modelo. */
  async precargar(): Promise<void> {
    try {
      await this.obtenerLocalConEspera();
    } catch {
      /* se reintenta cuando haga falta */
    }
  }

  private obtenerLocal(): Promise<Detector> {
    if (!this.localListo) {
      this.localListo = this.local().catch((e) => {
        // El modelo pesa ~11 MB: no se vuelve a pedir en cada cuadro, sino tras una espera.
        this.errorLocal = { error: e, hasta: Date.now() + REINTENTO_LOCAL_MS };
        this.localListo = null;
        throw e;
      });
    }
    return this.localListo;
  }

  private errorLocal: { error: unknown; hasta: number } | null = null;

  private obtenerLocalConEspera(): Promise<Detector> {
    if (this.errorLocal && Date.now() < this.errorLocal.hasta) return Promise.reject(this.errorLocal.error);
    this.errorLocal = null;
    return this.obtenerLocal();
  }

  private pasarALocal() {
    this.modo = "local";
    this.exitos = 0;
    this.ultimoSondeo = Date.now();
    this.avisoPendiente = ["Modo sin conexión"];
  }

  /** En modo local, cada `sondeoMs` prueba el remoto con el cuadro actual, en segundo plano. */
  private quizasSondear(cuadro: Cuadro) {
    const remoto = this.remoto;
    if (!remoto || this.sondeando) return;
    const ahora = Date.now();
    if (ahora - this.ultimoSondeo < this.sondeoMs) return;
    this.ultimoSondeo = ahora;
    this.sondeando = true;
    remoto.detectar(cuadro).then(
      () => {
        this.sondeando = false;
        if (this.modo !== "local") return;
        this.exitos++;
        if (this.exitos >= this.exitosParaVolver) {
          this.modo = "remoto";
          this.exitos = 0;
          this.avisar("Conexión recuperada");
        }
      },
      () => {
        this.sondeando = false;
        this.exitos = 0;
      },
    );
  }
}
