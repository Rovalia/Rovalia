# Guía por voz: pedidos hablados

Fecha: 2026-12-06. Es la parte 3 del pedido "la guía también recibe input por voz". Se apoya en la guía con trayecto (`2026-12-06-rovalia-guia-trayecto-design.md`) y en la guía por cámara (`2026-12-06-rovalia-guia-camara-describe-todo-design.md`). La parte 4, el funcionamiento sin conexión de la voz y de los puntos de interés, tiene su propio spec.

## 1. Por qué

La persona guiada puede necesitar ayuda especial en el camino, por ejemplo "llévame al punto de silencio más cercano". Hoy la guía solo se maneja con botones. Con el celular pegado al pecho, mostrando el video, buscar un botón es difícil.

Decisiones del equipo (2026-12-06):

- **Qué pedidos entiende:**
  - ir al lugar de pausa más cercano (el "punto de silencio");
  - ir al baño, al ascensor de Metro, a la banca o a la parada más cercana;
  - "cuánto falta";
  - "repite";
  - "pausa" y "sigue".
- **Cómo empieza a escuchar:** con un **toque doble** en la pantalla, porque la persona lleva el celular pegado al pecho.
- **Reconocimiento:** el del navegador (Web Speech API) en esta parte. En muchos Android necesita conexión. La parte 4 suma un modelo local (Vosk, español) para la misma lista cerrada de pedidos.
  - Se descartó un modelo local ya: son +40 MB, hay que partirlo para Pages y los pedidos de "llévame a…" igual necesitan red hasta la parte 4.
  - Se descartó la palabra de activación ("Rovalia, …"): en Android el reconocimiento continuo se corta, gasta batería y el micrófono oye la propia voz de la guía.

## 2. Escuchar

### 2.1 La pantalla

- **La pantalla de la guía** pasa a ser casi entera un botón grande, **"Hablar con la guía"**. Su nombre accesible es fijo: la frase visible que está dentro va con `aria-hidden`, para que el lector no lo lea cada vez que cambia.
- **Abajo, más chicos,** quedan "Empezar / Pausar …" y "Encender / Apagar cámara". El botón de cámara aparece solo con un trayecto.
- **Con el lector de pantalla** se llega a esos botones deslizando.

### 2.2 El toque doble (`web/src/guia/dobleToque.ts`, puro)

- **Sin lector de pantalla:**
  - dos toques (`pointerup`) a menos de **350 ms** (`DOBLE_TOQUE_MS`) y a menos de **40 px** (`DOBLE_TOQUE_PX`) cuentan como toque doble;
  - un toque simple no hace nada, así un roce contra la ropa no lo activa;
  - un tercer toque no arma otro toque doble con el segundo: después de un toque doble se empieza de cero.
- **Con TalkBack o VoiceOver:**
  - el toque doble del lector activa el elemento enfocado, que es el botón grande;
  - el `click` que llega **sin un `pointerdown` en los 500 ms anteriores** (lo manda el lector o el teclado) cuenta al tiro como pedido de escuchar;
  - también cuenta al tiro un `click` con **`detail === 0`** (activación por teclado o tecnología de asistencia), aunque haya un `pointerdown` reciente: VoiceOver en iOS puede sintetizar eventos de puntero. Un click de dedo trae `detail` ≥ 1.
  - **Riesgo a probar en el celular:** no está garantizado que TalkBack entregue su toque doble como un click sin dedo. Si no es así, se ajusta tras la prueba.
- **Dónde funciona:** en cualquier estado de la guía (sin trayecto, con trayecto, en pausa).

### 2.2 bis Dos golpecitos en la parte de atrás (`web/src/guia/golpecitos.ts`)

Agregado el 2026-12-06 tras la prueba en el celular: la persona lleva el celular pegado al pecho con la cámara hacia adelante y no mira ni toca la pantalla. **La forma principal de pedir es dar dos golpecitos en la parte de atrás del celular.** El botón grande queda para el lector de pantalla y el teclado.

- Una página web no recibe el "Tocar atrás" de iOS ni el "Toque rápido" de Android: los golpecitos se detectan con el acelerómetro (`devicemotion`, la aceleración sin gravedad si existe).
- **Medido** con `captura-golpes.html` (iPhone, Safari iOS 18.7, 59 lecturas por segundo, celular al pecho; la grabación está en `web/test/guia/datos/golpes-iphone-20261206.json`):
  - caminando, el salto mayor entre dos lecturas seguidas fue 3,3 m/s²; quieto, 0,6;
  - cada golpecito dio un salto de 4,5 a 12,5 m/s², de menos de ~100 ms;
  - los dos golpes de un doble empiezan a 200–300 ms uno del otro.
