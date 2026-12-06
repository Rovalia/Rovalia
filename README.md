# Rovalia

Proyecto para la hackathon.

## Cerca (la app)

`web/index.html` es Cerca, el front de miru-crami conectado al backend de Rovalia (Supabase, proyecto `kfysmokfvcqryupexher`):

- **Explorar:** lugares de Providencia y Las Condes desde `capas` (OSM, Metro y curados); "Mostrar barreras" dibuja `puntos_falla`.
- **Ficha del lugar:** `lugar`, `resumen_calificaciones`, `etiquetas_de_lugar` y, en Metro, `estado_metro_estacion`. Desde ahí se califica (`calificar`) y se reportan comentarios (`reportar_calificacion`).
- **Trayectos:** `ruta` con el perfil elegido, comparada con la ruta `normal`; origen y destino desde tu ubicación, el lugar elegido, un punto tocado en el mapa o una estación de Metro.
- **Lugares de pausa:** "Buscar la pausa más cercana" usa `safepoint_cercano`.
- **Mi ficha:** se guarda en la tabla `fichas` (RLS: solo la dueña la lee) con una sesión anónima; si no hay sesión, queda en el navegador.
- **Identificar objetos:** el mismo modelo del celular que la guía por cámara.
- La red de voluntariado, los dispositivos y el seguimiento con tutor siguen siendo una demostración.

```bash
cd web
npm install
npx vite --host        # http://localhost:5173/
```

La clave publicable de Supabase va en `web/src/cerca/backend.ts` (se puede cambiar con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`). **Calificar y guardar la ficha en línea necesitan las sesiones anónimas activadas** en Supabase (Authentication → Sign In / Providers → Allow anonymous sign-ins); sin ellas, Cerca lo avisa y guarda la ficha en el navegador.

`cerca-android/` envuelve el build (`npm run build`, carpeta `web/dist`) en un WebView: copia `dist/` a los assets de la app. Todavía no tiene proyecto de Gradle.

## Guía por cámara

Una página para el celular (`web/guia.html`) que una persona ciega lleva al pecho, con la cámara hacia adelante y auriculares. Le dice qué tiene delante y hacia dónde está lo que busca (puerta, escalera, ascensor, banca o salida), con voz y con un tono que suena del lado del objetivo. No necesita mapa. Spec: `docs/superpowers/specs/2026-12-05-rovalia-design.md` §13.

**Rovalia describe, nunca ordena.** Dice "Ascensor a la derecha, a unos pasos.", nunca "gira" ni "cruza". Acompaña al bastón o al perro guía; no los reemplaza, y no sirve para decidir cuándo cruzar una calle.

### 1. Servidor de detección en el notebook

```bash
cd vision
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # en Linux/macOS: .venv/bin/pip
ROVALIA_MODELO=1 .venv/Scripts/python -m uvicorn servidor:app --port 8000
```

- La primera vez descarga `yoloe-26s-seg.pt` y el codificador de texto `mobileclip2_b.ts` (no se versionan).
- `GET http://localhost:8000/salud` debe responder `{"ok":true,"modelo":"yoloe-26s-seg.pt"}`.
- El servidor no guarda las imágenes ni las escribe en los logs: las procesa en memoria y las descarta.
- Tests: `.venv/Scripts/python -m pytest -v` (rápidos) y `.venv/Scripts/python -m pytest -m modelo -v` (carga el modelo real).

### 2. Túnel (la página es HTTPS y necesita `wss://`)

```bash
cloudflared tunnel --url http://localhost:8000
```

Anota la dirección `https://<algo>.trycloudflare.com` que imprime. Cambia cada vez que se abre el túnel.

### 3. La página

```bash
cd web
npm install
npx vite --host
```

En el celular, la cámara exige HTTPS: abre la página por un segundo túnel al puerto de Vite (`cloudflared tunnel --url http://localhost:5173`) o desde el despliegue en Cloudflare Pages, con el servidor en el parámetro `servidor`:

```
https://<pagina>/guia.html?servidor=wss://<algo>.trycloudflare.com/ws
```

La dirección del servidor queda guardada en el celular; las siguientes veces basta con `guia.html`. Por privacidad (la página manda imágenes de la cámara), solo se aceptan `wss://` a `*.trycloudflare.com`, `localhost`, o un servidor agregado a `SERVIDORES_PERMITIDOS` en `web/src/guia/detectorRemoto.ts`; cualquier otro `?servidor=` se ignora.

### Respaldo en el celular

Si el notebook no responde en 1,5 s o se corta la conexión, la guía dice "Modo sin conexión" y sigue con el modelo del propio celular (`web/public/modelos/guia.onnx`, YOLOE-26n con el mismo vocabulario, 11 MB, con onnxruntime-web). Cuando el notebook responde bien 3 veces seguidas, dice "Conexión recuperada". El modelo del celular se descarga al abrir la página, mientras hay red.

Para regenerar el modelo del celular (por ejemplo, tras cambiar el vocabulario):

```bash
cd vision && .venv/Scripts/python exportar_onnx.py
```

Si la exportación de YOLOE fallara, el script usa YOLO26n con las clases COCO; en ese caso la página avisa "En modo sin conexión solo reconozco bancas y obstáculos".

### Vocabulario

`vision/vocabulario.py`: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole`. Si algo no se reconoce bien en el lugar, se cambia solo el texto en inglés (nunca la clave en español ni el orden) y se vuelve a exportar el ONNX.

### Licencia

La detección usa [Ultralytics](https://github.com/ultralytics/ultralytics) (YOLOE-26 y YOLO26), con licencia **AGPL-3.0**. Para la hackathon no hay problema; si Rovalia sigue, hay que publicar el código o pagar la licencia comercial de Ultralytics.
