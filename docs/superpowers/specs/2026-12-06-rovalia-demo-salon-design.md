# Demo del salón: de un punto fijo a varios destinos, con pasos y brújula

Fecha: 2026-12-06 · Rama: `demo-salon` (sale de `guia-trayecto`) · Backend: `ruta_recinto` (PR #14, ya en Supabase)

## 1. Qué es y qué no es

Una página aparte, `salon.html`, para **una** demo en el salón de la hackathon (`recinto = 'auditorio-demo'`). La persona lleva el celular pegado al pecho, pide un destino con dos golpecitos y la voz, y la página la acompaña por los pasillos hasta llegar. Desde ahí puede pedir otro destino.

- **No toca la app.** Ningún archivo de la guía, de Cerca ni del backend cambia. La página solo *importa* módulos que ya existen (golpecitos, escucha, voz). Si la demo se borra, la app queda igual.
- **No es un caso real.** El salón es grande y despejado, sus medidas son estimadas y no hay balizas físicas (ni QR ni nada que el celular vea). La posición sale de contar pasos y leer la brújula **sobre la ruta** que entrega `ruta_recinto`.
- Fuera de alcance: GPS, re-pedir la ruta en vivo si cambian las zonas, corregir la posición por voz, mapa en pantalla.
- **La cámara va siempre encendida** durante la demo para avisar obstáculos (§5 bis), con el mismo modelo y la misma lógica de la guía.

## 2. El escenario de la demo

- **Partida fija:** R1, en el pasillo junto al escenario, mirando hacia el fondo del salón. Se puede cambiar con `?desde=<código>` (baliza `R1`…`R15` o puesto `A1`…`A63`).
- **Varios destinos encadenados:** al llegar, la posición pasa a ser el destino (un código que `ruta_recinto` entiende) y el siguiente pedido sale desde ahí. "Llévame al escenario" vuelve a R1.
- **Distintos escenarios para probar la lógica:**
  - destinos distintos (tabla §4);
  - perfil por URL: `?perfil=normal|neuro|silla|mayor|ciego` (por defecto `normal`); con `neuro` la ruta esquiva la congestión y pasa por la peluquería;
  - el accidente (`accidente-a10`) se prende o apaga desde el panel **entre** dos pedidos: como la ruta se pide en cada pedido, el siguiente ya lo toma en cuenta.

## 3. Flujo

1. **Empezar** (botón grande, el único toque obligatorio): pide en el mismo toque los permisos de movimiento y de orientación (iOS), toma la lectura de la brújula como "mirando al fondo" y dice: «Estás junto al escenario, mirando hacia el fondo del salón. Con dos golpecitos en la parte de atrás del celular, dime adónde quieres ir.»
2. **Dos golpecitos** (o el botón "Hablar", respaldo para el presentador) abren la escucha de 6 s (`crearEscucha` de la guía).
3. **Destino:** el texto se pasa por la tabla de §4. Si no calza: «No conozco ese lugar del salón. Puedes pedir la zona silenciosa, la peluquería, el escenario o un puesto, como el A 47.»
4. **Ruta:** `ruta_recinto(recinto, origen, destino, perfil)` por `fetch` a la RPC de Supabase (misma URL y clave publicable que `cerca/backend.ts`, sin importarlo). Dice: «Vamos a {nombre}, a {largo} metros. {primer tramo}.» Errores: `sin_ruta` → «No encontré un camino hasta ahí.»; red → «No pude pedir la ruta. Intenta de nuevo.»
5. **Seguimiento** (§5) con frases (§6) hasta llegar.
6. **Llegada:** «Llegaste a {nombre}.» La posición pasa a ser el código del destino. Se puede pedir otro destino en cualquier momento: un pedido nuevo reemplaza la ruta actual y sale desde el punto de la ruta más cercano a `d` que tenga código (el origen de la ruta si no hay otro). Dos golpecitos mientras escucha no la cortan (ver §5 quater).

## 4. Destinos (tabla solo de la demo)

El texto reconocido se pasa a minúsculas y sin tildes. Se prueba en este orden:

| Si el texto tiene… | Destino | Código para `ruta_recinto` | Nombre que dice |
|---|---|---|---|
| "silencios" y "escenario" | zona silenciosa del escenario | `R13` | la zona silenciosa del escenario |
| "silencios" | zona silenciosa | `A46` | la zona silenciosa |
| "peluquer" | peluquería con protocolo | `A13` | la peluquería |
| "escenario", "inicio" o "partida" | punto de partida | `R1` | el escenario |
| "puesto" o "a" seguido de un número 1–63 ("a 47", "a47", "puesto 47") | ese puesto | `A<n>` | el puesto A {n} |

Los números llegan en cifras desde el reconocimiento de voz en español; los números escritos en palabras no se interpretan.

## 5. Seguimiento: pasos y brújula sobre la ruta

**Plano.** `ruta_recinto` devuelve `puntos` con `x` (del escenario hacia el fondo) e `y` (hacia abajo en el plano), en metros. Mirando al fondo, `+y` queda a la derecha. El rumbo de un tramo en el plano es `atan2(dy, dx)` en grados, en sentido horario desde "hacia el fondo".

**Brújula.** `deviceorientation`: en iOS `webkitCompassHeading`; en otros, `deviceorientationabsolute` con `360 − alpha`. Rumbo de la persona en el plano = lectura actual − lectura al tocar Empezar. Se suaviza con un promedio circular de las últimas lecturas (~0,5 s).

**Pasos.** Con el celular parado al pecho, el eje y del celular queda vertical: de `devicemotion` (aceleración sin gravedad) se toma `y`, se filtra paso bajo a 3 Hz y cada máximo sobre 0,3 m/s², con al menos 350 ms entre pasos, es un paso. Un salto de ≥ 3 m/s² entre dos lecturas es un golpe: borra los pasos de los últimos 800 ms (la mano que va a golpear mueve el celular) y no deja contar pasos en los 700 ms siguientes; por eso cada paso se confirma 800 ms después. Con la grabación real: quieto 2 pasos en 20 s, caminando 35 en 45 s. Mientras escucha, los pasos no avanzan. El largo de paso (0,65 m, `?paso=`) se calibra en el ensayo: absorbe tanto el largo real como los pasos que el detector no ve.

**Avance sobre la ruta.** No se calcula una posición libre: la persona está en algún punto de la ruta, a `d` metros del inicio.
- Cada paso suma el largo de paso a `d` **si** el rumbo de la persona está a ≤ 60° del rumbo del tramo actual.
- Si no, el paso no avanza y cuenta como desviado. Con 4 pasos desviados seguidos se describe hacia dónde sigue el camino (§6) y el conteo vuelve a cero.
- `d` nunca pasa del largo de la ruta.

**Pantalla.** La última frase en grande y una línea chica para el presentador: pasos, `d` / largo, rumbo.

## 5 bis. Cámara: obstáculos mientras se camina (agregado tras la primera prueba en el iPhone)

La cámara trasera se abre al tocar Empezar y queda encendida. Cada cuadro pasa por el modelo del celular (`DetectorLocal` con `modelos/guia.onnx`) y por `crearGuia().decidir` de la guía, importados sin modificarlos:

- **Pitido de proximidad** (`crearTono`): suena siempre que `decidir` lo pida, salvo mientras escucha.
- **Frases:** solo las de obstáculos que la guía marca `urgente` (algo en el camino, cerca, o algo que tapa la cámara); cortan lo que se esté diciendo. Las demás descripciones se callan para no tapar las indicaciones de la ruta.
- Un cuadro que falla no detiene nada; tras varios fallos seguidos se dice una vez «La cámara no está funcionando; sigo con los pasos.» y se apaga.
- Con el modelo corriendo, las lecturas del sensor llegan en ráfagas: pasos y golpecitos usan la hora reconstruida (`crearRelojLecturas`).

## 5 ter. Lo que cambió tras la primera prueba en el iPhone

En la prueba, la guía dijo «Vamos al puesto A 10…» y no dijo nada más: 33 pasos contados, 0,0 m avanzados, rumbo −103° (el camino salía a la derecha, +90°). Sin datos de qué pasó después, se corrigen las dos dependencias de cómo se sostiene el celular y se agrega diagnóstico:

- **Pasos en cualquier posición:** la aceleración se proyecta sobre la vertical (la gravedad = `accelerationIncludingGravity − acceleration`) en vez de usar el eje y del celular, que solo es vertical con el celular parado.
- **Rumbo de la cámara, no de la brújula:** el rumbo sale de `alpha`, `beta` y `gamma` (hacia dónde apunta la cámara trasera, proyectado al suelo; con el celular casi plano, hacia dónde apunta su borde de arriba). No depende del magnetómetro ni de `webkitCompassHeading`, que con el celular vertical no es confiable. Como el rumbo es relativo a la lectura al tocar Empezar, no importa que `alpha` no sea absoluto.
- **Diagnóstico en la línea del presentador:** segundos desde la última lectura del sensor, pasos desde que se pidió la ruta (avanzados / desviados).

## 5 quater. Lo que dice la persona va primero

Pedido del equipo: si la persona habla puede ser algo urgente, así que su pedido manda sobre la ruta y la cámara.

- Dos golpecitos (o el botón) abren la escucha **en cualquier momento**: callan la voz y el pitido, y dejan obsoleta una búsqueda de ruta en curso.
- Mientras escucha, otro golpecito o toque **no corta** lo que está diciendo.
- Desde que pide hablar hasta que **termina la respuesta** a su pedido (la ruta nueva, «No conozco…», un error), la cámara no habla (el pitido vuelve al cerrar el micrófono). Si iOS no avisa el fin de la respuesta, la cámara vuelve a hablar a los 10 s.
- Mientras escucha y mientras busca la ruta, los pasos no cuentan (la ruta vieja no habla encima de la respuesta). Al sonar la respuesta los pasos ya cuentan en la ruta nueva, y sus frases se dicen después.

## 5 quinquies. Segunda prueba en el iPhone (07:24)

La pantalla mostró que el seguimiento funcionaba (10 pasos avanzan, 0 desviados, 6,5 / 25,8 m) pero la guía callaba y la cámara quedaba congelada:

- **Tramos largos en silencio:** solo se hablaba en giros, avisos y llegada. Ahora, sin otra frase en 1,5 m (pedido del equipo), se dice «Vas bien; faltan N metros.» (no a menos de 2 m del final). Si la voz está ocupada, la confirmación se descarta: encolada diría una distancia vieja.
- **Cámara congelada:** iOS pausa el video al abrir el micrófono y el modelo miraba siempre el mismo cuadro. Se reanuda el video al cerrar la escucha y al pausarse; si los cuadros salen idénticos 2 s (una cámara viva siempre tiene ruido) o la pista terminó, se reabre (`abrirCamara`). La línea del presentador dice `cámara on (reabierta N)`.

## 5 sexies. Tercera prueba: la cámara ya no se congela, pero no suena nada después de la primera frase

El seguimiento y la cámara funcionan; la voz no. Causa probable: tras usar el micrófono, la síntesis del iPhone queda "hablando" sin decir nada, y todo lo que se le encola espera para siempre (las confirmaciones, además, se descartaban porque la voz parecía ocupada). `salon/voz.ts` ahora tiene **su propia cola** y le pasa a la síntesis una frase a la vez:

- Antes de cada frase, si la síntesis dice estar ocupada (y nada nuestro suena), se la cancela: como la guía con lo urgente.
- El fin de una frase es lo primero que pase: el aviso `onend`, que la síntesis deje de decir que habla (se mira cada 250 ms), o un tiempo máximo según el largo.
- Un giro, un aviso o la llegada cortan un «Vas bien» que esté sonando; un aviso urgente de la cámara no lo repite.
- La línea del presentador muestra `voz N sonaron / N fin / N sin fin / cola N`: si «sonaron» sube y no se oye nada, el problema es el audio del celular (volumen, modo silencio), no la guía.

## 5 septies. Tres niveles de prioridad (pedido del equipo)

De mayor a menor: **1. la voz de la persona**, **2. los obstáculos** (bloquean el avance), **3. la guía hacia el destino**. Lo de arriba corta y posterga lo de abajo, y los niveles 1 y 2 pueden cambiar la ruta (y con ella la guía).

1. **Voz** (§5 quater): ya cumple.
2. **Obstáculos sobre la guía:**
   - **Se dice todo obstáculo en el camino**, cerca o a unos pasos: «X en el camino.» y «Algo muy cerca al frente.» de `decidir` (antes solo las urgentes). Cortan las frases de la ruta, que se repiten después. Las descripciones del entorno («Silla a la izquierda, lejos.») y «Pasaste la puerta.» no se dicen.
   - **Mientras rodea un obstáculo, la guía espera:** mientras pita el obstáculo y hasta 4 s después, los pasos fuera del rumbo del tramo no cuentan como desvío (no hay «El camino sigue…») y no hay «Vas bien». Los giros, los avisos y la llegada sí se dicen.
   - **Un bloqueo cambia la ruta (opción 1, elegida):** las zonas dinámicas de `recinto_zonas` (accidente, congestiones) se prenden y apagan desde el panel durante la demo. La página las lee cada 3 s (REST con la clave publicable; `ruta_recinto` ya las evita). Si cambian mientras hay una ruta en curso, pide de nuevo la ruta desde el punto con código más cercano al destino de siempre; si el camino que queda es otro, dice el `mensaje` de la zona que se prendió (p. ej. «Hay un accidente en el pasillo. La ruta lo rodea.») y «El camino cambió: quedan N metros; sigue {lado}.» como aviso de nivel 2 (corta la ruta vieja). Si cambió pero el camino es el mismo, no dice nada. Nunca durante el nivel 1: si la persona está pidiendo algo, espera a que termine la respuesta.
3. **Guía:** la de siempre; cede ante 1 y 2.

**Ajustes tras la revisión de código:**

- **Obstáculos:** solo lo cercano (urgente o «Algo muy cerca al frente.») corta la ruta. «X en el camino.» a unos pasos va apenas termine la frase que suena, antes de la ruta encolada; si cortara siempre, en un salón lleno un giro no alcanzaría a decirse. «Rodeando» cuenta solo los avisos cercanos y el pitido rápido (pulsos de 400 ms o menos, o continuo). Un obstáculo que aparece mientras la persona pide algo se dice al terminar, si sigue pitando. Mientras escucha, la cámara no mira (reabrirla podría cortar la escucha).
- **Bloqueos:** la ruta nueva se pide desde el **último punto con código ya pasado** y se conserva lo caminado desde él, hasta donde la ruta nueva coincide con la vieja: la posición no salta. «Mismo camino» compara los puntos (no solo las balizas). Si no hay otro camino, se dice y se deja de guiar por el bloqueado. Si mientras se pedía la ruta la persona llegó o pidió otra cosa, no se cambia nada y se revisa en la próxima vuelta.
- **Voz (Safari):** tras un `cancel()`, la frase siguiente se pide 150 ms después; un fin o error que llega antes de que la frase empiece (y enseguida de pedirla) es de la cortada y se ignora; una frase que nunca empezó se pide otra vez, una sola.
- **Escucha:** si no termina en 25 s, se da por fallida («No pude escucharte…»).

**Segunda revisión:**

- **Posición para un pedido nuevo:** sale del último código ya pasado (el error queda detrás de la persona, nunca adelante), del destino si llegó, o de donde quedó si un bloqueo cortó la ruta (antes volvía al escenario).
- **Bloqueo detrás de la persona:** si ya pasó el punto donde la ruta nueva se separa de la vieja, se pide también desde el próximo código por delante; si desde ahí el camino sigue igual, no se dice nada. Límite que queda: si lo de adelante sí cambió, la ruta nueva la lleva de vuelta al punto donde se separan (con balizas tan espaciadas no hay un punto mejor desde donde pedir).
- **Voz:** una frase solo se pide otra vez si la síntesis nunca dijo estar hablando (iOS a veces no avisa ni el comienzo ni el fin de una frase que sí sonó).
- **Cuarta prueba en el iPhone (bitácora):** la síntesis empieza cada frase (`onstart`) pero **nunca** avisa el fin, ni siquiera de la bienvenida, y sigue diciendo que habla (7 sonaron / 0 fin). Cada frase esperaba el tiempo máximo (2 s + 110 ms por letra), los giros salían segundos tarde y los «Vas bien» se descartaban por voz ocupada. Ahora, si la síntesis nunca avisó un fin y ya venció una frase, cada frase se da por dicha en lo que tarda decirla (400 ms + 70 ms por letra + 250 ms por signo).
- **Quinta prueba:** "después que empieza el camino, las indicaciones y los obstáculos se dejan de escuchar, y cuando logra hablar se interrumpe rápidamente". Las frases empiezan (bitácora) pero no se oyen: probable sesión de audio de iOS en "grabar y reproducir" tras el micrófono (sale por el auricular o muy baja). Con `?audio=parlante`, tras escuchar se pide `navigator.audioSession.type = "playback"` (antes de escuchar, "auto"); la bitácora muestra el estado de la sesión. La duración estimada se hizo más holgada (900 ms + 85 ms por letra + 300 ms por signo).
- **Obstáculo guardado:** conserva si era cercano (o se vuelve cercano si ahora pita rápido) al decirse después de lo que pidió la persona.
- **Séptima prueba:** con `?pitido=no` "no se corta el audio y recibo instrucciones". El pitido de proximidad (Web Audio) era lo que cortaba la voz en el iPhone. Ahora viene **apagado**; se enciende con `?pitido=si`. Los obstáculos se siguen diciendo con voz, y «rodeando» sigue contando el pitido rápido que la guía calcula aunque no suene.

## 5 octies. Indicaciones más claras (séptima prueba: "no son tan claras como para llegar al destino")

En R1 → peluquería (A13): 15,6 m al frente hasta R4, giro a la izquierda y 4,2 m. Lo que faltaba: «Vas bien» contaba los metros hasta el final y no hasta el giro; el giro se anunciaba 1,5 m antes del cruce sin un «ahora»; nada decía cuándo ya se giró lo suficiente (60° de tolerancia lleva en diagonal contra los puestos), y la llegada no decía de qué lado está el lugar. Cuatro cambios, todos en `recorrido.ts` (puro) y su uso en `salon.ts`:

- **A. Cuenta regresiva al giro.** Con un giro por delante, la confirmación dice «Vas bien; en {n} metros giras {lado}.» (sin giro, «Vas bien; faltan {n} metros.»; no a menos de 1 m del giro). A 3 m del giro, una frase que no se descarta: «En 3 metros giras {lado}.» (no se dice si el plan del comienzo ya lo cubría: el giro estaba a 3 m o menos). En el cruce estimado (a medio paso): «Ahora, gira {lado}.» Si la persona dobla antes (a 1,5 m o menos del cruce y ya en el rumbo nuevo), se pasa el cruce y se dice «Ahí. Sigue derecho.».
- **B. Guía mientras gira (brújula, sin pasos).** Tras pedir un giro («Ahora, gira…», el comienzo o el cambio de camino que empiezan girando, o «El camino sigue…» por desvío), la ruta queda «girando» hacia el rumbo del tramo. Con cada lectura de la brújula: a 20° o menos, «Ahí. Sigue derecho.» y deja de girar; si no, cada 2,5 s una corrección que se puede perder: «Un poco más {lado}.» (hasta 60°), «Gira {lado}.» (hasta 150°) o «Date vuelta.». Solo con la voz libre, sin obstáculo que rodear y fuera de la escucha; sin brújula no hay guía de giro.
- **C. Llegada con lado.** Al empezar se pide `plano_recinto` una vez y se guarda el centro de cada puesto. Al llegar, el lado del puesto respecto del rumbo del último tramo (no de la brújula: es hacia donde la ruta deja mirando): «Llegaste: {nombre} está {lado}.». Sin puesto (balizas: escenario) o sin plano, «Llegaste a {nombre}.».
- **D. El plan completo al comienzo.** «Vamos a {nombre}, a {largo} metros. {plan}» con plan = primer tramo («Camina derecho unos {n} metros» / «Gira {lado} y camina unos {n} metros» / «Date vuelta y camina…») y cada giro siguiente («; ahí giras {lado} y caminas unos {n} metros más»), hasta tres tramos («; después te sigo indicando»). El cambio de camino usa el mismo plan desde donde va: «El camino cambió: quedan {n} metros. {plan}».
- **Ajustes de la revisión:** se avisa solo el próximo giro (dos giros cerca no se cruzan), y si al pasar un cruce antes de tiempo ya toca el siguiente, solo «Ahora…». La guía del giro mira la brújula aunque la voz hable: «Ahí» sale igual (corta una corrección); las correcciones esperan 2,5 s de voz libre. Tras 3 pasos que avanzan en el rumbo pedido (a 60° o menos) deja de corregir: la referencia de la brújula puede estar corrida unos grados y no debe insistir todo el tramo. Sin brújula, no hay guía del giro. Un giro en el último metro no se dice, y el lado al llegar se mide desde el tramo de 1 m antes del final. Un plan cuyo primer tramo mide menos de 0,5 m (cambio de camino justo antes de un giro) empieza por el giro, que ya no se repite. El centro del puesto se consulta al llegar (el plano puede tardar más que la ruta).


## 5 nonies. Un obstáculo que bloquea el camino cambia la ruta (octava prueba)

"Cuando hay un obstáculo no recalcula sino que a medida que uno se acerca deja de avisarlo y uno le pasa por arriba; en esos casos debe recalcular la ruta y guiar a la persona por otro lado."

**Por qué dejaba de avisar.** La guía dice «{Cosa} en el camino.» una vez, al entrar al camino; la cercanía la daba el pitido, que se apagó en la séptima prueba porque cortaba la voz. Sin pitido, después de la primera frase no se oía nada más.

**Lo nuevo** (todo en `web/src/salon/`; ni la guía ni el backend cambian):

- **«Alto».** Cuando el obstáculo del camino queda cerca (el pitido que la guía calcula, aunque no suene, a 400 ms o menos): «Alto. {Cosa} muy cerca.», urgente, una vez por acercamiento (se olvida si deja de estar cerca 1 s). {Cosa} es la del último «… en el camino.» («Algo» si no hubo).
- **Bloqueo.** Si sigue cerca 2,5 s seguidos con una ruta en curso, el camino está bloqueado: se busca otro. No más de un bloqueo cada 8 s (la persona se está dando vuelta y la cámara todavía lo ve).
- **Desvío en el celular.** `ruta_recinto` no permite excluir un tramo, así que el desvío se calcula en el celular sobre el grafo de `plano_recinto` (nodos y tramos, que ya se pide al empezar para el lado de la llegada), con los mismos costos del backend (`costo_tramo_recinto`: el largo por 1 + severidad × factor de cada zona activa a `margen_zona_m` o menos del punto medio; un accidente de severidad 1 excluye el tramo). El tramo bloqueado es el que queda 1,5 m adelante sobre la ruta, y se recuerda 3 minutos (los desvíos siguientes tampoco pasan por ahí). La ruta nueva parte de donde va la persona: de vuelta al punto anterior, o hacia el próximo punto si el bloqueo está más allá.
- **Frases.** «Camino bloqueado. Vamos por otro lado: quedan {n} metros. {plan}» (el plan de §5 octies: «Date vuelta y camina unos 3 metros; ahí giras…», con la guía del giro). Sin otro camino: «Camino bloqueado y no hay otro. Pasa con cuidado por un lado, o espera.».
- **Por dónde sale.** Si el obstáculo está en el tramo por el que va, sale hacia atrás. Si el tramo al alcance de la cámara es el siguiente, solo sigue hasta el próximo punto si este está a 0,75 m o menos (la cámara ve «cerca» a un metro o más: el obstáculo está pasado el punto); si no, el obstáculo puede estar antes: se cierran los dos tramos y sale hacia atrás.
- **Sin bloqueos encadenados.** Solo hay bloqueo si la persona mira hacia donde sigue la ruta (lo que ve la cámara está en el camino). Tras decir un desvío no hay otro hasta que termine la frase (lo que tarda decirla) y pasen 5 s para empezar a moverse; sin otro camino, no se repite en 30 s. Mientras tanto la guía del giro funciona enseguida («rodeando» no cuenta en los 8 s tras un bloqueo).
- **Límites aceptados.** El desvío no trae los avisos de la ruta («A la altura de…»). Si después cambia una zona del panel, la ruta se pide otra vez al backend, que no sabe del obstáculo. Una persona parada 2,5 s cerca y al frente cuenta como bloqueo.


## 5 decies. Si la persona se sale del camino (tercera prueba en el salón)

"No detecta si se desvía o si uno se va a otro lado": la ruta solo contaba los pasos que avanzan por ella; los demás se perdían, y el punto de llegada ya no coincidía con el destino.

- **Posición real.** `extravio.ts` suma como vector en el plano cada paso que no avanza por la ruta (a más de 60° del tramo) y la parte de costado de los que avanzan torcidos (a más de 30°). Si la persona vuelve, el vector se achica solo. Sin brújula no se lleva.
- **Otra ruta desde donde está.** A 2 m o más del camino (`FUERA_M`), con la fase libre: la posición real es la de la ruta más el vector; `desvio` calcula el camino desde ahí, entrando al plano por uno de los 3 nodos más cercanos, sin los tramos bloqueados por obstáculos. Se dice «Te saliste del camino. Vamos desde donde estás: quedan N metros. {plan}» y corta lo que quedaba de la ruta vieja. Sin plano o sin camino, sigue como antes («El camino sigue…»).
- **Límites aceptados.** El error de la brújula y del largo del paso se acumula; el tramo desde donde está hasta el primer nodo es en línea recta (puede cruzar puestos: la cámara avisa); la ruta nueva no trae avisos «A la altura de…».

## 5 undecies. Sillas que tapan el camino y cambios más pausados (cuarta prueba en el salón)

"No toma en cuenta sillas que tapen el camino y hay que recalcular, y va muy rápido cambiando la seña."

- **Por qué la silla no bloqueaba.** El bloqueo pedía el obstáculo «cerca» (caja de más de medio cuadro) 2,5 s. Con el celular en el pecho una silla nunca llega a eso: al acercarse se sale del cuadro por abajo. Esto corrige §5 nonies.
- **Al frente basta.** Un obstáculo del camino con caja de 0,3 del cuadro o más (pitido de 755 ms o menos), visto 1,5 s seguidos (un hueco de hasta 1 s no corta) mirando hacia donde sigue la ruta, bloquea el camino. «Alto. … muy cerca.» sigue siendo solo para «cerca». Una persona solo bloquea si queda cerca: se mueve sola, y en un salón con gente la ruta cambiaría sin parar.
- **Dónde está el bloqueo.** Lo que se ve al frente está a unos 2,5 m sobre la ruta (antes 1,5); se puede seguir hasta el próximo punto si está a 1,5 m o menos (antes 0,75).
- **Cambios más pausados.** Tras cualquier cambio de ruta (obstáculo o salirse del camino) no hay otro hasta que termine la frase y pasen 8 s (antes 5, y salirse no esperaba). Las correcciones del giro van cada 4 s (antes 2,5).

## 5 duodecies. Avance exacto y alerta de desvío (quinta prueba en el salón)

"Depurar lo exacto de las instrucciones, que detecte bien si el usuario se está desviando y levante esa alerta."

- **Avance por el rumbo real.** Un paso caminado torcido avanza por el tramo solo `paso × cos(diferencia)` (antes, entero hasta 60°: a 45° contaba 30 % de más). Sin brújula, entero. Lo de costado se suma al desvío desde 20° (antes 30°).
- **Alerta temprana.** A 1 m del camino (`ALERTA_M`; dos pasos hacia un lado), una vez: «Te estás desviando. El camino queda {a tu izquierda | a tu derecha | detrás de ti}.» (o «Te desviaste un poco. Sigue así para volver al camino.» si ya va hacia él). Solo con la fase libre y sin rodear un obstáculo.
- **Vuelta.** Al quedar a 0,4 m o menos: «Bien, volviste al camino. {Sigue derecho. | Ahora gira a tu … | Ahora date vuelta.}», y la brújula guía ese giro. Mientras está avisado no se dice «El camino sigue…».
- **Otra ruta** recién a 2,5 m (antes 2): entre la alerta y el cambio hay margen para corregir.
- **Escucha.** Tras cortar la voz se esperan 0,3 s antes de abrir el micrófono; si el reconocedor termina sin nada en menos de 4 s, se abre de nuevo (hasta 2 veces).

## 5 terdecies. Locales con nombre

El plano del salón cambió (`plano_recinto`, 2026-12-06): 19 puestos tienen nombre y rubro; la peluquería pasó de A13 a A5 y la zona silenciosa de A46 a A47 (hay otra en A60). Reemplaza la lista de destinos de §3.

- **Tabla en `destinos.ts`**, a mano (si el plano cambia, se cambia): A3 Taller de Robótica, A5 Peluquería Calma, A7 Librería Página Viva, A16 Café Aromo, A20 Panadería La Espiga, A24 Empanadas La Fonda, A26 Libros del Sur, A28 Pan de Masa Madre, A30 Completos El Andén, A34 Electro Chispa, A36 Enfermería, A39 Óptica Mirada, A45 Perfumería Brisa, A48 Cajero automático, A54 Joyería Cuarzo, A56 Tienda Patitas, A59 Punto de carga de celulares, A61 Zapatería Paso Firme, A63 Arcade Ficha; y la mesa del staff, que no es un puesto: se va a R12, el punto con código que tiene al lado.
- **Cómo se pide.** Por las palabras del nombre (valen 2 cada una) o por el rubro y sinónimos (1): «la panadería» es La Espiga y «pan de masa madre» la otra; «quiero comer» va a la primera de comida. Las palabras de 5 letras o más valen por su comienzo («peluquero», «cargar el celular»). Con empate, la primera de la tabla. La respuesta dice el nombre del local, así la persona sabe cuál entendió.
- **Sin cambios:** zona silenciosa (ahora A47), la del escenario (R13), el escenario (R1) y los puestos por número.

## 6. Frases (describen, no ordenan)

Dirección relativa = rumbo del tramo − rumbo de la persona, en (−180°, 180°]: |a| ≤ 30° «al frente», 30°–150° «a tu derecha» / «a tu izquierda», más de 150° «detrás de ti».

| Cuándo | Frase |
|---|---|
| Al recibir la ruta | «Vamos a {nombre}, a {largo} metros. {plan}» (§5 octies D) |
| 3 m antes de un punto donde el camino gira más de 30° | «En 3 metros giras {a tu izquierda / a tu derecha}.» |
| En el cruce estimado | «Ahora, gira {a tu izquierda / a tu derecha}.» |
| Ya en el rumbo pedido (brújula) | «Ahí. Sigue derecho.» (correcciones mientras gira: §5 octies B) |
| Al alcanzar el `a_m` de un aviso | «A la altura de {puesto}: {mensaje}» (`mensaje` tal cual viene de la ruta) |
| 4 pasos desviados | «El camino sigue {dirección}.» |
| `d` ≥ largo − 1 m | «Llegaste: {nombre} está {lado}.» o «Llegaste a {nombre}.» (antes, los avisos que quedaban sin decir) |

Cada frase se dice una vez por ruta. Si dos coinciden, el giro va antes que el aviso.

## 7. Código

Archivos nuevos (nada más cambia, salvo una entrada en `vite.config.ts`):

- `web/salon.html`: botón Empezar, botón Hablar, frase grande y línea del presentador.
- `web/src/salon/destinos.ts`: la tabla de §4 (`destinoDe(texto) → {codigo, nombre} | null`).
- `web/src/salon/pasos.ts`: detector de pasos (`crearDetectorPasos() → leer(t, x, y, z): boolean`).
- `web/src/salon/rumbo.ts`: rumbo en el plano y dirección relativa (funciones puras).
- `web/src/salon/recorrido.ts`: avance sobre la ruta y frases que tocan en cada paso (puro: entra un paso con su rumbo, salen frases).
- `web/src/salon/ruta.ts`: `fetch` a `ruta_recinto` y frases de error.
- `web/src/salon/salon.ts`: une sensores, escucha, voz y pantalla. La voz es la síntesis del navegador con `elegirVoz` de la guía y las frases **se encolan** (`crearVoz` descarta una frase si otra está sonando, y en la demo cada una importa).

Importa sin modificar: `guia/golpecitos.ts` (`sensorGolpes`, `crearRelojLecturas`, `intervaloMs`), `guia/escucha.ts` (`crearEscucha`, `fraseDeErrorEscucha`), `guia/audio.ts` (`elegirVoz`).

## 8. Pruebas

- `destinos`: cada fila de la tabla, variantes ("llévame a la zona silenciosa", "puesto a 47", "A47"), y fuera de rango ("a 70") → null.
- `pasos`: grabación real: "quieto" ≤ 2, "caminar" (45 s) entre 30 y 40, "caminar-dobles" ≥ 30, "quieto-dobles" ≤ 12; oscilación sintética a 1,8 Hz → 17 en 10 s; débil → 0; un golpe resta pasos.
- `rumbo`: casos de cada cuadrante y el corte en ±180°.
- `recorrido`: con la ruta real R1 → A47 (14,7 m: sale hacia la derecha por x = 2,2 hasta y = 9,0, ahí gira a la izquierda hacia el fondo; aviso de la zona silenciosa en A46 a 13,2 m):
  - avanza solo con pasos alineados;
  - dice el giro 1,5 m antes del cruce, una vez;
  - dice el aviso de la zona silenciosa al alcanzar su `a_m`;
  - 4 pasos desviados → «El camino sigue …»;
  - llega y no pasa del largo.
- Sin pruebas de pantalla: se verifica en el navegador con sensores simulados y luego en el iPhone.

## 9. Publicación

Preview de Cloudflare Pages: `npx wrangler@4 pages deploy dist --project-name rovalia-guia --branch salon` → `https://salon.rovalia-guia.pages.dev/salon`. Producción no se toca.

## 10. Riesgos

- **Brújula del iPhone en vertical:** si `webkitCompassHeading` no sigue a la cámara con el celular parado, el rumbo falla. La línea del presentador muestra el rumbo para verlo en el ensayo; respaldo: `?brujula=no` avanza con cada paso sin revisar el rumbo (sin avisos de desvío).
- **Medidas estimadas del salón y largo de paso:** los avisos pueden caer uno o dos metros antes o después. Se ensaya una vez en el salón y se ajusta `?paso=`.
- **Metal y equipos** desvían la brújula: el umbral de 60° y los 4 pasos dan margen.