- **Regla:** un golpe es un grupo de saltos ≥ 3 m/s² que dura ≤ 150 ms. El primero tiene que llegar a 4,5 m/s²; el segundo, a 3,5 m/s², y empezar entre 120 y 500 ms después del primero. Tras un doble, 800 ms sin armar otro.
- **Resultado con la grabación:** 11 de 12 dobles quieto y 11 de 11 caminando; ninguna falsa alarma quieto, caminando, con golpecitos simples ni con "otra cosa".
- **Permiso en iOS:** `DeviceMotionEvent.requestPermission()` se pide dentro del toque de "Empezar" (o del botón grande). Sin permiso, los golpecitos no hacen nada.
- **Límites:** una sola persona y un solo celular grabados; otros celulares o fundas gruesas pueden dar golpes más suaves. La pantalla debe estar encendida (el Wake Lock de la guía activa la mantiene).
- El texto de inicio de la guía lo cuenta: "Con dos golpecitos en la parte de atrás del celular puedes pedirle algo a la guía.".

### 2.3 Mientras escucha

1. La guía calla (`voz.callar()`). El pitido se pausa y vuelve al terminar. Las frases de la cámara y de la navegación esperan, como si la voz estuviera ocupada.
2. El celular vibra (`navigator.vibrate(60)`, si existe) y suena un tono corto, distinto del pitido de proximidad.
3. Escucha hasta **6 s** (`ESCUCHA_MAX_MS`), con un solo resultado, en `es-CL`. Los 6 s cuentan desde que empieza a llegar el audio (`onaudiostart`), no desde `start()`: el permiso del micrófono y el arranque del reconocedor no se los comen. Antes del audio corre otro límite, **15 s** (`INICIO_MAX_MS`); pasado, se aborta con "No escuché nada.". Pasados los 6 s se le pide que se detenga (`stop()`: lo que alcanzó a oír llega como resultado) y, si el final no llega en 1,5 s (`GRACIA_MS`), se aborta.
4. Otro toque doble mientras escucha **cancela**, sin decir nada.
5. Al terminar, con un texto o con un error, se dice la respuesta, que es **urgente**: corta lo que haya.
6. **Los avisos del sistema** (`anunciar`: cámara que falla, sin permiso de ubicación, modo sin conexión) no se dicen encima del micrófono:
   - con trayecto, van al reparto (`reparto.sistema`, que espera mientras escucha) y al estado;
   - sin trayecto, el último queda guardado y se muestra en el estado al terminar de escuchar, después de la respuesta (los avisos de la cámara que falla se repiten igual);
   - las frases urgentes de la cámara (un obstáculo cerca) se dicen como siempre.
7. **Si llega el resultado de una búsqueda** (§5) con el micrófono abierto otra vez, se cancela la escucha y se dice el resultado: gana el resultado y la persona puede volver a pedir.

### 2.4 El reconocedor (`web/src/guia/escucha.ts`)

- **API:** usa `SpeechRecognition` o `webkitSpeechRecognition`, con `lang = "es-CL"`, `interimResults = false`, `maxAlternatives = 3` y `continuous = false`.
- **En el dispositivo:** si el navegador ofrece reconocimiento local (`processLocally` / `SpeechRecognition.available`), lo pide. Si no, usa el normal.
- **Qué devuelve:** `{ textos: string[] }`, con las alternativas, o un error:

| Error | Frase |
|---|---|
| `no-speech`, los 6 s sin texto, o 15 s sin que empiece el audio | "No escuché nada." |
| `not-allowed`, `service-not-allowed` | "Necesito permiso para usar el micrófono." |
| `network`, o `navigator.onLine === false` antes de empezar | "Sin conexión no puedo entender pedidos por voz." |
| Sin la API | "Este navegador no entiende pedidos por voz." |
| `aborted` (cancelado por la persona) | (nada) |
| Otro | "No pude escucharte. Puedes intentar de nuevo." |

## 3. Qué entiende (`web/src/guia/pedidos.ts`, puro)

`entenderPedido(textos: string[]): Pedido` prueba las alternativas en orden y se queda con la primera que entiende.

```ts
type LugarPedido = "pausa" | "bano" | "ascensor" | "banca" | "parada";
type Pedido =
  | { tipo: "ir"; lugar: LugarPedido }
  | { tipo: "cuanto_falta" | "repite" | "pausa" | "sigue" }
  | { tipo: "no_entendi" };
```

