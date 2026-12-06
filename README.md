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

Una página para el celular (`web/guia.html`) que una persona ciega lleva al pecho, con la cámara hacia adelante y auriculares. Le dice lo nuevo que aparece delante (puertas, escaleras, ascensores, obstáculos…) y, con un pitido que se acelera al acercarse, le avisa de lo que tiene en el camino. No necesita mapa. Spec: `docs/superpowers/specs/2026-12-05-rovalia-design.md` §13 y `docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md`.

**Rovalia describe, nunca ordena.** Dice "Ascensor a la derecha, a unos pasos.", nunca "gira" ni "cruza". Acompaña al bastón o al perro guía; no los reemplaza, y no sirve para decidir cuándo cruzar una calle.

Para probar en el celular basta con la página: `cd web && npm install && npx vite --host`, un túnel a ese puerto (`cloudflared tunnel --url http://localhost:5173`) y abrir `https://<túnel>/guia.html`. Vite bloquea los hosts desconocidos: para el túnel hay que arrancarlo con `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.trycloudflare.com npx vite --host`. El servidor del notebook (pasos 1 y 2) solo sirve para desarrollo. Mejoras de 2026-12-05: `docs/superpowers/specs/2026-12-05-rovalia-guia-camara-mejoras-design.md`.

### 1. Servidor de detección en el notebook (solo desarrollo)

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

### 2. Túnel (la página es HTTPS y necesita `wss://`) (solo desarrollo)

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

Sin `?servidor=`, la página usa solo el modelo del celular. Por privacidad (la página manda imágenes de la cámara), solo se aceptan `wss://` a `*.trycloudflare.com`, `localhost`, o un servidor agregado a `SERVIDORES_PERMITIDOS` en `web/src/guia/detectorRemoto.ts`; cualquier otro `?servidor=` se ignora.

### Modelo del celular

La guía corre **en el celular**: el modelo (`web/public/modelos/guia.onnx`, YOLOE-26n, 11 MB, con onnxruntime-web) se descarga al abrir la página. El servidor del notebook (pasos 1 y 2) es solo para desarrollo: se usa si la URL trae `?servidor=` en esa visita, y no se guarda en el celular.

Para regenerar el modelo del celular (por ejemplo, tras cambiar el vocabulario):

```bash
cd vision && .venv/Scripts/python exportar_onnx.py
```

Si la exportación de YOLOE fallara, el script usa YOLO26n con las clases COCO; en ese caso la página avisa "En modo sin conexión solo reconozco bancas y obstáculos".

### Vocabulario

`vision/vocabulario.py`: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole` y, al final, prototipos extra que la guía anuncia con una clave ya usada o nueva: puerta de vidrio (`puerta`), mesa (dos textos), mostrador, macetero y columna. Una clave puede tener varios textos: el modelo evalúa cada uno por separado. Lo nuevo se agrega siempre al final, para no mover los índices del ONNX. Si algo no se reconoce bien en el lugar, se cambia el texto en inglés o se agrega un prototipo al final (nunca la clave en español ni el orden de lo existente) y se vuelve a exportar el ONNX.

Para una clase difícil, `DESCRIPCIONES` le da varias frases en inglés y el modelo usa el promedio de sus embeddings (hoy, la puerta: "a photo of a door", "a photo of a wooden door", "a photo of an open door"; y la puerta de vidrio: "a photo of a glass door", "glass doors", "a glass entrance door"). La puerta además tiene un umbral propio más bajo (`CONF_POR_CLASE`, 0,15 en vez de 0,35, igual en `web/src/guia/tipos.ts`): con confianza bajo 0,35 la guía la anuncia solo si la ve en 2 de 3 cuadros seguidos.

Buscando la puerta, cuando se cruza (estuvo cerca y al frente y deja de verse), la guía dice "Pasaste la puerta.".

### Licencia

La detección usa [Ultralytics](https://github.com/ultralytics/ultralytics) (YOLOE-26 y YOLO26), con licencia **AGPL-3.0**. Para la hackathon no hay problema; si Rovalia sigue, hay que publicar el código o pagar la licencia comercial de Ultralytics.
