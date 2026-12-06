# Guía con trayecto: de origen a destino por GPS

Fecha: 2026-12-06. Se suma a la guía por cámara (`2026-12-06-rovalia-guia-camara-describe-todo-design.md`) y a Trayectos de Cerca (`web/src/cerca/`). Es la primera parte de un pedido más grande:

1. **Lanzar la guía con un trayecto** (este spec).
2. **Navegación por GPS sobre la ruta** (este spec).
3. Comandos por voz, como "llévame al punto de silencio más cercano" (spec aparte).
4. Funcionamiento sin conexión de los puntos de interés y del mapa (spec aparte).

## 1. Por qué

La guía por cámara se usará cuando la persona eligió un origen y un destino en Trayectos. Hoy no sabe nada del trayecto: avisa obstáculos, pero no lleva a ningún lado. Trayectos calcula la ruta accesible con la RPC `ruta` de Supabase, pero solo la dibuja en el mapa: no da indicaciones.

Decisiones del equipo (2026-12-06):

- **GPS siempre, cámara opcional.** La navegación funciona con el celular guardado. Si la persona enciende la cámara, se suman los avisos de obstáculos y el pitido.
- **Qué dice durante el trayecto:**
  - los giros;
  - la llegada;
  - cuando la persona se aleja de la ruta.
  - No dice los lugares de pausa del camino, ni los tramos sin información, ni el avance periódico.
- **Los giros se calculan en el celular** a partir de la línea de la ruta que ya devuelve `ruta`:
  - Así funcionan sin conexión una vez guardado el trayecto, y no se toca Supabase.
  - Se descartó una función SQL de maniobras, porque necesita conexión.
  - Se descartó una API externa de navegación (Google, OSRM), porque su ruta no sería la accesible del perfil.

## 2. Lanzar la guía

- En Cerca → Trayectos, cuando hay un resultado (por "Calcular con Rovalia" o por "Pausa más cercana"), aparece un botón grande **"Guiarme"**.
- **Al tocarlo, se guarda el trayecto en el celular** (IndexedDB, base `rovalia`, almacén `trayectos`) y se abre `guia.html?trayecto=<id>`. Se guarda lo siguiente:

  ```ts
  type TrayectoGuardado = {
    id: string;                      // crypto.randomUUID()
    creadoEn: number;                // Date.now()
    perfil: string;
    origen: Coordenada; origenNombre: string;
    destino: Coordenada; destinoNombre: string;
    tramos: Coordenada[][];          // la geometría de cada feature de ruta.geojson, en el orden de la ruta
    largoM: number;
  };
  ```

  - Se guardan los últimos 5 trayectos; el más viejo se borra.
- **El módulo `web/src/trayecto/almacen.ts`** expone `guardarTrayecto(t)` y `leerTrayecto(id)`. Lo usan Cerca y la guía (mismo origen web, también dentro de la app Android).
- **`guia.html` sin `?trayecto`** funciona como hoy: solo cámara.
- **`?trayecto=<id>` que no existe** (link viejo, otro celular): la guía abre solo con la cámara y dice "No encontré el trayecto. Prepáralo en Trayectos.".

## 3. Pantalla de la guía con trayecto

- **Arriba, el resumen:** "Hacia Biblioteca de Providencia · 850 m".
- **El botón grande** dice **"Empezar trayecto"** y después **"Pausar trayecto"**. El gesto habilita la voz y el audio, y pide la ubicación.
- **Un segundo botón, "Encender cámara" / "Apagar cámara"**, suma o quita la detección de obstáculos de hoy (§2 del spec "describe todo").
- **La frase visible y la región `aria-live`** son las mismas de hoy.
- **Mientras el trayecto está activo**, se pide mantener la pantalla encendida con `navigator.wakeLock.request("screen")`. Si el navegador no lo permite, se sigue sin él.

## 4. La ruta como una sola línea (`web/src/guia/trayecto.ts`, puro)

**Coordenadas locales.** Las coordenadas `[lon, lat]` se pasan a metros con una proyección equirectangular centrada en el origen (x = este, y = norte). El área es chica (Providencia y Las Condes), así que el error es despreciable.

**Unir los tramos.**
- Los tramos vienen en el orden de la ruta, pero cada uno puede venir al revés, porque pgRouting es no dirigido.
- Se arma una polilínea así:
  - El primer tramo se orienta de modo que su punto inicial sea el más cercano al origen.
  - Cada tramo siguiente se invierte si su último punto está más cerca del final de la polilínea que su primer punto.