**Normalización:** minúsculas, sin tildes, sin signos ni "por favor" / "porfa", y sin un "Rovalia" al comienzo ("Rovalia, pausa"). Las palabras se buscan enteras.

**Orden de las reglas.** "Cuánto falta" y "repite" van primero, para que "¿cuánto falta para la parada?" no se tome como ir a la parada ni "repite lo del baño" como ir al baño. Después, los lugares, antes que "pausa", para que "lugar de pausa" no se tome como "pausa".

1. **Cuánto falta:** "cuanto falta", "cuanto me falta", "cuanto queda", "cuanto me queda", "cuantos metros", "falta mucho".
2. **Repite:** "repite", "repitelo", "repetir", "que dijiste", "otra vez".
3. **Lugar de pausa:** "punto de silencio", "lugar de silencio", "zona de silencio", "lugar de pausa", "lugar tranquilo", "lugar de calma", "sala de calma", "safepoint". "Silencio" a secas no es un lugar: es la pausa de la guía (regla 8).
4. **Baño:** "baño", "bano", "baños".
5. **Ascensor:** "ascensor", "elevador".
6. **Banca:** "banca", "asiento", "sentarme".
7. **Parada:** "parada", "paradero", "micro", "bus".

Las reglas 3 a 7 dan `ir`, haya o no un verbo ("llévame", "quiero ir", "dónde hay", o solo "un baño").

8. **Pausa:** el texto es solo "pausa", "pausar", "detente", "detén", "detenla", "para", "alto" o "silencio", con o sin "la guia".
9. **Sigue:** el texto es solo "sigue", "seguir", "continua", "continuar" o "reanuda", con o sin "la guia".
10. **Si no:** `no_entendi`.

## 4. Qué hace con cada pedido (`web/src/guia/atender.ts`, puro)

`atenderPedido(pedido, estado)` devuelve `{ decir: string | null; accion: Accion }`, con `Accion = "pausar" | "seguir" | { buscar: LugarPedido } | null`. El estado es `{ activo, restanteM: number | null, destino: string | null, ultimaFrase: string | null, enLinea }`. `restanteM` es null sin trayecto y 0 si ya llegó: `guia.ts` da 0 cuando la navegación marca la llegada (`nav.estado().llegada`) y también después de terminar el trayecto.

| Pedido | Estado | Decir | Acción |
|---|---|---|---|
| cuanto_falta | con trayecto | "Faltan 320 metros hasta Biblioteca." (distancia redondeada como en la navegación) | — |
| cuanto_falta | ya llegó (`restanteM` 0) | "Llegaste a Biblioteca." (`fraseLlegada`, la misma de la navegación) | — |
| cuanto_falta | sin trayecto | "No hay un trayecto en curso." | — |
| repite | hay última frase | esa frase | — |
| repite | no hay | "Todavía no dije nada." | — |
| pausa | activa | "Guía en pausa." (se dice después de pausar, que calla la voz) | pausar |
| pausa | en pausa | "La guía ya está en pausa." | — |
| sigue | en pausa | (nada: empezar dice su inicio) | seguir |
| sigue | activa | "La guía ya está funcionando." | — |
| ir | sin conexión | "Sin conexión no puedo buscar lugares todavía." | — |
| ir | con conexión | "Buscando un lugar de pausa." / "Buscando un baño." … | buscar |
| no_entendi | — | "No entendí. Puedes pedir un lugar de pausa, un baño, cuánto falta, repetir, pausa o seguir." | — |

**Detalles:**
- "Puedes pedir" describe lo posible; no es una orden.
- **"Repite"** usa la última frase que la guía dijo de cualquier fuente: cámara, navegación, avisos o respuestas. La recuerda la voz de la guía (`vozConMemoria`), porque el reparto solo existe con trayecto. Los errores de escucha, "No entendí…" y "Buscando…" no se recuerdan. Tampoco una frase no urgente dicha con la voz ocupada: la voz la descarta, y "repite" no debe repetir algo que nunca se oyó (se recuerda solo si es urgente o la voz estaba libre).
- "Sigue" no aparece en las frases: la regla de "ninguna frase da órdenes" lo prohíbe; por eso "pausa o seguir" y "Puedes intentar de nuevo".

## 5. Buscar el destino (`web/src/guia/destinos.ts`)

- **Desde dónde:**
  - la última lectura buena del GPS de la guía, si tiene menos de 30 s;
  - si no, `getCurrentPosition` con `enableHighAccuracy` y un tiempo máximo de 10 s;
  - si falla o no llega a tiempo: "No sé dónde estás. Revisa que la ubicación esté activa.".
