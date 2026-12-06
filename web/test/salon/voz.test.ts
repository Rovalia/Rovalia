import { expect, test } from "vitest";
import { crearVoz, duracionMaxima, REVISAR_DESDE_MS, type AvisosEnunciado } from "../../src/salon/voz";

type Falso = { texto: string; avisos: AvisosEnunciado };

/**
 * Síntesis falsa con su propia cola; cancel() la vacía y avisa "fin" a cada enunciado (como Safari). `trabada`: como el
 * iPhone tras usar el micrófono, dice estar hablando y no dice nada de lo que se le pide hasta que la cancelan.
 */
function montar({ trabada = false } = {}) {
  let cola: Falso[] = [];
  let pegada = trabada;
  const dichos: string[] = [];
  const pantalla: string[] = [];
  const relojes: { fn: () => void; en: number; vivo: boolean }[] = [];
  let ahora = 0;
  const sintesis = {
    speak(u: Falso) {
      cola.push(u);
      if (pegada) return;
      if (cola.length === 1) arrancar();
    },
    cancel() {
      const viejos = cola;
      cola = [];
      pegada = false;
      for (const u of viejos) u.avisos.terminar();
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
    u.avisos.empezar();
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
    ahora += ms;
    for (const r of relojes) if (r.vivo && r.en <= ahora) (r.vivo = false), r.fn();
  };
  const voz = crearVoz(
    sintesis,
    (texto, avisos) => ({ texto, avisos }),
    (t) => pantalla.push(t),
    (fn, ms) => {
      const r = { fn, en: ahora + ms, vivo: true };
      relojes.push(r);
      return () => (r.vivo = false);
    },
  );
  return { voz, dichos, pantalla, terminar, perder, pasar, cola: () => cola.map((u) => u.texto) };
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
  const { voz, dichos } = montar({ trabada: true });
  voz.ruta("Vas bien; faltan 20 metros.");
  expect(dichos).toEqual(["Vas bien; faltan 20 metros."]);
});

test("si la síntesis sigue diciendo que habla y nunca avisa el fin, al vencer el tiempo sigue con la siguiente", () => {
  const { voz, dichos, pasar } = montar();
  let fin = 0;
  voz.ruta("Vamos a la zona silenciosa.", { alTerminar: () => (fin += 1) });
  voz.ruta("Vas bien; faltan 10 metros.");
  pasar(duracionMaxima("Vamos a la zona silenciosa.") - 1);
  expect(dichos).toHaveLength(1);
  pasar(1);
  expect(dichos).toEqual(["Vamos a la zona silenciosa.", "Vas bien; faltan 10 metros."]);
  expect(fin).toBe(1);
  expect(voz.diagnostico()).toMatchObject({ vencidas: 1, terminadas: 0 });
});

test("un aviso urgente corta, se dice ya y después se repiten las frases de la ruta que quedaban", () => {
  const { voz, dichos, terminar } = montar();
  voz.ruta("Gira a la derecha.");
  voz.ruta("Llegaste a la peluquería.");
  voz.urgente("Cuidado, una silla.");
  expect(dichos.at(-1)).toBe("Cuidado, una silla.");
  expect(voz.pendientes()).toEqual(["Gira a la derecha.", "Llegaste a la peluquería."]);
  terminar(); // el aviso
  expect(dichos.at(-1)).toBe("Gira a la derecha.");
  terminar();
  terminar();
  expect(dichos).toEqual(["Gira a la derecha.", "Cuidado, una silla.", "Gira a la derecha.", "Llegaste a la peluquería."]);
  expect(voz.pendientes()).toEqual([]);
});

test("las frases ya dichas no se repiten tras un aviso", () => {
  const { voz, terminar, cola } = montar();
  voz.ruta("Sigue derecho.");
  terminar();
  voz.urgente("Cuidado, una persona.");
  expect(cola()).toEqual(["Cuidado, una persona."]);
  terminar();
  expect(voz.ocupada()).toBe(false);
});

test("una frase con cortar deja obsoletas las anteriores", () => {
  const { voz, cola } = montar();
  voz.ruta("Gira a la izquierda.");
  voz.ruta("Otra frase.");
  voz.ruta("Vamos a la zona silenciosa.", { cortar: true });
  expect(cola()).toEqual(["Vamos a la zona silenciosa."]);
  expect(voz.pendientes()).toEqual(["Vamos a la zona silenciosa."]);
});

test("alTerminar se llama una vez, al terminar la frase repetida y no la cortada", () => {
  const { voz, terminar } = montar();
  let veces = 0;
  voz.ruta("Bienvenida.", { cortar: true, alTerminar: () => (veces += 1) });
  voz.urgente("Cuidado.");
  expect(veces).toBe(0); // el cancel avisó el fin de la cortada, pero no cuenta
  terminar(); // el aviso
  terminar(); // la bienvenida repetida
  expect(veces).toBe(1);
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
  const { voz, dichos, terminar } = montar();
  voz.ruta("Vas bien; faltan 10 metros.", { prescindible: true });
  voz.ruta("En el cruce, el camino sigue a tu izquierda.");
  expect(dichos.at(-1)).toBe("En el cruce, el camino sigue a tu izquierda.");
  terminar();
  voz.ruta("Vas bien; faltan 8 metros.", { prescindible: true });
  voz.urgente("Cuidado, una silla.");
  terminar();
  expect(voz.ocupada()).toBe(false);
  expect(dichos.filter((d) => d.startsWith("Vas bien"))).toEqual(["Vas bien; faltan 10 metros.", "Vas bien; faltan 8 metros."]);
});

test("si la síntesis calla sin avisar el fin, sigue enseguida (no espera el tiempo máximo)", () => {
  const { voz, dichos, perder, pasar } = montar();
  voz.ruta("Vamos a la zona silenciosa.");
  voz.ruta("Vas bien; faltan 10 metros.");
  perder(); // terminó de sonar y no avisó
  pasar(REVISAR_DESDE_MS);
  expect(dichos).toEqual(["Vamos a la zona silenciosa.", "Vas bien; faltan 10 metros."]);
});

test("la pantalla muestra la última frase", () => {
  const { voz, pantalla } = montar();
  voz.ruta("Sigue derecho.");
  voz.urgente("Cuidado.");
  expect(pantalla.at(-1)).toBe("Cuidado.");
});
