# Evidencia: flujo completo (ruta por el grafo → guía con visión), versión UDD, mapa Providencia + Las Condes

Fecha: 2026-12-06 · Código: `main` en `2d850b8` (sincronizado con `origin/main`) · Backend: Supabase `kfysmokfvcqryupexher` (producción).

El flujo probado es el de la demo UDD: la landing (`index.html?udd`, "Ir aquí") abre `campus.html?destino=…&dlat=…&dlon=…`.
Esa página **(1)** pide la ruta al RPC `ruta` (grafo de veredas) desde el GPS hasta el destino, **(2)** guía con voz
corrigiendo el avance con el GPS y **(3)** mira la cámara con el modelo del celular (`guia.onnx`, YOLOE-26n en
onnxruntime-web) para avisar de los obstáculos en el camino.

## 1. El grafo cargado es el mapa completo

Consultado en la base de datos:

| | |
|---|---|
| Nodos / tramos | 23 375 / 30 453 |
| Red | 1 443,6 km de veredas |
| Extensión | lon −70,636 a −70,461 · lat −33,469 a −33,364 (Providencia + Las Condes, `etl/rovalia_etl/config.py`) |
| Conectividad (`pgr_connectedComponents`) | 23 368 nodos (99,97 %) en un solo componente; el resto son 3 islas de 2 o 3 nodos |
| Tramos en el campus UDD | 358 (19 ya relevados en terreno) |

## 2. Rutas reales del RPC `ruta` (`rutas.mjs` → `rutas.json`)

5 trayectos × 4 perfiles: los 20 pedidos responden HTTP 200, sin error, en 0,2 a 0,5 s.

| Trayecto | normal | silla | mayor | neuro |
|---|---|---|---|---|
| UDD: paradero Av. La Plaza → biblioteca | 369 m | 460 m | 369 m | 369 m |
| UDD: biblioteca → Salcobrand | 439 m | 530 m | 439 m | 439 m |
| Providencia: Pedro de Valdivia → Costanera Center | 1 407 m | 1 407 m | 1 551 m | 1 505 m |
| Providencia → Las Condes: Tobalaba → Escuela Militar | 1 970 m | 2 012 m | 1 992 m | 2 190 m |
| Las Condes: Manquehue → UDD | 7 092 m | 7 470 m | 7 165 m | 8 137 m |

Los perfiles cambian la ruta (p. ej. en silla, el camino en el campus es 25 % más largo porque evita los tramos no
accesibles). Las coordenadas de las estaciones de Metro son aproximadas.

## 3. Visión sola (`vision.mjs` → `vision-*.json`, `capturas/05-vision-*.png`)

En Chrome, con la cámara alimentada por una foto real (`bus.jpg` de Ultralytics), corren el modelo del celular y
`crearGuia().decidir()`, el mismo código que la guía. El modelo carga en 0,3 a 0,5 s y procesa cada cuadro en unos 70 ms.

| Cámara | Detecciones | Lo que dice la guía |
|---|---|---|
| `camara.jpg`: dos personas a la izquierda | persona 0,81 · persona 0,63 | "Persona a la izquierda, cerca." (una vez, sin pitido: no están en el camino) |
| `camara-persona-al-frente.jpg`: una persona justo delante | persona 0,88 (centro) · 0,83 · 0,63 | **"Persona en el camino."** urgente, con pitido continuo |

## 4. Flujo completo en el navegador (`recorrido.mjs` → `recorrido*.json`, `capturas/`)

`campus.html` real en Chrome (sin interfaz gráfica, pantalla de celular 390×844), con destino de la landing, GPS simulado
recorriendo la ruta que devolvió el RPC (±5 m, una lectura cada 0,8 s) y la cámara alimentada con el video de la foto.
Se registra cada frase que la guía manda a la voz.

### 4a. Campus UDD: paradero → biblioteca, con una persona al frente (`recorrido.json`, `video-udd-paradero-a-biblioteca.webm`)