- **Tiempo máximo:** un solo reloj de 10 s (`BUSQUEDA_MAX_MS`) para toda la búsqueda. Empieza antes de pedir la posición, que también queda bajo ese límite, y sigue con las consultas al backend.
- **Lugar de pausa:** RPC `safepoint_cercano(lat, lon)`. El backend elige el más conveniente entre los 10 más cercanos y calcula la ruta con el perfil `neuro`.
- **Otros lugares:**
  - `capas` en una caja de ~1 km por lado alrededor de la persona;
  - `lugarMasCercano(features, tipo, desde)` (puro) elige la más cercana en línea recta del tipo `bano`, `ascensor`, `banca` o `parada`;
  - para `parada` valen todas las paradas (`tipo = "parada"`);
  - después, RPC `ruta` desde la persona hasta ese lugar.
- **Perfil de la ruta:**
  - siempre el último perfil que la persona eligió en Cerca (`localStorage`, clave `rovalia.ultimo-perfil`; lo guarda "Guiarme" desde el selector de perfil);
  - si no hay ninguno, `normal`;
  - nunca el perfil del trayecto en curso: un trayecto a un lugar de pausa es `neuro`, y el "baño" siguiente de una persona en silla de ruedas saldría con `neuro`.
  - El lugar de pausa siempre usa `neuro` (lo decide el backend).
- **Nombre del destino:** el `nombre` del lugar o, si no tiene, el nombre de su tipo ("Lugar de pausa", "Baño público", "Ascensor de Metro", "Banca", "Parada").
- **Al encontrarlo:**
  - guarda el trayecto (`guardarTrayecto`) y lo pone en la guía (§6);
  - dice "Te llevo a Biblioteca de Providencia, a 350 metros.";
  - la distancia es el largo de la ruta, redondeado como en la navegación;
  - la frase de inicio de la navegación no se repite.
- **Errores:**
  - **Sin lugar de ese tipo:** "No encontré un baño cerca." (o el tipo que se pidió). Aplica también a `sin_safepoint` del backend.
  - **Ruta vacía** (`rutaConRecorrido` falso): "Ya estás en Biblioteca de Providencia.".
  - **`sin_ruta` del backend:** "No encontré una ruta hasta Baño del parque." (el nombre del lugar elegido; para el lugar de pausa, que lo elige el backend, "Lugar de pausa").
  - **`fuera_de_area`:** "Rovalia todavía no cubre esta zona.".
  - **`muy_lejos`:** "El lugar queda muy lejos para ir a pie.".
  - **Sin red (`sin_conexion`), pasados los 10 s en las consultas o cualquier otro error:** "No pude buscar el lugar. Revisa la conexión.".
- **Mientras busca:** una segunda búsqueda se ignora y dice "Ya estoy buscando.".
- **Si la guía se pausa mientras busca** (o se pausa y se reanuda), el trayecto se pone pero queda en pausa ("Empezar trayecto" lo sigue). En vez de "Te llevo a …" dice "Trayecto listo hasta Biblioteca de Providencia, a 350 metros. La guía está en pausa." (`fraseTrayectoListo`, con el mismo largo redondeado).
- **Carga del backend:** `../cerca/backend` se carga recién al buscar (`import()`), como el recálculo.

## 6. Un trayecto que llega por voz

- `pantallaGuia` ya tiene en el DOM el resumen y el botón de cámara, ocultos sin trayecto.
- `ponerTrayecto(t)`:
  - muestra el resumen y el botón de cámara;
  - crea la navegación con `{ sinInicio: true }`, para no repetir el largo ya dicho en "Te llevo a …" (`{ nueva: true }` diría "Ruta nueva de … metros.");
  - si la guía estaba en pausa al pedirlo, la empieza (el toque doble es un gesto válido para audio y ubicación);
  - si se pausó mientras buscaba (o se pausó y se reanudó), no la empieza: el trayecto queda puesto en pausa y se dice "Trayecto listo hasta …" (§5);
  - si estaba solo con cámara, la cámara sigue encendida.
- **Un trayecto en curso** se reemplaza.
- **El título** pasa a "Guía del trayecto".

## 7. Cambios en lo existente

