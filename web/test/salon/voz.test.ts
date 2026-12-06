import { expect, test } from "vitest";
import {
  crearVoz,
  duracionEstimada,
  duracionMaxima,
  REVISAR_DESDE_MS,
  REVISAR_MS,
  TRAS_CANCELAR_MS,
  type AvisosEnunciado,
} from "../../src/salon/voz";

type Falso = { texto: string; avisos: AvisosEnunciado };

/**
 * Síntesis falsa con su propia cola, como Safari: cancel() la vacía y avisa "fin" a cada enunciado, y una frase pedida
 * en el mismo instante de un cancel() no suena. `trabada`: como el iPhone tras usar el micrófono, dice estar hablando y
 * no dice nada hasta que la cancelan. `finAjeno`: el fin de la frase cortada le llega a la siguiente que se pide.
 * `pierdeUna`: la primera vez que se pide una frase, no suena (ni avisa nada). `sinAvisos`: suena sin avisar el comienzo.
 */
function montar({ trabada = false, finAjeno = false, pierdeUna = false, sinAvisos = false } = {}) {
  let cola: Falso[] = [];
  let pegada = trabada;
  let canceladaEn = -Infinity;
  let finPendiente = false;
  let perdida = !pierdeUna;
  const dichos: string[] = [];
  const pantalla: string[] = [];
  const relojes: { fn: () => void; en: number; vivo: boolean }[] = [];
  let ahora = 0;
  const sintesis = {
    speak(u: Falso) {
      if (ahora === canceladaEn) return; // Safari: pedida en el mismo instante del cancel, se pierde
      if (!perdida) {
        perdida = true;
        return;
      }
      if (finPendiente) {
        finPendiente = false;
        u.avisos.terminar(); // el fin de la cortada, atrasado, le llega a esta
      }
      cola.push(u);
      if (pegada) return;
      if (cola.length === 1) arrancar();
    },
    cancel() {
      const viejos = cola;
      cola = [];
      pegada = false;
      canceladaEn = ahora;
      if (finAjeno && viejos.length) finPendiente = true;
      else for (const u of viejos) u.avisos.terminar();
    },
    get speaking() {
      return pegada || cola.length > 0;
    },
    get pending() {
      return cola.length > 1;
    },
  };
  function arrancar() {
    const u = cola[0];
    if (!u) return;
    dichos.push(u.texto);
    if (!sinAvisos) u.avisos.empezar();
  }
  /** Termina de decirse la frase que suena (y empieza la siguiente de la cola de la síntesis). */
  const terminar = () => {
    const u = cola.shift();
    if (cola.length && !pegada) arrancar(); // lo que ya estaba encolado en la síntesis
    u?.avisos.terminar();
  };
  /** Termina la frase que suena sin avisar el fin (iOS a veces no lo avisa). */
  const perder = () => void cola.shift();
  const pasar = (ms: number) => {
    const hasta = ahora + ms;
    for (;;) {
      const r = relojes.filter((x) => x.vivo && x.en <= hasta).sort((a, b) => a.en - b.en)[0];
      if (!r) break;
      ahora = r.en;
      r.vivo = false;
      r.fn();
    }
    ahora = hasta;
  };
  /** Lo que se pide tras un cancel() sale un momento después. */
  const tras = () => pasar(TRAS_CANCELAR_MS);
  const voz = crearVoz(
    sintesis,
    (texto, avisos) => ({ texto, avisos }),
    (t) => pantalla.push(t),
    {
      programar: (fn, ms) => {
        const r = { fn, en: ahora + ms, vivo: true };
        relojes.push(r);
        return () => (r.vivo = false);
      },
      ahora: () => ahora,
    },
  );
  return { voz, dichos, pantalla, terminar, perder, pasar, tras, cola: () => cola.map((u) => u.texto) };
}

test("las frases de la ruta se dicen de a una, en orden: no se le encolan a la síntesis", () => {
  const { voz, dichos, terminar, cola } = montar();
  voz.ruta("Gira a la derecha.");
  voz.ruta("Llegaste a la peluquería.");
  expect(cola()).toEqual(["Gira a la derecha."]);
  terminar();
  expect(cola()).toEqual(["Llegaste a la peluquería."]);
  terminar();
  expect(dichos).toEqual(["Gira a la derecha.", "Llegaste a la peluquería."]);
  expect(voz.ocupada()).toBe(false);
});

test("iPhone trabado (dice hablar y no habla): antes de cada frase se cancela, y la frase suena", () => {
  const { voz, dichos, tras } = montar({ trabada: true });
  voz.ruta("Vas bien; faltan 20 metros.");
  tras();
  expect(dichos).toEqual(["Vas bien; faltan 20 metros."]);
});

