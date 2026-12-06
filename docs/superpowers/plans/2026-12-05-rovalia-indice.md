# Rovalia: índice de planes

Un solo lugar para ver qué plan cubre qué, en qué orden van, de qué depende cada uno y quién lo ejecuta. Los planes siguen siendo los documentos de trabajo; este índice no los reemplaza.

**Spec:** `docs/superpowers/specs/2026-12-05-rovalia-design.md` · **Rama:** `Romain` (PR #1) · **Supabase:** `kfysmokfvcqryupexher`

## Los planes

| Plan | Qué construye | Spec | Núcleo | Quién | Estado (2026-12-05) |
|---|---|---|---|---|---|
| [Grafo](2026-12-05-rovalia-grafo.md) | Ingesta OSM/DEM/Croma, carga en Supabase, RPC `ruta`, `capas`, `puntos_falla`, `safepoint_cercano` | §7.2–7.4 | Sí | sesión `rovalia-43` | **Terminado**: datos reales cargados; contrato con respuestas reales en `supabase/README.md`. 96,5 % de los tramos con accesibilidad `desconocido` (dato para el pitch) |
| [Mapa (MVP), Tasks 6–8](2026-12-05-rovalia-mvp.md) | API en Pages Functions, mapa web por perfil, vista planificador, despliegue en Cloudflare | §7.5–7.6 | Sí (rutas `silla`/`normal`) | **sin asignar** | Sin empezar. Sus Tasks 1–5 están reemplazadas por el plan del grafo |
| [Guía por cámara](2026-12-05-rovalia-guia-camara.md) | Servidor YOLOE-26 en el notebook, página `guia.html` con voz y tono, respaldo ONNX en el celular | §13 | Sí | agente dedicado | **Software hecho y en `Romain`** (Tasks 1–5, revisión con 10 correcciones; 67 + 9 tests). Faltan las pruebas con personas: celular, UDD, ensayo con ojos vendados. Ojo: el `.wasm` de onnxruntime-web pesa 29,5 MB y Pages acepta 25 MiB por archivo |
| [Red de ayuda](2026-12-05-rovalia-red-ayuda.md) | Pedidos y SOS, avisos en vivo, escalamiento, central SOSAFE simulada | §8 | No | **sin asignar** | Sin empezar |

## Dependencias

```
Grafo ──(RPC ruta, capas, puntos_falla)──► Mapa (MVP 6–7)
  │
  └──(RPC safepoint_cercano)──► Red de ayuda (Task 5; sin él la app dice "No encontramos un lugar tranquilo cerca")

Mapa (MVP Task 6 Step 1: scaffolding de web/) ──► Red (Task 4) y Guía (Task 2): el que llegue primero lo crea
Mapa (MVP Task 8: despliegue en Pages) ──► demo en celulares de la Red y de la Guía (o túnel de cloudflared como alternativa)
Guía ──(enlace "Pedir ayuda a un voluntario")──► Red: solo un link a red.html; no bloquea
```

La guía por cámara no depende del grafo: funciona sin mapa.

## Orden sugerido

1. **Ya:** terminar el grafo (Task 8). En paralelo, empezar la guía por cámara (Tasks 1–3, que no tocan `web/` compartido salvo `src/guia/`) y el mapa (MVP Task 6).
2. **Después:** guía Task 5 y mapa Task 7. Red de ayuda Tasks 1–3, que son solo base de datos.
3. **Al final:** despliegue (MVP Task 8), red Tasks 4–6, guía Task 4 (respaldo local) y Task 6 (prueba en la UDD).

Si se acaba el tiempo, vale la prioridad de la spec §9: (1) carga OSM + ruta `silla`/`normal` y guía por cámara con el notebook, (2) mapa web, (3) respaldo de la guía en el celular, (4) perfiles `neuro` y `mayor`, (5) vista planificador, (6) Google Places, (7) agente. La red de ayuda va después del núcleo; su propio plan dice qué recortar.

## Lo que comparten (para no pisarse)

| Recurso | Regla |
|---|---|
| Migraciones de Supabase | Grafo: `20261205000001…0099`. Red: `20261205000101…0199`. Se aplican con `apply_migration` del MCP de Supabase |
| Esquema `extensions` | PostGIS y pgRouting viven ahí: toda función lleva `set search_path = public, extensions` |
| Grants | Las RPC del grafo: `anon` y `authenticated`. Las de la red: solo `authenticated` |
| Carpeta `web/` | Un solo proyecto de Cloudflare Pages con varias páginas: `index.html` (mapa), `red.html`, `central.html`, `guia.html`. Cada plan agrega su página a `build.rollupOptions.input` en `vite.config.ts`; el código va en `src/` (mapa), `src/red/` y `src/guia/` |
| Secretos | `etl/.env` (`DATABASE_URL`), `web/.dev.vars` (claves del Worker), `web/.env.local` (`VITE_SUPABASE_*`, públicas). Ninguno se versiona |
| Tests SQL | Grafo: `etl/tests/`. Red: `supabase/tests/` con su propio venv |
| Python | `etl/` (grafo) y `vision/` (guía), cada uno con su `.venv` |
| Contrato del grafo | `supabase/README.md` (lo escribe el grafo en su Task 8). Cambios ya acordados: `ruta` agrega `costo` y el error `muy_lejos` (> 10 km en línea recta); `puntos_falla` trae `properties.capa = 'tramo' \| 'nodo'`; recuadros de más de 0,1° dan `bbox_muy_grande` (400 vía PostgREST); de Croma solo se cargan las 33 estaciones de Metro, y las paradas de bus vienen de OSM |
| Git | Todos en `Romain`; `git pull --rebase` antes de cada push; commits con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` |

## Pendiente de decidir

- Quién ejecuta el mapa (MVP 6–8), la guía por cámara y la red de ayuda.
- Acceso a la cuenta de Cloudflare del equipo (MVP Task 8) y clave de Google Places (MVP Task 6).
- En el panel de Supabase, desactivar "Confirm email" (red de ayuda, Task 4).
