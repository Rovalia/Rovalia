<p align="center">
  <img src="docs/marca/auna-logo.png" alt="Aúna" width="160">
</p>

<h1 align="center">Rovalia · Aúna</h1>

<p align="center">
  Rutas accesibles y una guía por cámara para moverse por la ciudad sin depender de nadie.<br>
  Proyecto de hackathon · Providencia y Las Condes (Santiago) · campus UDD
</p>

---

**Aúna** es una webapp que busca caminos según cómo se mueve cada persona (en silla, con sensibilidad sensorial, adulta mayor o sin necesidades especiales), combina caminata con Metro y micro, y guía el trayecto. La **guía por cámara** describe lo que hay delante a una persona ciega que lleva el celular al pecho.

> **Rovalia describe, nunca ordena.** Dice «Ascensor a la derecha, a unos pasos.», nunca «gira» ni «cruza». Acompaña al bastón o al perro guía; no los reemplaza, y no sirve para decidir cuándo cruzar una calle.

## Contenido

- [Qué hay en el repo](#qué-hay-en-el-repo)
- [Inicio rápido](#inicio-rápido)
- [Aúna (la app)](#aúna-la-app)
- [Guía por cámara](#guía-por-cámara)
- [Demos de la hackathon](#demos-de-la-hackathon)
- [Relevamiento del campus](#relevamiento-del-campus)
- [Backend](#backend)
- [Voz con ElevenLabs](#voz-con-elevenlabs)
- [Tests](#tests)
- [Documentación y specs](#documentación-y-specs)
- [Licencia](#licencia)

## Qué hay en el repo

```
web/            Front (Vite + TypeScript, MapLibre, onnxruntime-web): todas las páginas
supabase/       Migraciones SQL, Edge Functions y contrato de las RPC (supabase/README.md)
etl/            Carga del grafo peatonal y los lugares (Python): OSM, Metro, Red, DEM
vision/         Servidor de detección para desarrollo y exportación del modelo ONNX
cerca-android/  Envoltorio WebView para Android (sin proyecto de Gradle todavía)
docs/           Specs, planes, marca y evidencia
```

Páginas de `web/`:

| Página | Qué es |
|---|---|
| `index.html` | **Aúna**: mapa, rutas, guía del trayecto, perfil y pedir apoyo |
| `guia.html` | Guía por cámara para personas ciegas |
| `carnet.html` | Carnet de apoyo con QR (se abre desde el perfil) |
| `relevar.html` | Herramienta del equipo para etiquetar el grafo en terreno |
| `salon.html` | Demo en el salón de la hackathon (pasos y brújula, sin GPS) |
| `campus.html` | Demo exterior en el campus UDD (el visor del salón con GPS) |
| `visor.html` | Solo el visor de video: la cámara, las cajas del modelo y sus avisos, sin ruta de A a B |
| `captura-golpes.html` | Captura del acelerómetro para diseñar la detección de golpecitos |

> Aúna antes se llamaba «Cerca»: el código sigue en `web/src/cerca/` y `cerca-android/`.

## Inicio rápido

Requiere Node.js.

```bash
cd web
npm install
npx vite --host        # http://localhost:5173/
```

El front ya apunta al proyecto de Supabase `kfysmokfvcqryupexher`; la clave publicable está en `web/src/cerca/backend.ts` y se cambia con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`.

**Probar en el celular.** La cámara, el GPS y la instalación necesitan HTTPS. Abre un túnel al puerto de Vite y permite su dominio:

```bash
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.trycloudflare.com npx vite --host
cloudflared tunnel --url http://localhost:5173     # abre https://<túnel>/, /guia.html, /relevar.html…
```

Para probar el build (y el modo sin conexión): `npm run build && npx vite preview --host`, con un túnel al puerto de `preview`.

## Aúna (la app)

`web/index.html`. **Abre directo en el mapa, sin registro.** El perfil es opcional, y lo secundario (opciones del mapa, origen y tipo de ruta, detalles al calificar, más opciones del perfil) va plegado para que se vea poco a la vez. Dos paneles y un botón de apoyo siempre a mano.

| Función | Qué hace | Backend |
|---|---|---|
| **Ir a un lugar** | Buscas un lugar habilitado (OSM, Metro y curados; filtros de pausa y acceso) o una dirección (Nominatim, acotado a Providencia y Las Condes), o tocas el mapa. La ficha muestra calificaciones, etiquetas y, en Metro, el estado de la estación. «Ir aquí» sale desde tu ubicación con el tipo de ruta de tu perfil; «Cambiar desde dónde sales o el tipo de ruta» se abre solo si no hay ubicación. | `capas`, `lugar`, `resumen_calificaciones`, `etiquetas_de_lugar`, `estado_metro_estacion` |
| **Cómo ir** | «Solo a pie» (hasta 10 km) o «A pie, en Metro y micro»: combina la caminata con Metro y micros según el perfil, la afluencia de cada línea a esa hora y los ascensores en vivo. | `ruta`, `ruta_transporte` |
| **Guía** | La ruta del perfil comparada con la `normal`, tu posición en vivo, la distancia a la llegada y si te alejaste. Con transporte muestra las etapas y dibuja cada línea con su color; la guía por cámara dice la estación o parada, la línea, la dirección, cuándo se acerca la bajada y cuándo sigues a pie. También: «Buscar una pausa cercana». | `ruta`, `safepoint_cercano` |
| **Alertar un peligro** | Un botón por tipo. Un toque guarda un aviso anónimo que todos ven en el mapa durante 7 días (30 si es una obra); la guía avisa al acercarte, también en voz si lo pides. | `avisar_peligro`, `peligros` |
| **Encuesta** | Al terminar valoras el camino: si llegaste y una nota de 1 a 5; accesibilidad, ruido y comentario son opcionales. | `valorar_trayecto` |
| **Mi perfil** | Ficha de apoyo, perfil de ruta preferido y hasta 5 contactos de emergencia, con una sesión anónima (RLS: solo la dueña la lee); sin sesión, queda en el navegador. Desde ahí, el carnet con QR. El seguimiento con tutor es una demostración y solo aparece con `?demo`. | `fichas` |
| **Pedir apoyo** | 131/132/133, tus contactos (llamar, SMS o WhatsApp con tu ubicación), mostrar o decir un mensaje, identificar objetos con la cámara y la pausa más cercana. | `safepoint_cercano`, función `voz` |

> [!IMPORTANT]
> Calificar, avisar peligros, valorar trayectos y guardar la ficha en línea necesitan las **sesiones anónimas** activadas en Supabase (Authentication → Sign In / Providers → Allow anonymous sign-ins). Sin ellas, Aúna lo avisa y guarda la ficha en el navegador.

### Instalar como webapp

`web/public/manifest.webmanifest` define el nombre, los íconos (`web/public/iconos/`), la pantalla completa y un acceso directo a la guía por cámara. En el celular: menú → «Agregar a pantalla de inicio» (Android) o Compartir → «Agregar a inicio» (iPhone). Necesita HTTPS (o localhost).

El service worker solo lo registra la guía, para no bajar el modelo de la cámara (11 MB) a quien solo abre el mapa.

### Android

`cerca-android/` envuelve el build (`npm run build`, carpeta `web/dist`) en un WebView: copia `dist/` a los assets de la app. El build usa rutas relativas, así que el mismo `dist/` sirve en Cloudflare Pages y en Android. Todavía no tiene proyecto de Gradle. Compila con `VITE_VOZ=navegador` para no usar ElevenLabs.

## Guía por cámara

`web/guia.html`. La persona lleva el celular al pecho, con la cámara hacia adelante y auriculares. La guía dice lo nuevo que aparece delante (puertas, escaleras, ascensores, obstáculos…) y avisa con un pitido, que se acelera al acercarse, de lo que hay en el camino. No necesita mapa. Al cruzar una puerta que estaba buscando (cerca y al frente, y deja de verse) dice «Pasaste la puerta.».

**El modelo corre en el celular:** `web/public/modelos/guia.onnx` (YOLOE-26n, 11 MB, onnxruntime-web) se descarga al abrir la página y queda guardado para usarse sin internet. Para probar basta con [el inicio rápido](#inicio-rápido) y abrir `https://<túnel>/guia.html`.

Specs: [diseño §13](docs/superpowers/specs/2026-12-05-rovalia-design.md), [mejoras](docs/superpowers/specs/2026-12-05-rovalia-guia-camara-mejoras-design.md), [describe todo](docs/superpowers/specs/2026-12-06-rovalia-guia-camara-describe-todo-design.md), [voz](docs/superpowers/specs/2026-12-06-rovalia-guia-voz-design.md), [trayecto](docs/superpowers/specs/2026-12-06-rovalia-guia-trayecto-design.md).

<details>
<summary><strong>Servidor de detección en el notebook (solo desarrollo)</strong></summary>

Sirve para probar el modelo grande (`yoloe-26s-seg.pt`) desde el celular. Solo se usa si la URL trae `?servidor=` en esa visita, y no queda guardado en el celular.

**1. Servidor**

```bash
cd vision
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # en Linux/macOS: .venv/bin/pip
ROVALIA_MODELO=1 .venv/Scripts/python -m uvicorn servidor:app --port 8000
```

- La primera vez descarga `yoloe-26s-seg.pt` y el codificador de texto `mobileclip2_b.ts` (no se versionan).
- `GET http://localhost:8000/salud` debe responder `{"ok":true,"modelo":"yoloe-26s-seg.pt"}`.
- No guarda las imágenes ni las escribe en los logs: las procesa en memoria y las descarta.

**2. Túnel** (la página es HTTPS y necesita `wss://`)

```bash
cloudflared tunnel --url http://localhost:8000
```

La dirección `https://<algo>.trycloudflare.com` cambia cada vez que se abre el túnel.

**3. Abrir la página con el servidor**

```
https://<pagina>/guia.html?servidor=wss://<algo>.trycloudflare.com/ws
```

Por privacidad (la página manda imágenes de la cámara), solo se aceptan `wss://` a `*.trycloudflare.com`, `localhost` o un servidor agregado a `SERVIDORES_PERMITIDOS` en `web/src/guia/detectorRemoto.ts`. Cualquier otro `?servidor=` se ignora.

</details>

<details>
<summary><strong>Vocabulario y regenerar el modelo del celular</strong></summary>

```bash
cd vision && .venv/Scripts/python exportar_onnx.py
```

Si la exportación de YOLOE fallara, el script usa YOLO26n con las clases COCO; en ese caso la página avisa «En modo sin conexión solo reconozco bancas y obstáculos».

`vision/vocabulario.py` define las clases: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole` y, al final, prototipos extra que la guía anuncia con una clave ya usada o nueva: puerta de vidrio (`puerta`), mesa (dos textos), mostrador, macetero y columna.

- Una clave puede tener varios textos: el modelo evalúa cada uno por separado.
- **Lo nuevo se agrega siempre al final**, para no mover los índices del ONNX. Si algo no se reconoce bien, se cambia el texto en inglés o se agrega un prototipo al final (nunca la clave en español ni el orden de lo existente) y se vuelve a exportar.
- Para una clase difícil, `DESCRIPCIONES` le da varias frases y el modelo usa el promedio de sus embeddings. Hoy: la puerta («a photo of a door», «a photo of a wooden door», «a photo of an open door») y la puerta de vidrio («a photo of a glass door», «glass doors», «a glass entrance door»).
- La puerta tiene un umbral propio más bajo (`CONF_POR_CLASE`: 0,15 en vez de 0,35, igual en `web/src/guia/tipos.ts`). Con confianza bajo 0,35, la guía la anuncia solo si la ve en 2 de 3 cuadros seguidos.

</details>

## Demos de la hackathon

Páginas aparte que **no tocan la app**: solo importan módulos de la guía (golpecitos, escucha, voz, cámara). Se pide el destino con dos golpecitos en la parte de atrás del celular y la voz.

- **`salon.html`**: en el salón de la hackathon, de un punto fijo a varios destinos, con la posición estimada por pasos y brújula sobre la ruta de `ruta_recinto`. Parámetros: `?desde=R1`, `?perfil=normal|neuro|silla|mayor|ciego`, `?paso=0.65`, `?brujula=no`, `?voz=navegador`, `?pitido=no`, `?camara=no`, `?audio=parlante`. [Spec](docs/superpowers/specs/2026-12-06-rovalia-demo-salon-design.md).
- **`campus.html`**: el mismo visor en el campus UDD, con la ruta de `ruta` desde la posición del GPS y el GPS corrigiendo el avance. La landing lo abre con el destino.
- **`visor.html`**: solo el visor de video, sin destino, ruta, GPS ni micrófono. Un botón «Empezar»: abre la cámara, corre el modelo del celular (~4 cuadros por segundo) y dibuja cada detección sobre el video (rojo: obstáculo en el camino, que hace pitar; verde: puerta, escalera, ascensor, banca o salida; amarillo: el resto). Dice lo que la guía diría: lo urgente corta, y lo demás se dice solo si la voz está libre. Parámetros: `?voz=navegador`, `?pitido=no`, `?cajas=no`, `?debug=si`. En el celular: `https://<túnel>/visor.html`.

## Relevamiento del campus

`web/relevar.html` es la herramienta con la que el equipo recorre el campus UDD y etiqueta el grafo. Por cada tramo marca si es accesible en silla (y por qué no), la pendiente, el ruido, la gente, si hay banca cerca y guía podotáctil. También marca puntos (rampa, ascensor, escalera, entrada o baño accesible, guía podotáctil, acceso al campus) y graba caminos que faltan. [Spec](docs/superpowers/specs/2026-12-06-rovalia-relevamiento-campus-design.md).

- Cada marca cambia `tramos` al instante, así que la ruta de Aúna se puede probar durante el recorrido. Sin señal, las marcas quedan en el teléfono y se envían solas.
- Las marcas viven en `public.relevamiento`; el ETL las vuelve a aplicar al final de cada carga (`privado.reaplicar_relevamiento()`), buscando cada tramo por su geometría.
- En el celular hace falta HTTPS (GPS): `https://<túnel>/relevar.html`.
- Solo escribe quien tiene el **código de equipo**. Se crea a mano en SQL y no se versiona:

  ```sql
  insert into privado.relevamiento_codigos (codigo_sha256, equipo)
  values (sha256(convert_to('<código>', 'UTF8')), '<nombre del equipo>');
  ```

## Backend

Supabase (proyecto `kfysmokfvcqryupexher`) con PostGIS y pgRouting. Datos de Providencia y Las Condes: OpenStreetMap, Croma Red Movilidad y Copernicus DEM.

- **Contrato de las RPC** (`ruta`, `ruta_transporte`, `capas`, `calificar`, `avisar_peligro`…), costos por perfil y reglas para el front: [`supabase/README.md`](supabase/README.md).
- **Migraciones**: `supabase/migrations/`. Se aplicaron en producción con `apply_migration`, con marcas de tiempo distintas a los nombres de archivo. **No uses `supabase db push`** sin alinear antes el historial (detalles en `supabase/README.md`).
- **Escritura**: los roles de la API solo escriben por RPC (que son las que validan); cada persona escribe y borra su propia fila de `fichas`.

Edge Functions (`supabase/functions/`):

| Función | Qué hace |
|---|---|
| `voz` | Texto → mp3 con ElevenLabs ([ver abajo](#voz-con-elevenlabs)) |
| `estado-metro` | Cada 5 min (pg_cron + pg_net) lee el estado de la red y las estaciones en metro.cl |
| `clasificar` | Cada 15 min clasifica los comentarios nuevos de los lugares; completo de noche |

### ETL

`etl/` construye el grafo peatonal y los lugares (red y POIs de OSM, Metro y ascensores, paradas de Red, pendiente del DEM, lugares curados) y los carga en Supabase.

```bash
cd etl
pip install -r requirements.txt
echo "DATABASE_URL=postgresql://..." > .env
python -m rovalia_etl.main            # --sin-red: usa solo lo que está en etl/cache
```

Los `id` de tramos y lugares cambian en cada carga; los lugares se identifican entre sesiones por su `clave`.

## Voz con ElevenLabs

«Decirlo en voz alta» (Comunicar), los resultados de «Identificar objetos» y las demos hablan con una voz de ElevenLabs a través de la Edge Function `voz`: Aúna le manda el texto y recibe un mp3. La clave de ElevenLabs vive solo en la función. Si la función no está desplegada o falla, Aúna usa la voz del navegador sin avisar (y no vuelve a intentar en esa sesión). La guía por cámara sigue con su voz local, porque necesita responder al instante y sin red.

```bash
supabase secrets set ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... VOZ_ORIGENES="https://<tu-dominio>,*.<tu-proyecto>.pages.dev"
supabase functions deploy voz --no-verify-jwt     # valida el origen; 20 pedidos/min por IP y 200/min en total por instancia
```

- Modelo `eleven_flash_v2_5` en español (el de menor latencia). `ELEVENLABS_VOICE_ID` es la voz elegida en la biblioteca de ElevenLabs.
- **localhost no se acepta por defecto**: para probar desde el notebook, agrégalo a `VOZ_ORIGENES` o pon `VOZ_PERMITIR_LOCALHOST=1` (nunca en producción). Para oír la voz en el celular por un túnel, arranca Vite con `VITE_VOZ_PROXY=si`: `/voz-dev` pasa a la función con origen localhost.
- La IP para el límite sale de `cf-connecting-ip` (la pone el proxy de Cloudflare delante de Supabase), no de `x-forwarded-for`, que el cliente puede falsificar.
- `VITE_VOZ=navegador` al compilar apaga ElevenLabs.
- **Privacidad:** el texto pasa por ElevenLabs (un mensaje que escribiste, tu ficha si eliges «Mi ficha», o lo que identificó la cámara). Las imágenes nunca salen del teléfono. La función no guarda ni registra los textos. Conviene activar el modo sin retención de datos de ElevenLabs si el plan lo permite.

## Tests

```bash
cd web && npm test                                        # vitest (front)
cd web && npm run build                                   # chequeo de tipos + build
node --test supabase/functions/voz/voz.test.ts            # Edge Functions (igual en clasificar/ y estado-metro/)
cd etl && pytest                                          # ETL y SQL
cd vision && .venv/Scripts/python -m pytest -v            # rápidos
cd vision && .venv/Scripts/python -m pytest -m modelo -v  # carga el modelo real
```

## Documentación y specs

Los diseños y planes están en [`docs/superpowers/specs/`](docs/superpowers/specs/) y [`docs/superpowers/plans/`](docs/superpowers/plans/). El punto de partida es el [diseño general](docs/superpowers/specs/2026-12-05-rovalia-design.md).

## Licencia

La detección usa [Ultralytics](https://github.com/ultralytics/ultralytics) (YOLOE-26 y YOLO26), con licencia **AGPL-3.0**. Para la hackathon no hay problema; si Rovalia sigue, hay que publicar el código o pagar la licencia comercial de Ultralytics.
