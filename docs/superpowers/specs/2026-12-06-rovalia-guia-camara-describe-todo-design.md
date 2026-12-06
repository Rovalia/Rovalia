# Guía por cámara: describe todo, sin elegir objetivo

Fecha: 2026-12-06. Reemplaza el "Objetivo" de §13.2 del spec principal y la orientación hacia el objetivo de §13.4. Se apoya en `2026-12-05-rovalia-guia-camara-mejoras-design.md` (prototipos, "Pasaste la puerta.", solo celular).

## 1. Por qué

Decisión del equipo (2026-12-06): **la persona no elige qué busca**. La cámara reconoce y avisa de todo lo que ve. Los botones "¿Qué buscas?" se van.

Si se avisa de todo, en un pasillo puede haber 5 cosas a la vez y la voz no alcanza a decirlas cada segundo. Se eligió **avisar solo de lo nuevo** (descartados: "lo más importante cada ~2 s", que repite mucho; y "un resumen cada pocos segundos", con frases largas que quedan viejas mientras se dicen).

Para lo que se puede chocar se agregó (decisión del 2026-12-06) un **pitido de proximidad**, como el sensor de retroceso de un auto: suena mientras haya un obstáculo **en el camino** y se acelera a medida que se acerca. La voz dice **una vez** qué es ("Silla en el camino.") y el pitido lleva la distancia. Descartados: pitar por cualquier obstáculo visible (los de los lados también pitarían) y repetir la frase cada 3 s (habla de más y tapa lo nuevo).

## 2. Qué dice y cuándo

Todo vive en `web/src/guia/orientacion.ts`, como función pura: `crearGuia()` (sin objetivo) devuelve `{ decidir(dets, ahoraMs): Mensaje }`. `Mensaje` queda `{ frase: string | null; urgente: boolean; tono: Tono | null }`, con `Tono = { pan: number; intervaloMs: number }` (`intervaloMs = 0`: tono continuo; `null`: silencio). El tono se calcula en cada cuadro (§2.4).

### 2.1 Qué se ve en cada cuadro

1. Se descartan las detecciones bajo el umbral de su clave (`confMinima`: 0,15 la puerta, 0,35 el resto).
2. **Por clave** (puerta, mesa, persona…) se toma solo la detección **más cercana**: la de caja más alta. Si hay empate, la de mayor confianza.
3. **Confirmación:** una clave cuya mejor detección está bajo `CONF_MINIMA` (0,35) cuenta como vista solo si se vio en 2 de los últimos 3 cuadros. Sobre 0,35 cuenta al tiro. (Hoy esto solo existe para la puerta-objetivo; ahora vale para toda clave.)
4. De cada clave vista se calculan dirección y cercanía. La dirección usa histéresis: cambia solo si 2 cuadros seguidos coinciden en la nueva (como hoy).

### 2.2 Qué es "nuevo"

Por clave se guarda: la última vez que se vio, y lo último que se **dijo** (dirección y cercanía).

- **Aparece:** una clave vista que no se veía hace **≥ 2 s** (`OLVIDO_MS`), o que nunca se vio. Al reaparecer se olvida lo dicho antes.
- **Cambia de lado:** su dirección estable es distinta de la última dicha.
- **Se acerca:** su cercanía es más cercana que la última dicha (lejos → a unos pasos → cerca).
- Si se aleja o sigue igual: no hay nada nuevo.

Cada clave con algo nuevo entra en la **cola** con su frase actual, `"<Clave> <dirección>, <cercanía>."` (p. ej. "Puerta a la derecha, a unos pasos."). Una clave tiene a lo más una entrada en la cola; una entrada nueva reemplaza la anterior.

### 2.3 Cola y ritmo

- Una frase a la vez, con **al menos 1,5 s** (`HUECO_MINIMO_MS`) desde la frase anterior.
- Cuando toca hablar, sale la entrada **más cercana** (cerca antes que a unos pasos antes que lejos; si empatan, la más antigua en la cola).
- Antes de decirla se recalcula con lo que se ve en ese cuadro: si la clave ya no se ve, la entrada se descarta; si cambió, se dice lo actual. Al decirla, eso pasa a ser "lo último dicho" de la clave.

