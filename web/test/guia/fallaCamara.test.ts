import { expect, test } from "vitest";
import { AVISO_CAMARA_SIN_FUNCIONAR, AVISO_FALLA, queHacerAnteFalla } from "../../src/guia/fallaCamara";

const base = { conRuta: false, fallosSeguidos: 3, ahora: 20_000, ultimoAviso: -Infinity };

test("sin ruta, como siempre: a los 3 fallos avisa que la guía no funciona, no más de una vez cada 10 s", () => {
  expect(queHacerAnteFalla({ ...base, fallosSeguidos: 2 })).toBe("nada");
  expect(queHacerAnteFalla(base)).toBe("avisar");
  expect(queHacerAnteFalla({ ...base, ultimoAviso: 10_001 })).toBe("nada");
  expect(queHacerAnteFalla({ ...base, ultimoAviso: 10_000 })).toBe("avisar");
  expect(AVISO_FALLA).toBe("La guía no está funcionando. Pide ayuda o revisa la conexión.");
});

test("con ruta: a los 3 fallos apaga la cámara y sigue con el GPS (la guía sí funciona)", () => {
  expect(queHacerAnteFalla({ ...base, conRuta: true, fallosSeguidos: 2 })).toBe("nada");
  expect(queHacerAnteFalla({ ...base, conRuta: true })).toBe("apagar");
  expect(queHacerAnteFalla({ ...base, conRuta: true, ultimoAviso: 19_000 })).toBe("apagar");
  expect(AVISO_CAMARA_SIN_FUNCIONAR).toBe("La cámara no está funcionando. Sigo con el GPS.");
});
