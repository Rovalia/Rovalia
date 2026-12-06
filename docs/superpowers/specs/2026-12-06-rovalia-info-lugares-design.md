# Rovalia: información de lugares (diseño)

> Fecha: 2026-12-06. Complementa `2026-12-05-rovalia-design.md`. Lo que decidió el equipo va sin marca; lo que decidió Claude va marcado **[decisión de Claude]**.

## 1. Para qué

La carga actual del grafo deja los lugares muy pobres: el mapa muestra paradas, bancas, parques, templos, baños y bibliotecas, pero no los comercios, y casi nada trae accesibilidad (OSM: 141 de ~4.000 comercios con `wheelchair`). La persona usa Rovalia en dos momentos:

1. **Eligiendo adónde ir.** Quiere ver opciones (un café, una farmacia) y descartar las que no le sirven: si puede entrar en silla, si hay baño accesible, si es ruidoso.
2. **En una crisis, buscando un safepoint.** Además de llegar, necesita saber si el lugar **tiene un protocolo**: una sala de calma o personal capacitado para crisis sensoriales.

El éxito es que, en Providencia y Las Condes, la persona vea más lugares con información de accesibilidad útil y con **su fuente a la vista**, para saber cuánto confiar.

## 2. Metas, no metas y anti-metas

**Metas**
- Una capa de comercios con su accesibilidad, filtrable.
- Ascensores de Metro en el mapa y el estado de las estaciones y sus ascensores, actualizado.
- Safepoints con protocolo (sala de calma, personal capacitado, hora silenciosa), con fuente y fecha.
- Que la persona pueda calificar un lugar (B), y que esas calificaciones, junto con otros textos, se ordenen en etiquetas (C).

**No metas**
- Cobertura fuera de Providencia y Las Condes.
- Datos de veredas (eso es del grafo; este diseño trata lugares).
- Una app de reseñas generalista: solo se califica accesibilidad y respuesta a crisis.

**Anti-metas (fallaría aunque funcione)**
- **Romper los términos de Google.** No se guarda nada de Google salvo `place_id`; sus reseñas no se usan para generar datos propios ni se guardan (ver §5).
- Mostrar "desconocido" como si fuera accesible.
- Presentar una etiqueta inferida por el clasificador como si fuera un dato verificado.
- Exponer quién calificó qué.

## 3. Lo que hay hoy

- `public.lugares(id, tipo, nombre, geom, es_safepoint, atributos jsonb, fuente, google_place_id)`. El ETL la **borra y recarga entera** en cada carga; los `id` cambian (supabase/README.md). `google_place_id` siempre es `null`.
- RPC `capas(bbox)` devuelve los lugares del recuadro. `safepoint_cercano(lat, lon)` elige el safepoint de menor costo `neuro`.
- El plan MVP define el Worker como Pages Functions de Cloudflare (`web/functions/`), con `GET /api/lugar/:placeId` que pide a Places API (New) `displayName,accessibilityOptions` sin guardar nada.
- La spec general ya prevé Supabase Auth (enlace por correo) para la red de ayuda.

## 4. Fuentes encontradas (recon del 2026-12-06)

| Fuente | Qué da | Cómo se lee | Riesgo |
|---|---|---|---|
| `metro.cl/api/estadoRedDetalle.php` | Estado de cada línea y estación (abierta/cerrada), JSON | HTTP GET | No es una API documentada; puede cambiar |
| Ficha de estación `metro.cl/el-viaje/estaciones/?estacion=XX` | Lista textual de ascensores y escaleras; cada uno marcado disponible o fuera de servicio (rojo + `fa-exclamation-triangle`) | Leer el HTML | Igual; cambiar el sitio rompe el lector |
| `metro.cl/js/estaciones.php?estacion=XX` | Coordenadas de los accesos; los de tipo `'D'` son ascensores | Leer el JS (arreglo `accesos`) | Igual |
| providencia.cl, página Discapacidad | ~11 dependencias municipales con rampa, ascensor o baño accesible (direcciones en texto) | Carga a mano | Se desactualiza |
| Noticias y sitios de cadenas | Hora silenciosa: todos los Unimarc, 32 tiendas Sodimac, Mallplaza Los Dominicos. Sala de autorregulación: Mallplaza Sur (fuera del área) | Carga a mano | Se desactualiza |
| OSM | Comercios (`shop`, `amenity`), `wheelchair`, `toilets:wheelchair`, `brand` | Ya en el ETL | Cobertura baja |
| Google Places (New) | `accessibilityOptions` y reseñas de cada comercio | En el momento, desde el Worker | Solo se guarda `place_id` |