test("tras cancelar, la frase siguiente se pide un momento después (Safari pierde la del mismo instante)", () => {
  const { voz, dichos, tras } = montar();
  voz.ruta("Gira a la derecha.");
  voz.urgente("Cuidado, una silla.");
  expect(dichos).toEqual(["Gira a la derecha."]);
  tras();
  expect(dichos).toEqual(["Gira a la derecha.", "Cuidado, una silla."]);
});

test("el fin atrasado de la frase cortada no cierra la que sigue", () => {
  const { voz, dichos, tras, terminar } = montar({ finAjeno: true });
  let fin = 0;
  voz.ruta("Buscando el camino…");
  voz.ruta("Vamos a la zona silenciosa, a 12 metros.", { cortar: true, alTerminar: () => (fin += 1) });
  tras();
  expect(dichos.at(-1)).toBe("Vamos a la zona silenciosa, a 12 metros.");
  expect(fin).toBe(0);
  expect(voz.ocupada()).toBe(true);
  terminar();
  expect(fin).toBe(1);
});

test("una frase que nunca empezó se pide otra vez, una sola", () => {
  const { voz, dichos, pasar } = montar({ pierdeUna: true });
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  expect(dichos).toEqual([]);
  pasar(REVISAR_DESDE_MS + TRAS_CANCELAR_MS);
  expect(dichos).toEqual(["En el cruce, el camino sigue a tu izquierda."]);
});

test("una frase que sonó sin avisar el comienzo ni el fin (iOS) no se repite", () => {
  const { voz, dichos, pasar, perder } = montar({ sinAvisos: true });
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  voz.ruta("Vas bien; faltan 10 metros.");
  pasar(REVISAR_DESDE_MS); // la síntesis dice hablar
  perder(); // terminó, sin avisar
  pasar(REVISAR_MS);
  expect(dichos).toEqual(["En el cruce, el camino sigue a tu izquierda.", "Vas bien; faltan 10 metros."]);
});

test("una síntesis que nunca avisa el fin (iPhone): tras la primera, cada frase dura lo que tarda en decirse", () => {
  const { voz, dichos, pasar, tras } = montar({ sinAvisos: true });
  voz.ruta("Vamos al puesto A 10, a 26 metros.");
  pasar(duracionMaxima("Vamos al puesto A 10, a 26 metros.") + TRAS_CANCELAR_MS); // la primera: hasta el máximo
  tras();
  expect(dichos.at(-1)).toBe("Vamos al puesto A 10, a 26 metros.");
  voz.ruta("Banca en el camino.");
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  tras();
  pasar(duracionEstimada("Banca en el camino.") + TRAS_CANCELAR_MS);
  tras();
  expect(dichos.at(-1)).toBe("En el cruce, el camino sigue a tu izquierda.");
  expect(duracionEstimada("Banca en el camino.")).toBeLessThan(duracionMaxima("Banca en el camino."));
  expect(voz.diagnostico()).toMatchObject({ terminadas: 0, vencidas: 1, estimadas: 1 });
});

test("si la síntesis sigue diciendo que habla y nunca avisa el fin, al vencer el tiempo sigue con la siguiente", () => {
  const { voz, dichos, pasar, tras } = montar();
  let fin = 0;
  voz.ruta("Vamos a la zona silenciosa.", { alTerminar: () => (fin += 1) });
  voz.ruta("Vas bien; faltan 10 metros.");
  pasar(duracionMaxima("Vamos a la zona silenciosa.") + TRAS_CANCELAR_MS - 1);
  expect(dichos).toHaveLength(1);
  pasar(1);
  tras();
  expect(dichos).toEqual(["Vamos a la zona silenciosa.", "Vas bien; faltan 10 metros."]);
  expect(fin).toBe(1);
  expect(voz.diagnostico()).toMatchObject({ vencidas: 1, terminadas: 0 });
});

test("si la síntesis calla sin avisar el fin, sigue enseguida (no espera el tiempo máximo)", () => {
  const { voz, dichos, perder, pasar } = montar();
  voz.ruta("Vamos a la zona silenciosa.");
  voz.ruta("Vas bien; faltan 10 metros.");
  perder(); // terminó de sonar y no avisó
  pasar(REVISAR_DESDE_MS);
  expect(dichos).toEqual(["Vamos a la zona silenciosa.", "Vas bien; faltan 10 metros."]);
});

