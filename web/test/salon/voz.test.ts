import { expect, test } from "vitest";
import { crearVoz, type AvisosEnunciado } from "../../src/salon/voz";

type Falso = { texto: string; avisos: AvisosEnunciado };

/** Síntesis falsa: una cola; cancel() la vacía y avisa "fin" a cada enunciado (como Safari). */
function montar() {
  let cola: Falso[] = [];
  const dichos: string[] = [];
  const pantalla: string[] = [];
  const sintesis = {
    speak(u: Falso) {
      cola.push(u);
      dichos.push(u.texto);
    },
    cancel() {
      const viejos = cola;
      cola = [];
      for (const u of viejos) u.avisos.terminar();
    },
    get speaking() {
      return cola.length > 0;
    },
    get pending() {
      return cola.length > 1;
    },
  };
  /** Termina de decirse la primera frase de la cola. */
  const terminar = () => cola.shift()?.avisos.terminar();
  /** Termina la primera frase sin avisar el fin (iOS a veces no lo avisa). */
  const perder = () => void cola.shift();
  const voz = crearVoz(sintesis, (texto, avisos) => ({ texto, avisos }), (t) => pantalla.push(t));
  return { voz, dichos, pantalla, terminar, perder, cola: () => cola.map((u) => u.texto) };
}

test("un aviso urgente corta, se dice y después se repiten las frases de la ruta que quedaban", () => {
  const { voz, dichos, terminar, cola } = montar();
  voz.ruta("Gira a la derecha.");
  voz.ruta("Llegaste a la peluquería.");
  voz.urgente("Cuidado, una silla.");
  expect(cola()).toEqual(["Cuidado, una silla.", "Gira a la derecha.", "Llegaste a la peluquería."]);
  expect(voz.pendientes()).toEqual(["Gira a la derecha.", "Llegaste a la peluquería."]);
  terminar(); // el aviso
  terminar(); // el giro
  expect(voz.pendientes()).toEqual(["Llegaste a la peluquería."]);
  terminar();
  expect(voz.pendientes()).toEqual([]);
  expect(dichos.filter((d) => d === "Gira a la derecha.")).toHaveLength(2);
});

test("las frases ya dichas no se repiten", () => {
  const { voz, terminar, cola } = montar();
  voz.ruta("Sigue derecho.");
  terminar();
  voz.urgente("Cuidado, una persona.");
  expect(cola()).toEqual(["Cuidado, una persona."]);
});

test("una frase con cortar deja obsoletas las anteriores", () => {
  const { voz, cola } = montar();
  voz.ruta("Gira a la izquierda.");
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

test("si la síntesis está callada, lo que quedó en la lista es viejo y no se repite", () => {
  const { voz, perder, cola } = montar();
  voz.ruta("Gira a la derecha.");
  perder();
  expect(voz.pendientes()).toEqual(["Gira a la derecha."]);
  voz.urgente("Cuidado.");
  expect(cola()).toEqual(["Cuidado."]);
});

test("la pantalla muestra la última frase dicha", () => {
  const { voz, pantalla } = montar();
  voz.ruta("Sigue derecho.");
  voz.urgente("Cuidado.");
  expect(pantalla.at(-1)).toBe("Cuidado.");
});