- **`navegacion.ts`:** `restanteM()` (largo − avance; 0 después de llegar) y la opción `sinInicio`.
- **`navegacion.ts`, origen fuera de la red** (hallado al probar en el navegador): la ruta del backend empieza en el nodo de la red más cercano, a veces a 30–45 m de la persona, y la guía decía al tiro "Te alejaste de la ruta.". Una sola función arma la línea que se sigue (`puntosDelTrayecto`): `unirTramos(tramos, origen)` y, si tiene al menos un punto y el origen queda a más de 1 m del primero, el origen va al comienzo. La usan `crearNavegacion` y `largoDelTrayecto`, así el resumen, el inicio, "Te llevo a … N metros" y `restanteM` dicen el mismo largo. Una ruta sin puntos sigue sin recorrido.
- **`reparto.ts`:** `escuchando(si: boolean)`: mientras escucha, `libre()` es falso y las frases no urgentes de la cámara se descartan. Sin trayecto (sin reparto), `guia.ts` hace lo mismo con las frases de la cámara.
- **`audio.ts`:** `vozConMemoria(voz)` recuerda la última frase dicha ("repite"): solo si es urgente o la voz no estaba hablando.
- **`almacen.ts`:** `guardarUltimoPerfil` / `leerUltimoPerfil` (clave `rovalia.ultimo-perfil`).
- **`guia.ts`:** el botón grande, el toque doble, `escuchar()`, `atenderPedido`, `buscarDestino` y `ponerTrayecto`.
- **`audio.ts`:** un tono corto de "escuchando". `ReproductorTono` suma `avisoEscucha()`: 1320 Hz, 120 ms.
- **`cerca.js`:** "Guiarme" guarda en `rovalia.ultimo-perfil` el perfil elegido en el selector (`profileSelect.value`), no el de la ruta (las rutas a un lugar de pausa son siempre `neuro`).

## 8. Lo que no cambia

- Las RPC de Supabase no cambian.
- La navegación y la cámara no cambian, salvo lo de §7.

## 9. Límites conocidos

- **Red:** sin conexión, en muchos Android no se entienden los pedidos. La parte 4 lo resuelve con Vosk.
- **Ruido:** con ruido de calle fuerte, el reconocimiento falla más. La lista cerrada y las 3 alternativas ayudan.
- **TalkBack:** el comportamiento del toque doble (§2.2) hay que verificarlo en el celular.
- **Distancia del lugar:** el lugar "más cercano" se elige en línea recta. La ruta real puede ser más larga que la de otro lugar un poco más lejos.

## 10. Pruebas

- **`pedidos.ts`:**
  - unas 30 frases reales, con y sin tildes, mayúsculas ni "por favor";
  - "lugar de pausa" es `ir/pausa`;
  - "pausa" es `pausa`;
  - "pausa la guía" es `pausa`;
  - "silencio" y "detén la guía" son `pausa`; "punto de silencio" es `ir/pausa`;
  - "¿cuánto falta para la parada?" es `cuanto_falta` y "repite lo del baño" es `repite`;
  - "porfa" y un "Rovalia" al comienzo no cambian el pedido;
  - "quiero sentarme" es `ir/banca`;
  - con alternativas, gana la primera entendida;
  - lo desconocido da `no_entendi`.
- **`dobleToque.ts`:**
  - dos toques rápidos y cercanos sí cuentan;
  - lentos (> 350 ms) o lejos (> 40 px), no;
  - un tercer toque no arma otro doble;
  - un click sin `pointerdown` reciente cuenta;
  - un click con `pointerdown` reciente, no, salvo que traiga `detail === 0`.
- **`escucha.ts`:** con un reconocedor falso:
  - un texto llega como `textos`;
  - `no-speech`, `not-allowed`, `network` y `aborted` se traducen;
  - sin API da `no_soportado`;
  - a los 6 s desde `onaudiostart` se detiene (antes del audio, los 6 s no corren);
  - sin audio a los 15 s, aborta con `nada`.
- **`atender.ts`:** cada fila de la tabla de §4.
- **`destinos.ts`:**
  - `lugarMasCercano` elige el más cercano del tipo pedido e ignora los otros tipos, y da null si no hay;
  - el nombre por defecto según el tipo;
  - con fakes del backend: lugar de pausa, otro tipo, sin lugar, ruta vacía, error de red, `sin_ruta`, `fuera_de_area`, `muy_lejos`;
  - una posición que no llega a tiempo da "No sé dónde estás…".
- **`reparto`:** `ultimaFrase` y `escuchando`.
- **`navegacion`:** `restanteM`.
- **Ninguna frase nueva da órdenes.** `todasLasFrasesVoz()` pasa por la misma prueba de la parte 2.
- **En el celular:**
  - el toque doble, con y sin TalkBack;
  - "llévame al punto de silencio más cercano" con red;
  - "cuánto falta" y "repite" durante un trayecto;
  - "pausa" y "sigue";
  - sin red, el aviso de que la voz necesita conexión.