- Se quitan los puntos repetidos (a menos de 0,5 m del anterior).

**Giros.**
- **Rumbo de cada segmento:** se calcula en grados, de 0 a 360, con 0 = norte.
- **Cambios en pocos metros:** los cambios de rumbo dentro de **15 m** (`JUNTAR_GIRO_M`) se suman en un solo giro, ubicado en el vértice donde empieza el cambio. Así, una esquina dibujada con 3 vértices cuenta como un giro.
- **Cuándo cuenta:** solo si la suma es de **35°** o más (`GIRO_MIN_GRADOS`). Una curva suave no es giro.
- **Lado:** positivo es a la derecha, negativo a la izquierda.
- **Segmentos cortos:** los de menos de 3 m no definen rumbo (ruido de OSM). Se usa el siguiente.
- **Salida:** `Giro = { distanciaM: number; lado: "derecha" | "izquierda" }`, donde `distanciaM` es la distancia sobre la ruta desde el inicio.

**Posición sobre la ruta.**
- `proyectar(linea, punto, desdeM)` devuelve `{ distanciaM, alejamientoM, puntoMasCercano }`:
  - `distanciaM`: cuánto se avanzó sobre la ruta.
  - `alejamientoM`: la distancia en línea recta de la persona a la ruta.
- **Solo busca hacia adelante:** busca desde `desdeM − 10 m` hasta `desdeM + 200 m`. Así, una ruta que vuelve por la misma vereda no hace saltar la posición hacia atrás ni hacia adelante.
- **Si en esa ventana nada queda a menos de 25 m**, busca en toda la ruta, pero solo si la persona estaba alejada de la ruta (vuelve en otra parte) o si todavía no se ubicó (primera lectura buena). Si no, se mantiene el avance: un salto del GPS no lo mueve lejos ni da por dichos los giros del medio.

## 5. Qué dice y cuándo (`web/src/guia/navegacion.ts`, puro)

`crearNavegacion(trayecto)` devuelve `{ decidir(lectura, ahoraMs, puedeHablar): MensajeNav; pendiente(): boolean }`:
- `lectura = { punto: Coordenada; precisionM: number; rumboMarcha: number | null; rumboBrujula: number | null }`;
- `MensajeNav = { frase: string | null }`.

Igual que `orientacion.ts`, describe y nunca ordena.

### 5.1 Lecturas

- **Lecturas imprecisas:** se ignoran las de precisión peor que **25 m** (`PRECISION_MAX_M`). No mueven la posición ni cuentan para nada.
- **Sin buenas lecturas:**
  - **Nunca llegó una buena:** si a los **15 s** de empezar no llegó ninguna lectura buena, se dice una vez "Buscando tu ubicación.". La primera buena dice el inicio, como siempre.
  - **Señal perdida:** si pasan **15 s** sin una lectura buena después de haber tenido alguna, se dice una vez "Perdí la señal de ubicación.".
  - **Señal recuperada:** con la siguiente lectura buena se dice "Ubicación de nuevo.".
- **Posición:** el avance sobre la ruta nunca retrocede más de 10 m entre lecturas (§4).

### 5.2 Frases

| Cuándo | Frase |
|---|---|
| Primera lectura buena | "Ruta de 850 metros hasta Biblioteca de Providencia." |
| **15 s** sin ninguna lectura buena desde que empezó (`SIN_SENAL_MS`) | "Buscando tu ubicación." (una vez) |
| Faltan entre **30 y 12 m** para un giro (`AVISO_GIRO_M`) | "En 30 metros, la ruta dobla a la derecha." (la distancia se redondea a 5 m) |
| Faltan **12 m o menos** para el giro (`EN_GIRO_M`) | "La ruta dobla a la derecha." |
| A **15 m** o menos del destino (`LLEGADA_M`), medido sobre la ruta o en línea recta | "Llegaste a Biblioteca de Providencia." Después no se dice nada más. |
| Alejamiento de más de **25 m** (`ALEJADO_M`) en **2 lecturas buenas seguidas** | "Te alejaste de la ruta. La ruta está a 30 metros, a tu izquierda." |
| Estaba alejada y vuelve a **15 m** o menos de la ruta | "Volviste a la ruta." |

