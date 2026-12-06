# Guía por cámara: obstáculos, puerta de vidrio y "pasaste la puerta"

Fecha: 2026-12-05. Amplía el spec principal, §13 (`2026-12-05-rovalia-design.md`).

## 1. Por qué

En la primera prueba con el celular (2026-12-05) aparecieron tres fallas:

1. **Obstáculos que no están en la lista.** Una mesa alta con un paño negro, justo al frente, no se anunció: el vocabulario no tiene mesas.
2. **No confirma el paso por una puerta.** La guía orienta hacia la puerta, pero no dice cuándo se cruzó.
3. **La puerta de vidrio no se reconoce.** La descripción actual de la puerta (ensamble "a photo of a door / wooden door / open door") le da 0.

Y una restricción nueva del equipo: **la guía corre solo en el celular**, en el navegador; nunca en un notebook.

## 2. Decisiones

| Tema | Decisión | Descartado |
|---|---|---|
| Dónde corre | Solo en el celular (ONNX con onnxruntime-web). El servidor del notebook queda como herramienta de desarrollo. | Híbrido notebook + celular (§13.3 original) |
| Modelo | YOLOE-26**n** a 320 px (11 MB), el actual del celular | YOLOE-26s (42 MB, ~3× más lento); queda como opción si el celular real sobra |
| Obstáculos | Ampliar la lista ahora; **profundidad en una segunda etapa** | Profundidad ya (25–50 MB más, velocidad incierta en el celular) |
| Paso por la puerta | Solo con la cámara | Sensores de movimiento; profundidad |
| Puerta de vidrio | Un prototipo propio que también se anuncia como "puerta" | Meterla en el promedio de la puerta actual (vidrio y madera se ven distintos; el promedio empeora las dos) |

## 3. Diseño

### 3.1 Varios prototipos por clase

Hoy cada clase del modelo es un nombre de la guía. Ahora **varias clases del modelo pueden tener el mismo nombre**: el modelo las evalúa por separado y la guía las ve como una sola.

- En `vision/vocabulario.py`, `VOCABULARIO` sigue siendo una lista de `(texto en inglés, clave en español)`, y la clave puede repetirse. Las entradas nuevas van **al final**: el orden de las 11 actuales no cambia.
- Entradas nuevas:

| Texto (inglés) | Clave | Tipo |
|---|---|---|
| `a photo of a glass door` | `puerta` | objetivo |
| `a table` | `mesa` | obstáculo |
| `a table covered with a black cloth` | `mesa` | obstáculo |
| `a counter` | `mostrador` | obstáculo |
| `a flower pot` | `macetero` | obstáculo |
| `a pillar` | `columna` | obstáculo |

La puerta de vidrio usa además un ensamble en `DESCRIPCIONES` ("a photo of a glass door", "glass doors", "a glass entrance door"): en el modelo del celular subió de 0,10 a 0,20 en la captura de prueba.

- `CLASES` (una clave por clase del modelo, con repetidos) va a `clases.json`, y la página ya lo lee como lista por índice: no cambia el formato.
- `OBSTACULOS` (Python y `web/src/guia/tipos.ts`) suma `mesa`, `mostrador`, `macetero`, `columna`.
- Umbrales: sin cambios. `puerta` 0,15 con confirmación en 2 de 3 cuadros (vale para los dos prototipos de puerta); el resto 0,35.
- Frases nuevas posibles: "Mesa al frente, cerca.", "Columna a la izquierda, a unos pasos.", etc. Describen, no ordenan.
- Se regenera `web/public/modelos/guia.onnx` con `exportar_onnx.py`.

**Medido (YOLOE-26n a 320 px, cuadros del 2026-12-05):** puerta de vidrio 0,20 (con ensamble); mesa con paño 0,80; puerta de madera 0,08–0,66.

### 3.2 "Pasaste la puerta"

En `web/src/guia/orientacion.ts`, solo cuando el objetivo es `puerta`:

1. Se guarda el momento en que la puerta **confirmada** estuvo `cerca` y `al frente`.
2. Si después la puerta no se ve durante **4 cuadros seguidos** (~1 s) y eso empieza **dentro de los 2 s** desde la última vez que estuvo cerca y al frente, la guía dice una vez **"Pasaste la puerta."** (no urgente).
3. Mientras puede estar cruzándola (estuvo cerca y al frente hace ≤ 2 s y ya no se ve), no dice "No veo la puerta.".
4. Durante los **5 s** siguientes a "Pasaste la puerta." tampoco dice "No veo la puerta.".
5. Si la puerta vuelve a verse cerca y al frente, el ciclo empieza de nuevo.

El estado de la guía se reinicia cada vez que se reanuda, para que una pausa larga no produzca un "Pasaste la puerta." falso.

Limitación conocida: si la persona se da vuelta frente a la puerta, también deja de verla y la guía diría "Pasaste la puerta.". Se acepta para la demo.

### 3.3 El celular como único detector

En `web/src/guia/guia.ts` y `detectorRemoto.ts`:

- La página usa `DetectorLocal` como detector.
- El detector remoto (notebook) se usa **solo si la URL trae `?servidor=` en esa visita**. La dirección ya no se guarda en `localStorage` y se ignora la que haya quedado guardada, para que un celular no siga intentando un túnel viejo.
- Sin `?servidor=` no hay "Modo sin conexión" ni "Conexión recuperada": no hay otro modo.
- El spec principal §13.3 pasa de "híbrido" a "solo celular".

## 4. Segunda etapa (no se hace ahora)

Profundidad en el celular como red de seguridad para lo que no está en la lista: Depth Anything V2 Small cuantizado (25–50 MB), cada 2–3 cuadros, con WebGPU. Profundidad relativa: la regla de "algo cerca en la franja central sobre el piso" se calibra en el lugar. Se hace solo si una prueba de velocidad en un celular real sale bien.

## 5. Pruebas

- **Python:** `CLASES` y `NOMBRES_EN` del mismo largo; las 11 primeras sin cambios; toda clave está en `OBJETIVOS` u `OBSTACULOS`.
- **Web:** frases de los obstáculos nuevos; "Pasaste la puerta." (se dice una vez, no se dice si la puerta no estuvo cerca y al frente, no se dice si desaparece después de los 2 s, silencia "No veo la puerta." 5 s); detector local por defecto y remoto solo con `?servidor=`; ninguna frase da órdenes (test de a11y existente).
- **Medición:** el `guia.onnx` nuevo, con onnxruntime, sobre las dos capturas del celular y los cuadros grabados de la puerta.
- **En el celular:** puerta de madera, puerta de vidrio, la mesa con paño, y cruzar una puerta.