### 2.4 Pitido de proximidad

- **Obstáculos:** las claves de `OBSTACULOS` más `escalera` y `banca`. La puerta, el ascensor y la salida nunca pitan.
- **En el camino:** la caja (confirmada, §2.1) toca la franja central de la imagen, x entre **0,35 y 0,65** (`CAMINO_X`). Es una franja propia, distinta de los tercios de la dirección: una silla "a la izquierda" cuyo borde entra al centro sí está en el camino.
- **Cuál manda:** el obstáculo del camino con la caja más alta (el más cercano).
- **Desde cuándo:** con alto de caja **≥ 0,2** ("a unos pasos"). Más lejos no pita.
- **Ritmo:** el intervalo entre pitidos baja en forma continua (lineal) con el alto de la caja: **900 ms** con alto 0,2 → **100 ms** con alto 0,75. Sobre **0,75** el tono es **continuo** (`intervaloMs = 0`).
- **Lado:** paneo suave hacia el lado del objeto: `pan = (centro x − 0,5) × 1,2`, limitado a −0,6..0,6.
- **Parpadeo:** se apaga solo tras **2 cuadros seguidos** sin obstáculo en el camino (`CUADROS_SIN_CAMINO`). En el cuadro que falta se mantiene el último tono.
- **Sonido:** un pitido corto de un solo tono (880 Hz, ~80 ms, el `crearTono` de `web/src/guia/audio.ts` que ya existe), más una variante continua. Se habilita en el gesto de "Empezar guía" (`tono.preparar()`) y se detiene al pausar (`tono.detener()`).
- **Límite conocido:** la distancia sale del tamaño de la caja; una mesa lejana pero grande pita antes que una silla cercana. La profundidad (segunda etapa, spec de mejoras §4) lo corregiría.

### 2.5 Voz para los obstáculos del camino

- Cuando un obstáculo **entra** al camino (desde el umbral de 0,2 de §2.4), la guía dice una vez **"<Clave> en el camino."** (p. ej. "Silla en el camino.").
- Si está **cerca** (alto > 0,5), la frase es urgente (`urgente: true`, corta la voz, sin esperar el hueco). Si no, sale **antes que la cola** de lo nuevo, respetando el hueco de 1,5 s.
- **No se repite** mientras siga en el camino. Se vuelve a decir solo si estuvo **≥ 2 s** fuera del camino (`OLVIDO_MS`) y entra otra vez.
- Decirla cuenta como "lo último dicho" de esa clave: no se anuncia además como nueva. Si la clave tenía una entrada en la cola, se borra.
- Si hay dos obstáculos entrando al camino a la vez, se dice el más cercano y el otro en el turno siguiente.
- Fuera del camino, los obstáculos siguen las reglas de lo nuevo (§2.2).
- Ya no hay repetición cada 3 s: el pitido lleva la distancia.

### 2.6 "Pasaste la puerta."

Igual que en el spec de mejoras §3.2, pero para **cualquier puerta** (ya no depende del objetivo): la puerta confirmada estuvo cerca y al frente; deja de verse 4 cuadros seguidos y el primero llega a lo más 2 s después; queda pendiente hasta 3 s; se cancela si la puerta se vuelve a ver.

**Prioridad de la voz:** "en el camino" urgente > "Pasaste la puerta." > "en el camino" no urgente > cola. El pitido no compite con la voz: suena aparte.

### 2.7 Algo tapa la cámara

Agregado el 2026-12-06 tras la prueba en el celular. La persona se acercó a una puerta casi cerrada. La puerta llenó la imagen, el detector dejó de verla y la guía dijo "Pasaste la puerta.", sin pitar, porque las puertas no pitan.