**Giros:**
- Cada giro se avisa a lo más una vez a 30 m y una vez en el giro.
- Si la primera lectura ya está a menos de 12 m de un giro, solo se dice "La ruta dobla…".
- Si dos giros están a menos de 30 m uno del otro, el aviso del segundo se dice después de pasar el primero.

**Distancias:** se dicen en metros redondeados a 5 m, y a 10 m sobre 100 m.

**Lado de la ruta cuando la persona se alejó:**
- Se compara el rumbo hacia `puntoMasCercano` con el rumbo de la persona, `rumboMarcha` o, si no hay, `rumboBrujula`.
- La diferencia da el lado:
  - de −45° a 45°: "al frente";
  - de 45° a 135°: "a tu derecha";
  - de −135° a −45°: "a tu izquierda";
  - el resto: "atrás".
- Sin ningún rumbo, la frase solo dice la distancia: "Te alejaste de la ruta. La ruta está a 30 metros.".

**Repeticiones mientras sigue alejada:**
- La frase de alejamiento se repite cada **20 s**, con la distancia y el lado de ese momento.
- **Recálculo de la ruta:** lo hace la pantalla y no este módulo (§6). Si llega una ruta nueva, se crea otra navegación con el trayecto nuevo y se dice "Ruta nueva de 420 metros.".

**Ritmo:** al menos **1,5 s** entre frases de navegación, igual que la cola de la cámara. Si dos frases tocan a la vez, el orden es:
1. llegada;
2. "te alejaste" / "volviste";
3. giro en el giro;
4. aviso a 30 m;
5. señal.

## 6. Posición, rumbo y recálculo (`web/src/guia/posicion.ts`)

**Ubicación:**
- Envuelve `navigator.geolocation.watchPosition` con `enableHighAccuracy: true` y `maximumAge: 2000`. Entrega `Lectura`s.
- **Sin permiso:** la guía dice "Necesito tu ubicación para seguir el trayecto.", y la cámara sigue disponible.

**Rumbo:**
- **`rumboMarcha`:** es `coords.heading` cuando `coords.speed ≥ 0,5 m/s`. Si no, se calcula con las dos últimas lecturas buenas, cuando están a más de 5 m entre sí. Si no se puede, `null`.
- **`rumboBrujula`:** se usa solo con la cámara encendida, porque entonces el celular va adelante, apuntando hacia donde camina la persona.
  - Viene de `deviceorientationabsolute` (`360 − alpha`) en Android, o de `webkitCompassHeading` en iOS.
  - Con la cámara apagada es `null`, porque en el bolsillo la brújula no dice hacia dónde camina la persona.

**Recálculo:**
- Lo hace la pantalla cuando la navegación lleva **10 s** diciendo que la persona se alejó y hay conexión (`navigator.onLine`).
- Llama a `ruta` desde la posición actual hasta el mismo destino, con el mismo perfil, con un tiempo máximo de 10 s.
- **Si falla o no hay red:** sigue con la ruta guardada y la frase de alejamiento.
- **Si funciona:** reemplaza el trayecto guardado y crea otra navegación.
- **Frecuencia:** no se intenta más de una vez cada 30 s.

## 7. Una sola voz para la navegación y la cámara

En `guia.ts`, las dos fuentes comparten la voz:

1. **Una frase urgente de la cámara** se dice al tiro y corta lo que se esté diciendo: un obstáculo cerca en el camino, o "Algo muy cerca al frente.".
2. **Una frase de navegación** espera a que la voz esté libre y a que pase el hueco de 1,5 s. Mientras espera, se mantiene: no se pierde.
   - La navegación guarda lo que tiene por decir y suelta una frase solo cuando la pantalla le dice que la voz puede tomarla (`puedeHablar`).
   - El texto se arma al decirlo, con el estado de ese momento: la distancia del aviso sale del avance actual y la de "te alejaste", de la última lectura.
   - Solo se descarta lo que ya no vale: un aviso cuyo giro ya está a 12 m o menos (o pasó), "te alejaste" si ya volvió a la ruta, "perdí la señal" si la señal ya volvió.
3. **Una frase no urgente de la cámara**, como algo nuevo a la vista, se dice solo si no hay una frase de navegación esperando (`pendiente()`). Si no, se descarta, como hoy se descartan las no urgentes cuando la voz está ocupada.

