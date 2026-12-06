# Guía por cámara: describe todo, sin elegir objetivo

Fecha: 2026-12-06. Reemplaza el "Objetivo" de §13.2 del spec principal y la orientación hacia el objetivo de §13.4. Se apoya en `2026-12-05-rovalia-guia-camara-mejoras-design.md` (prototipos, "Pasaste la puerta.", solo celular).

## 1. Por qué

Decisión del equipo (2026-12-06): **la persona no elige qué busca**. La cámara reconoce y avisa de todo lo que ve. Los botones "¿Qué buscas?" se van.

Si se avisa de todo, en un pasillo puede haber 5 cosas a la vez y la voz no alcanza a decirlas cada segundo. Se eligió **avisar solo de lo nuevo** (descartados: "lo más importante cada ~2 s", que repite mucho; y "un resumen cada pocos segundos", con frases largas que quedan viejas mientras se dicen).

## 2. Qué dice y cuándo

Todo vive en `web/src/guia/orientacion.ts`, como función pura: `crearGuia()` (sin objetivo) devuelve `{ decidir(dets, ahoraMs): Mensaje }`. `Mensaje` queda `{ frase: string | null; urgente: boolean }` (sin tono).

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

### 2.4 Obstáculos urgentes

- Son urgentes las claves de `OBSTACULOS` más `escalera` y `banca`, cuando están **cerca y al frente**. La puerta, el ascensor y la salida no son urgentes.
- Un urgente se dice **ya** (`urgente: true`, corta la voz), sin esperar el hueco, y se repite cada **3 s** (`NO_REPETIR_MS`) mientras siga cerca y al frente. Si hay varios, el más cercano.
- Decirlo cuenta como "lo último dicho" de esa clave (no se vuelve a anunciar como nuevo).

### 2.5 "Pasaste la puerta."

Igual que en el spec de mejoras §3.2, pero para **cualquier puerta** (ya no depende del objetivo): la puerta confirmada estuvo cerca y al frente; deja de verse 4 cuadros seguidos y el primero llega a lo más 2 s después; queda pendiente hasta 3 s; se cancela si la puerta se vuelve a ver. Prioridad: urgente > "Pasaste la puerta." > cola.

## 3. Lo que se saca

- **Pantalla** (`web/src/guia/guia.ts`): sin "¿Qué buscas?" ni botones de objetivo. Queda el texto de inicio, el botón grande "Empezar guía" / "Pausar guía", la frase visible y la región de estado `aria-live`. `crearGuia()` se llama al empezar (estado limpio al reanudar).
- **Frases:** "No veo …" y "Elige primero qué buscas …" desaparecen.
- **Tono:** sin tono paneado. Se elimina `crearTono` / `Tono` de `web/src/guia/audio.ts`, de `tipos.ts` y de `guia.ts`, con sus tests.
- `Objetivo` y `OBJETIVOS` siguen existiendo como listas de claves (los usan el vocabulario, `clases.json` y el aviso del modelo COCO), pero ya no se eligen.
- Spec principal §13.2 y §13.4: notas que apuntan a este documento.

## 4. Pruebas

- **Unitarias** (`web/test/guia/orientacion.test.ts`, reescritas): aparece y se dice una vez; no se repite mientras sigue a la vista; un parpadeo de 1 cuadro no la hace "nueva"; reaparece tras ≥ 2 s y se dice de nuevo; cambio de lado; acercarse sí, alejarse no; varias de la misma clave → la más cercana; cola por cercanía con 1,5 s entre frases; la entrada se descarta si dejó de verse; confirmación 2 de 3 bajo 0,35; urgente corta y se repite cada 3 s; "Pasaste la puerta." (dice una vez, se cancela si reaparece, vence a los 3 s); ninguna frase da órdenes.
- **Accesibilidad** (`web/test/guia/a11y.test.ts`): se actualiza a la pantalla sin botones de objetivo. No corre con el Node 22.14 de este notebook (undici). Para correrlo se usa un Node más nuevo portátil, solo para ese test, con aprobación del usuario para la descarga (~30 MB); si no, revisión a mano y queda anotado.
- **En el celular:** caminar por un pasillo y una sala; ver que no habla de más, que avisa lo nuevo, los urgentes y "Pasaste la puerta.".