test("un aviso urgente corta, se dice ya y después se repiten las frases de la ruta que quedaban", () => {
  const { voz, dichos, terminar, tras } = montar();
  voz.ruta("Gira a la derecha.");
  voz.ruta("Llegaste a la peluquería.");
  voz.urgente("Cuidado, una silla.");
  tras();
  expect(dichos.at(-1)).toBe("Cuidado, una silla.");
  expect(voz.pendientes()).toEqual(["Gira a la derecha.", "Llegaste a la peluquería."]);
  terminar(); // el aviso
  expect(dichos.at(-1)).toBe("Gira a la derecha.");
  terminar();
  terminar();
  expect(dichos).toEqual(["Gira a la derecha.", "Cuidado, una silla.", "Gira a la derecha.", "Llegaste a la peluquería."]);
  expect(voz.pendientes()).toEqual([]);
});

test("un aviso que no corta va apenas termina lo que suena, antes de la ruta encolada", () => {
  const { voz, dichos, terminar } = montar();
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  voz.ruta("Llegaste a la peluquería.");
  voz.siguienteAhora("Silla en el camino.");
  expect(dichos).toEqual(["En el cruce, el camino sigue a tu izquierda."]); // no cortó el giro
  terminar();
  expect(dichos.at(-1)).toBe("Silla en el camino.");
  terminar();
  expect(dichos.at(-1)).toBe("Llegaste a la peluquería.");
});

test("un aviso que no corta sí corta un «Vas bien»", () => {
  const { voz, dichos, tras } = montar();
  voz.ruta("Vas bien; faltan 10 metros.", { prescindible: true });
  voz.siguienteAhora("Mesa en el camino.");
  tras();
  expect(dichos).toEqual(["Vas bien; faltan 10 metros.", "Mesa en el camino."]);
  expect(voz.pendientes()).toEqual([]);
});

test("las frases ya dichas no se repiten tras un aviso", () => {
  const { voz, terminar, cola, tras } = montar();
  voz.ruta("Sigue derecho.");
  terminar();
  voz.urgente("Cuidado, una persona.");
  tras();
  expect(cola()).toEqual(["Cuidado, una persona."]);
  terminar();
  expect(voz.ocupada()).toBe(false);
});

test("una frase con cortar deja obsoletas las anteriores", () => {
  const { voz, cola, tras } = montar();
  voz.ruta("Gira a la izquierda.");
  voz.ruta("Otra frase.");
  voz.ruta("Vamos a la zona silenciosa.", { cortar: true });
  tras();
  expect(cola()).toEqual(["Vamos a la zona silenciosa."]);
  expect(voz.pendientes()).toEqual(["Vamos a la zona silenciosa."]);
});

test("alTerminar se llama una vez, al terminar la frase repetida y no la cortada", () => {
  const { voz, terminar, tras } = montar();
  let veces = 0;
  voz.ruta("Bienvenida.", { cortar: true, alTerminar: () => (veces += 1) });
  tras();
  voz.urgente("Cuidado.");
  tras();
  expect(veces).toBe(0); // el cancel avisó el fin de la cortada, pero no cuenta
  terminar(); // el aviso
  terminar(); // la bienvenida repetida
  expect(veces).toBe(1);
});

test("si alTerminar falla, la cola sigue", () => {
  const { voz, dichos, terminar } = montar();
  voz.ruta("Bienvenida.", {
    alTerminar: () => {
      throw new Error("x");
    },
  });
  voz.ruta("Vas bien; faltan 10 metros.");
  expect(() => terminar()).toThrow();
  expect(dichos.at(-1)).toBe("Vas bien; faltan 10 metros.");
});

test("callar olvida todo; ocupada dice si hay algo sonando o por decir", () => {
  const { voz, cola } = montar();
  voz.ruta("Gira a la derecha.");
  voz.ruta("Llegaste.");
  expect(voz.ocupada()).toBe(true);
  voz.callar();
  expect(voz.ocupada()).toBe(false);
  expect(cola()).toEqual([]);
});

test("un giro corta un «Vas bien» que suena; un aviso urgente no lo repite", () => {
  const { voz, dichos, terminar, tras } = montar();
  voz.ruta("Vas bien; faltan 10 metros.", { prescindible: true });
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  tras();
  expect(dichos.at(-1)).toBe("En el cruce, el camino sigue a tu izquierda.");
  terminar();
  voz.ruta("Vas bien; faltan 8 metros.", { prescindible: true });
  tras();
  voz.urgente("Cuidado, una silla.");
  tras();
  terminar();
  expect(voz.ocupada()).toBe(false);
  expect(dichos.filter((d) => d.startsWith("Vas bien"))).toEqual(["Vas bien; faltan 10 metros.", "Vas bien; faltan 8 metros."]);
});

test("la pantalla muestra la última frase", () => {
  const { voz, pantalla } = montar();
  voz.ruta("Sigue derecho.");
  voz.urgente("Cuidado.");
  expect(pantalla.at(-1)).toBe("Cuidado.");
});