Sin fuente usable: personal capacitado para crisis (no hay listado público), reseñas de accesibilidad o sensoriales fuera de Google.

## 5. Enfoques considerados

- **A. Fuentes públicas + carga curada + Google en el momento.** Elegido.
- **B. A + calificación propia de Rovalia.** Elegido, en paralelo.
- **C original: clasificar lugares leyendo reseñas de Google.** Descartado: los términos de Google prohíben guardar sus reseñas y derivar datos de ellas; arriesga la clave que usa A.
- **C elegida: un clasificador sobre fuentes que lo permiten** (comentarios de B, descripciones de OSM, textos de páginas curadas). Las reseñas de Google solo se muestran tal cual, con su atribución, cuando la persona abre la ficha.

El equipo pidió A, B y C en paralelo.

## 6. Diseño

### 6.1 Clave estable de lugar (base de las tres líneas)

Como los `id` de `lugares` cambian en cada carga, B y C no pueden apuntar a ellos. **[decisión de Claude]** Se agrega `lugares.clave text unique not null`, estable entre cargas:

| Origen | Clave |
|---|---|
| OSM | `osm:<node|way|relation>/<id>` |
| Paradas Metro (Croma) | `metro:<codigo>` con el código tal como viene de Croma (en combinaciones, el doble: `TB-TOB`); una clave por estación física |
| Ascensores Metro | `metro:<codigo>:asc:<lat5>,<lon5>` (coordenadas redondeadas a 5 decimales, no el orden del arreglo, que Metro puede cambiar) |
| Curados | `curado:<slug>` |

Calificaciones y etiquetas guardan `clave`, no `id`. Si un lugar desaparece de OSM, sus calificaciones quedan huérfanas y no se muestran (no se borran).

**[decisión de Claude]** Se pueden calificar comercios, safepoints y curados. Ascensores, paradas y bancas no: su estado lo da Metro o el grafo, y una calificación pegada al ascensor equivocado sería peor que ninguna.

### 6.2 Línea A: datos públicos

**A1. Comercios como lugares.** El ETL ya baja los POI (restaurantes, cafés, farmacias, bancos, bares, tiendas); hoy solo los usa para la aglomeración. Se cargan además en `lugares` con `tipo = 'comercio'`, `atributos.categoria` (`amenity` o `shop`), `atributos.wheelchair` y `atributos.toilets_wheelchair` si existen, y `atributos.brand`. `capas` los devuelve; el front los filtra por categoría y accesibilidad. "Sin dato" se muestra como "sin información".

**A2. Google en el momento.** Al tocar un comercio:
1. Si no tiene `google_place_id`, el Worker lo busca con Places Text Search (nombre + coordenadas, radio 50 m) y **guarda solo el `place_id`** en una tabla aparte `google_place_ids(clave, place_id, buscado_en)`. **[decisión de Claude]** Va aparte porque `lugares` se recarga entera.
2. Pide `displayName, accessibilityOptions, googleMapsUri` y los muestra tal cual, con la atribución que exige Google. No guarda nada más.
3. **[decisión de Claude]** Las reseñas (`reviews`, la tarifa más cara) se piden solo si la persona toca "ver reseñas de Google". El Worker limita las búsquedas por IP (p. ej. 30 por minuto) para acotar el costo.