```
  2.3  Buscando el camino a la biblioteca…
  2.8  Vamos a la biblioteca, a 384 metros. El camino parte hacia el norte. Camina derecho unos 14 metros; ahí giras a tu derecha…
  3.7  Alto. Persona muy cerca.                                   ← cámara
  5.4  Camino bloqueado y no hay otro. Pasa con cuidado por un lado, o espera.   ← cámara
  7.8  En 3 metros giras a tu derecha.
  8.4  Ahora, gira a tu derecha.
  …    (7 giros en total, anunciados a 2 o 3 m y al llegar a cada uno)
119.1  Llegaste a la biblioteca.
```

En la bitácora de la página: `ruta gps→landing: 384.4 m, 10 puntos` y `cámara (cerca): Alto. Persona muy cerca.`.
Recorrido final: 383,5 / 384,4 m. Ver `capturas/02-ruta-calculada.png`: ruta, aviso de la cámara y la imagen en la misma pantalla.

### 4b. Mapa completo: Tobalaba (Providencia) → Escuela Militar (Las Condes) (`recorrido-providencia.json`, `video-providencia-tobalaba-a-escuela-militar.webm`)

La misma página UDD, con un destino fuera del campus: 2 015 m, 24 frases de giro y "Llegaste a Metro Escuela Militar."
(recorrido final: 2 014,4 / 2 015,1 m). La cámara ve dos personas a un lado: no dice nada (correcto: no están en el camino).

## Qué no prueba y qué se vio

- **Simulado, no en terreno.** El GPS es simulado (sobre la geometría de la ruta, sin ruido) y la cámara es una foto fija
  con ruido. No hay pasos (Chrome de escritorio no tiene acelerómetro): el avance lo corrige solo el GPS. Por eso, al
  empezar, la página dice "Sin permiso para el sensor de movimiento…".
- **La voz es la del navegador** (`?voz=navegador`), simulada para registrar cada frase. ElevenLabs no se probó: el
  precalentamiento `GET /functions/v1/voz` responde 405 (no afecta: después se pide con POST).
- **"cámara on (reabierta N)"**: la app cree que la imagen está congelada y reabre la cámara cada 2 s. Es un efecto del
  video falso (casi idéntico entre cuadros); igual detecta entre reaperturas. Con una cámara real no debería pasar.
- **Hallazgo:** con un obstáculo que no se va, el campus dice "Camino bloqueado y no hay otro" cada 30 s (la bitácora
  muestra `bloqueo por Persona: sin el plano del salón`). El desvío por obstáculo usa el plano del salón, que el campus
  no tiene, así que afuera no busca otra ruta por el grafo de veredas. Además una persona quieta y cerca cuenta como
  bloqueo: el código excluye a las personas solo del caso "al frente" (`alFrente` en `campus.ts`), no del pitido cercano.
- **`gps: error 2`** aparece a veces en la bitácora: lo produce el GPS simulado de Playwright, no la app.

## Reproducir

```bash
cd web && npx vite --port 5287 --strictPort --host 127.0.0.1
# en otra terminal, con playwright-core instalado (usa el Chrome del sistema):
cd docs/evidencia/2026-12-06-flujo-completo
node rutas.mjs
node vision.mjs http://127.0.0.1:5287 <node_modules con playwright-core> camara
node vision.mjs http://127.0.0.1:5287 <node_modules con playwright-core> camara-persona-al-frente
node recorrido.mjs http://127.0.0.1:5287 <node_modules con playwright-core> camara-persona-al-frente
CASO=providencia_a_las_condes_metro_tobalaba_a_metro_escuela_militar node recorrido.mjs http://127.0.0.1:5287 <…> camara
```

Los `.y4m` (videos de la cámara falsa) se generan desde `bus.jpg` de Ultralytics con `camara_y4m.py`:
`python camara_y4m.py <bus.jpg> camara.y4m` y `python camara_y4m.py <bus.jpg> camara-persona-al-frente.y4m 0,560,320,800`.
