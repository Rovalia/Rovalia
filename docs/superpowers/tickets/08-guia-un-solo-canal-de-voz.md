# 08: Guía: un solo canal de voz

**What to build:** una persona ciega que usa TalkBack o VoiceOver oye las frases de la guía con su propio lector, con la voz y la velocidad que ya conoce, y nunca las oye dos veces. Quien no usa lector puede cambiar a la voz del navegador. La elección se recuerda.

- Preferencia "Usar mi lector de pantalla para los avisos", activada por defecto y guardada en el dispositivo.
  - **Activada:** las frases de guía van solo a una región `aria-live` dedicada y no a la síntesis de voz.
  - **Desactivada:** las frases van solo por la síntesis de voz del navegador (el comportamiento actual).
- En los dos modos: el tono paneado sigue igual; los estados y errores van en una región `polite`; solo "Modo sin conexión" va en `assertive`.

**Blocked by:** None (can start immediately)

**Status:** hecho en la rama `oscar`

- [x] Con la preferencia activada, una frase de guía aparece en la región de avisos y la síntesis de voz no se llama
- [x] Con la preferencia desactivada, la frase se dice por la síntesis de voz y no aparece en la región de avisos
- [x] Ninguna frase de guía sale por los dos canales a la vez (test que recorre los dos modos)
- [x] Los errores de cámara y los estados van en `polite`; "Modo sin conexión" va en `assertive`
- [x] La preferencia se recuerda al volver a abrir la página
- [x] El interruptor tiene nombre accesible y estado (`aria-pressed` o `checkbox`), y la pantalla sigue sin violaciones de axe

**Notas de implementación**
- Con lector, los obstáculos urgentes van a la región `assertive` (y solo ahí), para que interrumpan; el resto de las frases va a la región `polite` de la frase. Los avisos de conexión del detector híbrido van por `alertar()`, también `assertive`.
- La preferencia se inyecta en `pantallaGuia` (`preferencias`, en la página real `localStorage`) con la clave `rovalia.guia.usarLector`.
- Los tests de pantalla necesitan Node ≥ 22.22 (jsdom 31).