- **Prototipo nuevo:** `("a wall", "pared")`, con el ensamble "a wall" y "a wooden wall panel". "pared" no es objetivo ni obstáculo: es una **superficie** (`SUPERFICIES` en Python y en `tipos.ts`). Nunca se anuncia como cosa nueva ni como obstáculo del camino.
- **Algo tapa la cámara:** en el cuadro hay una "pared" con confianza ≥ **0,4** (umbral propio) cuya caja cubre ≥ **80 %** del ancho y del alto, y no hay ninguna otra detección (sobre su umbral) salvo puerta o pared. Cuenta si pasa en **2 de los últimos 3 cuadros**.
- **Mientras algo tapa la cámara:**
  - El pitido es **continuo** al centro (`{ pan: 0, intervaloMs: 0 }`) y manda sobre el del camino. Se apaga como el del camino: 2 cuadros seguidos sin nada.
  - La guía dice una vez **"Algo muy cerca al frente."**, urgente. Se repite solo si estuvo ≥ 2 s sin tapar.
  - Se cancela "Pasaste la puerta." pendiente o armado: la puerta dejó de verse porque se tapó, no porque se cruzó.
- **Medido** (YOLOE-26n, 320 px, PyTorch):
  - Puerta casi cerrada de la prueba: 0,45, con la caja cubriendo toda la imagen.
  - En los 39 cuadros grabados del 2026-12-05, dos falsos: 0,25 y 0,32, ambos de una pared de madera lejana con otras cosas a la vista.
  - Hay que volver a medir con el ONNX del celular: con una clase por caja, "puerta" y "pared" compiten por la misma caja.
- **Límite:** una pared de otra textura (lisa, blanca, de vidrio) puede no reconocerse. La profundidad (segunda etapa) lo resolvería en general.

## 3. Lo que se saca

- **Pantalla** (`web/src/guia/guia.ts`): sin "¿Qué buscas?" ni botones de objetivo. Queda el texto de inicio, el botón grande "Empezar guía" / "Pausar guía", la frase visible y la región de estado `aria-live`. `crearGuia()` se llama al empezar (estado limpio al reanudar).
- **Frases:** "No veo …" y "Elige primero qué buscas …" desaparecen.
- **Tono:** se queda, con otro uso. Ya no orienta hacia un objetivo: es el pitido de proximidad (§2.4). `crearTono` / `Tono` siguen en `web/src/guia/audio.ts`, `tipos.ts` y `guia.ts`; `crearTono` suma el tono continuo para `intervaloMs = 0`.
- `Objetivo` y `OBJETIVOS` siguen existiendo como listas de claves (los usan el vocabulario, `clases.json` y el aviso del modelo COCO), pero ya no se eligen.
- Spec principal §13.2 y §13.4: notas que apuntan a este documento.

## 4. Pruebas

- **Unitarias** (`web/test/guia/orientacion.test.ts`, reescritas): aparece y se dice una vez; no se repite mientras sigue a la vista; un parpadeo de 1 cuadro no la hace "nueva"; reaparece tras ≥ 2 s y se dice de nuevo; cambio de lado; acercarse sí, alejarse no; varias de la misma clave → la más cercana; cola por cercanía con 1,5 s entre frases; la entrada se descarta si dejó de verse; confirmación 2 de 3 bajo 0,35; **pitido**: el intervalo baja a medida que crece la caja y es continuo sobre 0,75, no pita bajo 0,2, solo pita en el camino (no a los lados ni por puertas), el paneo sigue el lado del objeto, un parpadeo de 1 cuadro no lo apaga y 2 cuadros sí; **"en el camino"**: se dice una vez, no se repite mientras sigue en el camino, se repite tras ≥ 2 s fuera, es urgente solo si está cerca y no se anuncia además como nuevo; prioridad de la voz; "Pasaste la puerta." (dice una vez, se cancela si reaparece, vence a los 3 s); ninguna frase da órdenes.
- **Accesibilidad** (`web/test/guia/a11y.test.ts`): se actualiza a la pantalla sin botones de objetivo; se mantiene "pausar detiene el tono". No corre con el Node 22.14 de este notebook (undici). Para correrlo se usa un Node más nuevo portátil, solo para ese test, con aprobación del usuario para la descarga (~30 MB); si no, revisión a mano y queda anotado.
- **En el celular:** caminar por un pasillo y una sala; ver que no habla de más, que avisa lo nuevo y "Pasaste la puerta."; acercarse a una silla y a la mesa con paño y oír que el pitido se acelera, que no pita con cosas a los lados y que "en el camino" se dice una vez.
