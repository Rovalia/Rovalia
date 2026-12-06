# Rovalia

Proyecto para la hackathon.

## Aúna (la app)

`web/index.html` es Aúna de Rovalia (antes «Cerca»; el código sigue en `web/src/cerca/` y `cerca-android/`), el front de miru-crami conectado al backend de Rovalia (Supabase, proyecto `kfysmokfvcqryupexher`):

Dos paneles y un botón de apoyo siempre a mano. **Aúna abre directo en el mapa, sin registro**: el perfil es opcional, y lo secundario (opciones del mapa, origen y tipo de ruta, detalles al calificar, más opciones del perfil) va plegado para que se vea poco a la vez.

- **Ir a un lugar:** buscas un lugar habilitado (`capas`: OSM, Metro y curados; filtros de pausa y acceso) o una dirección (Nominatim de OpenStreetMap, acotado a Providencia y Las Condes), o tocas el mapa. La ficha del destino muestra `lugar`, `resumen_calificaciones`, `etiquetas_de_lugar` y, en Metro, `estado_metro_estacion`; "Ir aquí" sale desde tu ubicación con el tipo de ruta de tu perfil; para cambiarlos se abre "Cambiar desde dónde sales o el tipo de ruta" (se abre solo si no hay ubicación).
- **Guía:** `ruta` con el perfil elegido (comparada con la `normal`), tu posición en vivo, la distancia a la llegada y si te alejaste del trayecto. "Alertar un peligro" muestra un botón por tipo: un toque guarda un aviso anónimo (`avisar_peligro`) que todos ven en el mapa (`peligros`) durante 7 días (30 si es una obra); la guía avisa, también en voz si lo pides, al acercarte a uno. Desde la guía: guía por cámara y "Buscar una pausa cercana" (`safepoint_cercano`).
- **Cómo ir:** "Solo a pie" (`ruta`, hasta 10 km) o "A pie, en Metro y micro" (`ruta_transporte`): combina caminata con Metro y micros según el perfil, la afluencia de cada línea a esa hora y los ascensores en vivo. La guía muestra las etapas, dibuja cada línea con su color, y la guía por cámara dice la estación o parada, la línea, la dirección, cuándo se acerca la bajada y cuándo el trayecto sigue a pie.
- **Encuesta:** al terminar el recorrido valoras el camino (`valorar_trayecto`): si llegaste y una nota de 1 a 5; accesibilidad, ruido y comentario son opcionales y van plegados.
- **Mi perfil:** la ficha de apoyo, el perfil de ruta preferido y hasta 5 contactos de emergencia (tabla `fichas`, RLS: solo la dueña la lee) con una sesión anónima; si no hay sesión, queda en el navegador. Desde ahí, el carnet con QR. El seguimiento con tutor es una demostración y solo aparece con `?demo` en la dirección.
- **Pedir apoyo:** 131/132/133, tus contactos (llamar, SMS o WhatsApp con tu ubicación), mostrar o decir un mensaje, identificar objetos con la cámara y la pausa más cercana.

```bash
cd web
npm install
npx vite --host        # http://localhost:5173/
```

La clave publicable de Supabase va en `web/src/cerca/backend.ts` (se puede cambiar con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`). **Calificar, avisar peligros, valorar trayectos y guardar la ficha en línea necesitan las sesiones anónimas activadas** en Supabase (Authentication → Sign In / Providers → Allow anonymous sign-ins); sin ellas, Aúna lo avisa y guarda la ficha en el navegador.

### Instalar como webapp

Aúna es una webapp instalable: `web/public/manifest.webmanifest` (nombre, íconos en `web/public/iconos/`, modo pantalla completa y un acceso directo a la guía por cámara). En el celular, desde el navegador: menú → "Agregar a pantalla de inicio" (Android) o Compartir → "Agregar a inicio" (iPhone). Instalar necesita HTTPS (o localhost). El service worker solo lo registra la guía, para no bajar el modelo de la cámara (11 MB) a quien solo abre el mapa.

### Voz con ElevenLabs

"Decirlo en voz alta" (Comunicar) y los resultados de "Identificar objetos" se dicen con una voz de ElevenLabs a través de la Edge Function `voz` (`supabase/functions/voz`): Aúna le manda el texto y recibe un mp3. La clave de ElevenLabs vive solo en la función. Si la función no está desplegada o falla, Aúna usa la voz del navegador sin avisar (y no vuelve a intentar en esa sesión). La guía por cámara sigue con su voz local: necesita responder al instante y sin red.

```bash
supabase secrets set ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... VOZ_ORIGENES="https://<tu-dominio>,*.<tu-proyecto>.pages.dev"
# solo para probar desde el notebook (no en producción): agregar "http://localhost:5173" a VOZ_ORIGENES, o VOZ_PERMITIR_LOCALHOST=1
supabase functions deploy voz --no-verify-jwt     # valida el origen; 20 pedidos/min por IP y 200/min en total por instancia
node --test supabase/functions/voz/voz.test.ts
```

- Modelo `eleven_flash_v2_5` en español (el de menor latencia). `ELEVENLABS_VOICE_ID` es la voz elegida en la biblioteca de ElevenLabs.
- Privacidad: el texto pasa por ElevenLabs (un mensaje que escribiste, tu ficha si eliges "Mi ficha", o lo que identificó la cámara). Las imágenes nunca salen del teléfono. La función no guarda ni registra los textos. Conviene activar el modo sin retención de datos de ElevenLabs si el plan lo permite.
- localhost ya no se acepta por defecto: hay que listarlo en `VOZ_ORIGENES` o poner `VOZ_PERMITIR_LOCALHOST=1`. La IP para el límite sale de `cf-connecting-ip` (la pone el proxy de Cloudflare delante de Supabase), no de `x-forwarded-for`, que el cliente puede falsificar.
- `VITE_VOZ=navegador` al compilar apaga ElevenLabs (por ejemplo, para la app Android).

`cerca-android/` envuelve el build (`npm run build`, carpeta `web/dist`) en un WebView: copia `dist/` a los assets de la app. Todavía no tiene proyecto de Gradle.

## Relevamiento del campus

`web/relevar.html` es la herramienta con la que el equipo recorre el campus de la UDD (demo de la hackathon) y etiqueta el grafo: por cada tramo, si es accesible en silla (y por qué no), pendiente, ruido, gente, banca cerca y guía podotáctil; además marca puntos (rampa, ascensor, escalera, entrada o baño accesible, guía podotáctil, acceso al campus) y graba caminos que faltan. Cada marca cambia `tramos` al instante: la ruta de Aúna se puede probar durante el recorrido. Sin señal, las marcas quedan en el teléfono y se envían solas. Spec: `docs/superpowers/specs/2026-12-06-rovalia-relevamiento-campus-design.md`.

- Solo escribe quien tiene el **código de equipo**. Se crea a mano en SQL (no se versiona): `insert into privado.relevamiento_codigos (codigo_sha256, equipo) values (sha256(convert_to('<código>', 'UTF8')), '<nombre del equipo>');`
- Las marcas viven en `public.relevamiento`; el ETL las vuelve a aplicar al final de cada carga (`privado.reaplicar_relevamiento()`), buscando cada tramo por su geometría.
- Para usarla en el celular hace falta HTTPS (GPS): el túnel de la guía por cámara sirve igual, con `https://<túnel>/relevar.html`.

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