**A3. Ascensores de Metro.** El ETL lee `js/estaciones.php` de las estaciones dentro del área y carga cada acceso `'D'` como lugar `tipo = 'ascensor'`, `atributos.estacion`. La lista de códigos sale de las 33 estaciones de Croma.

**A4. Estado de Metro.** Un job periódico lee `estadoRedDetalle.php` y las fichas de las estaciones del área, y escribe en `estado_metro(estacion, abierta bool, ascensores jsonb, actualizado_en)`. `ascensores` es la lista textual con `disponible` por ascensor. El texto de la ficha no se puede emparejar con certeza con las coordenadas de A3, así que el estado se muestra **por estación** ("2 de 6 ascensores fuera de servicio" + la lista). Si la lectura falla, se conserva el último dato y se muestra su hora. Esta tabla no la toca la recarga del ETL.

**A5. Carga curada.** Un archivo versionado `etl/data/lugares_curados.json`. Cada entrada lleva `clave`, `nombre`, coordenadas o `clave` de un lugar OSM existente, `protocolo` (`sala_calma`, `personal_capacitado`, `hora_silenciosa: {dias, desde, hasta}`), `accesibilidad`, `fuente_url`, `estado` y `verificado_en`. El ETL las une a `lugares` (marcando `es_safepoint` si tienen protocolo). Contenido inicial: las dependencias de Providencia, Mallplaza Los Dominicos y los locales Unimarc y Sodimac del área.

Verificación (decidido por el equipo):
- Lo que Claude carga desde fuentes públicas entra con `estado = 'fuente_publica'`, `fuente_url` y `verificado_en = null`. Se muestra "según fuente pública" con el enlace. Un dato que la fuente no da (p. ej. el horario exacto de la hora silenciosa) queda nulo, no se inventa.
- Cuando alguien del equipo lo confirma (llamando o yendo), cambia a `estado = 'verificado'` y anota `verificado_en`. Solo entonces se muestra "verificado".
- Cadenas: una entrada de tipo **regla por marca** (`{"regla": "brand", "brand": "Unimarc", ...}`) que el ETL expande a todos los lugares OSM con ese `brand` en el área; cada local hereda la fuente y el estado de la regla. Una entrada por local la sobrescribe.

`safepoint_cercano` **[decisión de Claude]** prefiere, a costo parecido (±20 %), un safepoint con protocolo, y la respuesta incluye `protocolo` y `fuente_url`.

### 6.3 Línea B: calificaciones de Rovalia

- Tabla `calificaciones(id, clave, usuario_id, entrada_silla, bano_accesible, ruido, protocolo_crisis, comentario, creado_en, oculta bool)`. Respuestas cerradas: `si | no | no_se` para cada pregunta; `ruido` de 1 a 3; `comentario` opcional (máx. 500 caracteres).
- Para calificar hay que iniciar sesión con Supabase Auth (la misma cuenta de la red de ayuda). Leer es público. **[decisión de Claude]**
- Una calificación vigente por persona y lugar (la nueva reemplaza a la anterior).
- Lo que se muestra es un resumen por lugar ("4 de 5 personas pudieron entrar en silla"), nunca quién calificó.
- Moderación: botón "reportar"; con 3 reportes el comentario se oculta hasta revisión manual. **[decisión de Claude]**
- RLS: cada persona inserta y edita solo las suyas; `anon` lee solo el resumen (vista o RPC), no las filas.

### 6.4 Línea C: clasificador