4. **Un aviso del sistema** que no responde a un gesto (el del detector, o la cámara que falla) espera a que la voz esté libre y a que la navegación no tenga nada: no corta un giro a media frase y no se pierde.
   - Con la ruta, si la detección falla 3 veces seguidas, se apaga la cámara y se dice una vez "La cámara no está funcionando. Sigo con el GPS.".
   - Sin ruta, sigue como hoy: "La guía no está funcionando…" corta lo que se esté diciendo.

**El pitido de proximidad** no cambia: suena aparte y solo con la cámara encendida.

**Pausar trayecto** detiene la ubicación, la cámara, la voz y el pitido, y libera el Wake Lock.

**Al llegar**, cuando la voz terminó de decir "Llegaste…", se detienen la ubicación y el reloj de la navegación y se libera el Wake Lock. Si la cámara está encendida, sigue (y el Wake Lock se mantiene hasta apagarla). "Pausar trayecto" y "Empezar trayecto" siguen funcionando.

## 8. Sin conexión

- **Navegación:** funciona sin red una vez guardado el trayecto.
  - `guia.html`, su JS y el modelo ya quedan guardados por el service worker (`web/offline/sw.js`).
  - El trayecto queda en IndexedDB.
- **Cerca:** necesita conexión para calcular el trayecto, igual que hoy.
- **Queda para la parte 4:** el mapa sin conexión y los puntos de interés cercanos.

## 9. Lo que no cambia

- `orientacion.ts` (lo que dice la cámara) no cambia.
- Las RPC de Supabase no cambian. Cerca solo suma el botón "Guiarme" y el guardado.

## 10. Límites conocidos

- **GPS urbano.** El GPS en la ciudad tiene un error de 5 a 15 m. Entre edificios altos, "te alejaste" puede tardar o saltar. Por eso se piden 2 lecturas seguidas y un umbral de 25 m.
- **Giros falsos.** Los giros dependen de la geometría de OSM: un cruce dibujado en diagonal puede dar un giro que no existe en la vereda.
- **App Android.** Dentro de la app Android (`cerca-android`), el WebView necesita permiso de ubicación (`onGeolocationPermissionsShowPrompt`). Si no lo tiene, la guía dice "Necesito tu ubicación…". Agregarlo queda fuera de este spec.
- **Sin nombres de calle.** Las frases no dicen el nombre de la calle, porque `ruta` no lo devuelve.

## 11. Pruebas

- **Unitarias de `trayecto.ts`**, con coordenadas reales de Providencia:
  - unir tramos que vienen en sentidos distintos;
  - un giro a la derecha y uno a la izquierda en una esquina;
  - una esquina con 3 vértices da un solo giro;
  - una curva suave de 20° no es giro;
  - distancia sobre la ruta y alejamiento;
  - una ruta de ida y vuelta por la misma vereda no hace saltar la posición.
- **Unitarias de `navegacion.ts`**, con lecturas simuladas una a una, como en `orientacion.test.ts`:
  - la frase de inicio se dice una vez;
  - el aviso a 30 m y la frase en el giro se dicen una vez cada uno;
  - dos giros seguidos van en orden;
  - llegada, y después silencio;
  - "te alejaste" tras 2 lecturas y no tras 1;
  - se repite a los 20 s;
  - "volviste";
  - el lado según el rumbo de la marcha y según la brújula;
  - sin rumbo, solo la distancia;
  - las lecturas imprecisas se ignoran;
  - "Perdí la señal…" y "Ubicación de nuevo.";
  - 1,5 s entre frases;
  - ninguna frase da órdenes.
- **Unitarias del reparto de la voz** (§7):
  - la urgente de la cámara corta;
  - la de navegación espera y no se pierde;
  - la no urgente de la cámara cede ante la de navegación.
- **`almacen.ts`:**
  - guardar y leer;
  - se guardan solo los últimos 5;
  - un id que no existe da `null`.
  - Se prueba con `fake-indexeddb`.
- **Cerca:** "Guiarme" aparece solo con un resultado, y guarda el trayecto con sus tramos en orden.
- **En el celular:** un trayecto real corto (unas 2 cuadras con un giro):
  - primero con el celular en el bolsillo: se oyen el inicio, el aviso a 30 m, el giro y la llegada;
  - después con la cámara encendida: los obstáculos y el pitido se mezclan sin tapar los giros;
  - también, salirse a propósito de la ruta y oír "Te alejaste…" y "Volviste a la ruta.".