- Entrada, por lugar: comentarios de B, `description` y `wheelchair:description` de OSM, y el texto de la `fuente_url` de los curados.
- Salida: etiquetas de un vocabulario cerrado (`entrada_con_escalon`, `rampa`, `bano_accesible`, `ascensor`, `ruidoso`, `tranquilo`, `sala_calma`, `personal_capacitado`, `hora_silenciosa`), cada una con `valor` (`si`/`no`), `evidencia` (la frase citada), `fuente` y `confianza`.
- Tabla `etiquetas_lugar(clave, etiqueta, valor, evidencia, fuente, confianza, modelo, generado_en)`; no la toca la recarga del ETL.
- Modelo: Claude por API **[decisión de Claude: `claude-haiku-5-5`, salida estructurada]**. Corre en lote: nocturno, y cada 15 minutos sobre los lugares con comentarios nuevos desde la última pasada (sin disparo inmediato).
- En la ficha, las etiquetas se muestran **aparte** de los datos verificados, rotuladas "según comentarios" con la frase de evidencia. No cambian `accesible_silla` ni los costos de ruta.

## 7. Qué ve la persona

```
┌ Café Las Lilas ─────────────────────────┐
│ Datos       Entrada: sin información    │
│ (OSM)       Baño: no                    │
│ Google      Entrada accesible ✓         │
│             [ver reseñas en Google ↗]   │
│ Rovalia     3 de 4 pudieron entrar      │
│ Comentarios "tiene una rampa por el     │
│             costado" (rampa)            │
│ [Calificar este lugar]                  │
└─────────────────────────────────────────┘
```

Safepoint con protocolo: además, "Sala de calma · fuente: mallplaza.com · verificado 2026-12-06".

## 8. Restricciones

- Supabase `kfysmokfvcqryupexher`; migraciones con `apply_migration`; tests contra la base real en ZONA_TEST y esquema `rovalia_test`.
- Roles de la API solo leen salvo `calificaciones` (insert/update propias, autenticado).
- Las tablas nuevas que no salen del ETL (`estado_metro`, `google_place_ids`, `calificaciones`, `etiquetas_lugar`) **no** se borran en la recarga.
- Clave de Google solo en el Worker (secreto de Cloudflare).
- **[decisión de Claude] Jobs periódicos en Supabase**: Pages Functions no admite Cron Triggers y el plan gratuito de Workers no alcanza para leer ~33 fichas cada 5 min. Los jobs (A4 cada 5 min, C cada 15 min y nocturno) son Edge Functions de Supabase disparadas por `pg_cron` + `pg_net`. La clave de Anthropic vive en los secretos de Edge Functions.
- **[decisión de Claude] Escrituras del sistema con `service_role`**: las Edge Functions escriben `estado_metro` y `etiquetas_lugar` con la `service_role` (nativa en Supabase). El Worker escribe `google_place_ids` con una `service_role` guardada como secreto de Cloudflare. No hay RPC de escritura abiertas a `anon`.
- Lectores de metro.cl con User-Agent genérico, una petición por estación por ciclo.

## 9. Alcance

Decidido por el equipo: **solo base de datos, ETL y jobs**. Las líneas entregan tablas, RPC documentadas en `supabase/README.md` (como `ruta`) y Edge Functions. La ficha, los filtros, el botón "calificar", el Worker de `/api/lugar` y el login se conectan cuando el MVP tenga `web/` y Auth. En A2, eso significa: este plan crea `google_place_ids` y documenta el contrato; el código del Worker va en el plan del MVP.

## 10. Trabajo en paralelo

Las tres líneas dependen de §6.1 (`clave`). Orden: primero `clave` (una migración y un cambio en el ETL); después A, B y C en paralelo. C puede empezar con textos de OSM y curados antes de que B tenga comentarios.

## 11. Lo que queda al constructor

- Selectores exactos del HTML de metro.cl y el manejo de sus cambios.
- Prompt del clasificador y umbral de `confianza` para mostrar una etiqueta.
- Cómo se dibujan en el front los filtros y el estado de Metro.
- Nombres de RPC y su forma exacta, siguiendo el estilo de supabase/README.md.
