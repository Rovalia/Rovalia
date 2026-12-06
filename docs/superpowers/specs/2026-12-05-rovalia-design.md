# Rovalia: documento de diseño

**Fecha:** 2026-12-05
**Estado:** borrador para revisión del equipo
**Track:** 01 · Sociedad, Ciudades y Territorio (CChC)

> Convención: lo que decidió el equipo va sin marca. Lo que propuso Claude y el equipo todavía no ha confirmado va marcado como **[propuesta]**.

---

## 1. Intención

La información con que se planifican las ciudades está dispersa y es ilegible (enunciado del track). En movilidad esto le pega más fuerte a quien menos margen tiene. Para una persona en silla de ruedas, una persona neurodivergente o un adulto mayor, la "ruta más corta" de Google Maps puede pasar por una vereda sin rebaje, por una avenida ensordecedora o por una cuesta sin dónde sentarse.

**Rovalia es movilidad inteligente para personas con discapacidad, neurodivergentes y de tercera edad.** Junta en un solo grafo datos que hoy no se hablan entre sí (calles de OpenStreetMap, transporte público, ruido, lugares) y calcula rutas según lo que necesita cada persona.

Esos mismos datos, vistos al revés, muestran **dónde falla la ciudad**. Eso es lo que le sirve a quien planifica, y es lo que conecta el proyecto con el track.

Para una persona ciega, Rovalia es además una **guía por cámara** (parte del núcleo, decidido por el equipo): con el celular al pecho y auriculares, le dice qué tiene delante y la orienta hacia una puerta, una escalera o un ascensor, incluso en lugares que ningún mapa tiene (§13).

Rovalia tiene una segunda parte: **una red de ayuda entre personas**. Quien lo necesita puede pedir ayuda puntual (por ejemplo, una persona ciega que necesita cruzar una calle) o apretar un **SOS de crisis** (por ejemplo, una persona neurodivergente que se está desregulando). El aviso llega a sus contactos de confianza, a voluntarios registrados cercanos y, si hace falta, a la central de seguridad municipal vía SOSAFE (simulada en la hackathon). El mapa y la red se conectan: el SOS guía a la persona al safepoint más cercano.

## 2. Para quién

| Perfil | Qué necesita de una ruta |
|---|---|
| Persona en silla de ruedas / movilidad reducida | Tramos transitables: rebajes en los cruces, sin escaleras y paradas de transporte accesibles |
| Persona neurodivergente | Poco ruido y poca gente; *safepoints* (lugares tranquilos donde parar) cerca del camino |
| Adulto mayor | Pocas pendientes, trayectos cortos entre lugares de descanso (bancas, plazas) |
| Quien planifica (municipio, CChC) | Ver dónde la ciudad obliga a desviarse o donde no hay información |
| Persona ciega o con baja visión (red de ayuda) | Pedir a alguien cercano que la acompañe a cruzar o en un tramo difícil |
| Voluntario registrado (puede ser un adulto mayor) | Recibir pedidos cercanos, aceptarlos y saber cómo ayudar a esa persona |
| Contacto de confianza | Enterarse de inmediato si la persona que lo eligió está en crisis, y dónde está |

| Persona ciega o con baja visión (guía por cámara) | Saber qué tiene delante y llegar a una puerta, escalera o ascensor en un lugar que ningún mapa tiene (§13) |

## 3. Historia de la demo **[propuesta]**

**Mismo viaje, tres personas.** De **Metro Tobalaba** (zona muy concurrida, junto al Costanera Center) al **Hospital del Salvador** (Providencia).

1. **Silla de ruedas:** la ruta evita tramos sin rebaje y escaleras.
2. **Neurodivergente:** la ruta va por calles tranquilas en lugar de por Av. Providencia, y muestra safepoints en el camino.
3. **Adulto mayor:** la ruta evita pendientes y pasa por bancas y plazas.

En el mapa se ven **tres rutas distintas para el mismo origen y destino**. Al final, la **vista para quien planifica** muestra los tramos donde la ruta accesible tuvo que desviarse o donde no hay datos.

**Segunda parte: la red de ayuda [propuesta].** Con tres pantallas (dos celulares y un computador):
1. La persona neurodivergente aprieta **SOS** en el camino. Su contacto de confianza y un voluntario cercano reciben el aviso al instante, con lo que ella configuró ("no me toquen, hablen bajo"). La app la guía al safepoint más cercano.
2. Nadie acepta en el tiempo límite (en la demo, acortado a 30 s): el aviso **escala a la "Central municipal (simulada)"**, que se ve llegar en vivo en el computador, con su punto en el mapa.
3. Variante corta: una persona ciega pide ayuda para cruzar y un voluntario la acepta.

**Tercera parte: guía por cámara [propuesta].** En la UDD, que no está en ningún mapa: una persona con los ojos vendados, el celular al pecho y auriculares, elige "ascensor" y Rovalia la orienta hasta la puerta del ascensor avisando de las personas que se cruzan. A mitad de camino se apaga el notebook: la guía sigue en "modo sin conexión".

## 4. Objetivos, no-objetivos y anti-objetivos

**Objetivos**
- Rutas a pie por perfil, en **Providencia y Las Condes**, calculadas sobre un grafo propio.
- Un grafo de conocimiento que una calles, paradas de transporte, lugares y safepoints.
- Un mapa web donde se elige el perfil, el origen y el destino, y se ve la ruta con su explicación ("evita 2 tramos sin rebaje").
- Una vista para quien planifica con los puntos de falla.
- Una guía por cámara para personas ciegas que funciona sin mapa (§13).
- Una red de ayuda: pedido de ayuda puntual y SOS de crisis, con aviso escalonado a contactos de confianza, voluntarios cercanos y la central municipal (SOSAFE simulado).

**No-objetivos (por ahora)**
- Guía por cámara en la calle abierta para cruzar avenidas: la demo de §13 es en interiores y patios (UDD), y Rovalia nunca indica cuándo cruzar.
- App nativa (iOS o Android).
- Cobertura de todo Santiago.
- Sensores, cámaras o medición en vivo de aglomeración.
- Reportes de la comunidad sobre el estado de las calles (pueden quedar como idea en el pitch).
- Integración real con SOSAFE: no hay acceso a su API, así que se simula.
- Verificación real de voluntarios (antecedentes, capacitación): en la hackathon se marca a mano.
- Avisos por SMS o WhatsApp: los contactos de confianza usan la misma app.

**Anti-objetivos (cosas que harían fracasar el proyecto aunque "funcione")**
- **Dar falsa confianza.** Que un tramo no tenga información **no significa que sea accesible**. La ruta debe decir "sin información" y nunca presentarlo como seguro.
- **Romper los términos de Google.** No se guardan datos de Google Places en la base; solo el `place_id` (ver §6).
- **Una demo bonita sin datos reales detrás.** Los datos pueden ser aproximados, pero deben venir de fuentes reales y decir cuál es cada una.
- **Enviar una alerta real a una central municipal.** Nunca, ni en pruebas ni en la demo. Todo lo de SOSAFE va rotulado como "simulado".
- **Exponer dónde está una persona vulnerable.** Su ubicación exacta solo la ven sus contactos de confianza y el voluntario que aceptó el pedido; los demás voluntarios ven una zona aproximada.
- **Mandar seguridad o Carabineros a una crisis sensorial por defecto.** Más ruido y más desconocidos pueden empeorarla. La central se avisa solo según la regla de escalamiento (§8.2).

## 5. Restricciones

- **Tiempo de hackathon:** se prioriza que la demo funcione de punta a punta sobre la completitud.
- **Stack decidido por el equipo:** **Cloudflare** para el front y **Supabase** para el back.
- **Área:** Providencia + Las Condes.
- **Google Maps Platform:** sus términos solo permiten guardar `place_id`; el resto se consulta en el momento.
- **Antigüedad de los datos:** el mapa de ruido del Gran Santiago (MMA) es de 2011.
- **Cobertura de OSM sin medir:** no sabemos cuántas veredas y cruces tienen etiquetas de accesibilidad en el área. Hay que medirlo al cargar.
- **SOSAFE sin acceso:** existe una API para desarrolladores ([sosafeapp.com/developers](https://www.sosafeapp.com/developers)), pero el equipo no tiene acceso. Se simula detrás de una pieza intercambiable.
- **Accesibilidad de la propia app:** la parte de la red la usan personas ciegas, así que tiene que funcionar entera con lector de pantalla (VoiceOver/TalkBack).

## 6. Enfoques considerados

| Enfoque | Qué es | A favor | En contra |
|---|---|---|---|
| A. Python en memoria (OSMnx + NetworkX) | Grafo en memoria, rutas con NetworkX | El más rápido de prototipar | No es una base de datos; hace falta un servidor Python aparte |
| B. Neo4j (AuraDB) | Base de grafos con Cypher | Muy visual; cómodo para un agente | Rutas con costos incómodas; un servicio más fuera del stack |
| **C. Supabase: Postgres + PostGIS + pgRouting** | Grafo en tablas; rutas con `pgr_dijkstra` | Encaja en el stack decidido; una sola base para todo; API lista | Montarlo es algo más lento |

**Elegido: C.** El equipo decidió Supabase para el back, y Supabase ofrece pgRouting (verificado en su documentación). Así el grafo de calles, el grafo de conocimiento y las rutas viven en una sola base. OSMnx (de A) se usa solo en el script de carga.

## 7. Diseño

### 7.1 Arquitectura

```
Fuentes                            Carga (Python, se corre una vez)       Supabase
─────────                          ───────────────────────────────        ─────────────────────────────
OpenStreetMap (OSMnx/Overpass) ─┐                                       ┌ calles: nodos y tramos (PostGIS)
Croma: Red Movilidad (paradas) ─┼──► etl/ normaliza y calcula ─────────►├ lugares, safepoints, paradas
Mapa de ruido MMA 2011 ─────────┤      los atributos por tramo          ├ relaciones (grafo de conocimiento)
Elevación (DEM) ────────────────┘                                       └ función ruta(origen, destino, perfil)
                                                                                     ▲
Cloudflare Pages (mapa MapLibre + OSM) ──► Cloudflare Worker ────────────────────────┘
                                                └──► Google Places (en el momento; se guarda solo place_id)
```

### 7.2 Fuentes de datos

| Fuente | Qué aporta | Cómo |
|---|---|---|
| **OpenStreetMap** | Red peatonal y etiquetas: `wheelchair`, `kerb`, `tactile_paving`, `highway=steps`, `incline`, `crossing`, `traffic_signals:sound`, `amenity=bench`, `amenity=toilets`, parques, bibliotecas | OSMnx, red `walk`, con las etiquetas extra pedidas explícitamente |
| **Croma: Red Movilidad** | Paradas de Metro, bus y tren de Santiago con `wheelchair_boarding` y líneas | `red_movilidad_stops_search` por radio sobre el área. Verificado: devuelve accesibilidad por parada |
| **Mapa de ruido MMA (2011)** | Nivel de ruido por calle | **[propuesta]** Si el formato no es utilizable (p. ej. solo PDF), se aproxima el ruido según el tipo de vía de OSM (`trunk`/`primary` = ruidoso, `residential`/`footway` = tranquilo) y la fuente se marca como "estimada" |
| **Elevación** | Pendiente de cada tramo | **[propuesta]** DEM público (SRTM o Copernicus 30 m) mediante `osmnx.elevation`; si no se alcanza, la etiqueta `incline` de OSM |
| **Google Places** | Atributos de accesibilidad de negocios (`accessibilityOptions`: entrada, baño, estacionamiento) | Desde el Worker, en el momento, para los lugares que se muestran; solo se guarda `place_id` |

**Aglomeración [propuesta]:** no hay datos en vivo. Se usa un puntaje estático por tramo según la densidad de comercio cercano (OSM `shop`/`amenity`), la cercanía a estaciones grandes y el tipo de vía. Se presenta como estimación.

### 7.3 Modelo de datos **[propuesta]**

```sql
-- Grafo de calles (pgRouting)
nodos(id bigint pk, geom geometry(Point,4326))
tramos(
  id bigint pk, source bigint, target bigint, geom geometry(LineString,4326),
  largo_m float,
  pendiente_pct float,        -- null = sin dato
  ruido float,                -- 0..1
  ruido_fuente text,          -- 'mma_2011' | 'estimado_tipo_via'
  aglomeracion float,         -- 0..1, estimado
  accesible_silla text,       -- 'si' | 'no' | 'desconocido'
  motivo_no_accesible text,   -- 'escalera' | 'sin_rebaje' | ...
  osm_id bigint
)

-- Grafo de conocimiento
lugares(id pk, tipo text, nombre text, geom geometry(Point,4326),
        es_safepoint bool, atributos jsonb, fuente text, google_place_id text)
        -- tipo: 'parada' | 'banca' | 'bano' | 'parque' | 'biblioteca' | 'templo' | ...
relaciones(origen_id, destino_id, tipo text, atributos jsonb)
        -- tipo: 'cerca_de' (lugar↔tramo/nodo), 'sirve_linea', 'es_safepoint_de', ...
```

### 7.4 Rutas por perfil **[propuesta]**

Una función SQL `ruta(origen geography, destino geography, perfil text)` busca el nodo más cercano a cada punto, ejecuta `pgr_dijkstra` con un costo por perfil y devuelve la geometría, el largo y una lista de "por qué" (tramos evitados, safepoints cercanos).

| Perfil | Costo del tramo |
|---|---|
| `silla` | `largo_m` si `accesible_silla='si'`; `largo_m × 3` si es `'desconocido'`; **excluido** si es `'no'` |
| `neuro` | `largo_m × (1 + 2·ruido + 2·aglomeracion)` |
| `mayor` | `largo_m × (1 + 0.1·max(pendiente_pct,0))`, con una penalización extra en tramos largos sin banca cerca |
| `normal` | `largo_m` (sirve de comparación en la demo) |

Los pesos son un punto de partida y se ajustan para que la demo se vea sensata.

### 7.5 Front (Cloudflare Pages) **[propuesta]**

- Mapa **MapLibre GL** con teselas OSM, sin el mapa de Google.
- Selector de perfil, origen y destino (precargados con el viaje de la demo).
- Ruta dibujada y comparada con la ruta `normal`; tarjeta con el "por qué".
- Safepoints, bancas y paradas accesibles como capas.
- **Vista para quien planifica:** tramos `accesible_silla='no'` o `'desconocido'` en rojo/gris, y los puntos donde la ruta accesible se desvía más de la normal.

### 7.6 Worker (Cloudflare)

- Guarda en secreto las claves de Google y de Supabase (service role, si hace falta).
- Endpoints: `/ruta` (llama a la RPC de Supabase) y `/lugar/:place_id` (consulta Google Places en el momento).
- **Extra si sobra tiempo [propuesta]:** un agente con Claude que responde preguntas en lenguaje natural ("¿dónde hay un lugar tranquilo cerca de Los Leones?") usando como herramientas consultas a Supabase.

### 7.7 Estructura del repo **[propuesta]**

```
etl/            script Python de carga (OSMnx, Croma, ruido, elevación → Supabase)
supabase/       migraciones SQL (tablas, índices, función ruta)
web/            front estático para Cloudflare Pages
worker/         Cloudflare Worker
docs/           diseño y planes
```

## 8. Red de ayuda

### 8.1 Qué hace

- **Pedido de ayuda puntual:** la persona elige el tipo ("cruzar la calle", "acompañarme un tramo") y se envía a voluntarios cercanos. El primero que acepta la recibe; los demás ven que ya fue tomado.
- **SOS de crisis:** un botón grande y siempre visible. Al apretarlo se avisa de inmediato a los contactos de confianza y a los voluntarios cercanos, y la app muestra la ruta al safepoint más cercano (usa la §7.4 con perfil `neuro`).
- **Preferencias de la persona,** configuradas de antemano y enviadas con cada aviso: por ejemplo "no me toquen", "hablen bajo", "necesito tiempo antes de responder", "soy ciego, ofrézcanme el brazo".

### 8.2 Regla de escalamiento (decidida por el equipo)

1. **Primero:** contactos de confianza + voluntarios registrados cercanos.
2. **A la central municipal (SOSAFE) solo si:**
   - la persona aprieta el botón aparte **"Necesito ayuda urgente / estoy en peligro"**, que escala de inmediato; o
   - **nadie acepta el aviso en 3 minutos** (en la demo, 30 s).
3. Las preferencias de la persona viajan con el aviso, también a la central.

### 8.3 SOSAFE simulado (decidido por el equipo: mock)

- El código habla con SOSAFE a través de **una sola pieza intercambiable** (`AvisoAutoridades`). Hoy la implementación es falsa; con acceso real se reemplaza solo esa pieza.
- La API falsa imita una API de alertas: recibe tipo, ubicación, mensaje y preferencias; devuelve un id; avanza por estados `recibida → en_atencion → cerrada`.
- Una pantalla **"Central municipal (simulada)"** muestra en vivo las alertas que llegan, en un mapa y en una lista, con el rótulo "SIMULACIÓN" siempre visible.
- Precedente para el pitch: Las Condes ya tiene con SOSAFE un botón "encerrona" conectado a su central 24/7, y Providencia un botón contra el acoso callejero conectado a su central de cámaras. Un botón de **crisis sensorial** sigue el mismo modelo.

### 8.4 Cómo se construye **[propuesta]**

- **App web instalable (PWA)** en el mismo proyecto de Cloudflare Pages, para que funcione en el celular sin app nativa.
- **Supabase Auth** para las cuentas (enlace por correo). Cada cuenta tiene un rol: `persona`, `voluntario` o ambos. `voluntario_verificado` se marca a mano en la hackathon.
- **Supabase Realtime** para que los avisos lleguen al instante a los teléfonos y a la pantalla de la central.
- **Cercanía:** voluntarios con la app abierta y ubicación compartida, a ≤ 500 m. Los voluntarios que no aceptaron ven la ubicación redondeada (~200 m); la exacta, solo quien aceptó y los contactos de confianza.
- **Escalamiento por tiempo:** un job en la base (`pg_cron`, cada 15 s en la demo) escala los SOS abiertos que superaron el tiempo límite.
- **Políticas de acceso (RLS):** cada persona ve solo sus pedidos; un voluntario ve los pedidos abiertos cercanos y los que aceptó; un contacto ve los de quien lo eligió.

### 8.5 Modelo de datos **[propuesta]**

```sql
perfiles(user_id uuid pk, nombre text, roles text[], voluntario_verificado bool, preferencias jsonb)
contactos_confianza(user_id uuid, contacto_id uuid, primary key(user_id, contacto_id))
ubicaciones_voluntarios(user_id uuid pk, geom geometry(Point,4326), actualizada_at timestamptz)
solicitudes(
  id bigserial pk, user_id uuid, tipo text,          -- 'cruce' | 'acompanamiento' | 'crisis'
  urgente bool default false,
  estado text,                                       -- 'abierta' | 'aceptada' | 'escalada' | 'cerrada'
  geom geometry(Point,4326), preferencias jsonb,
  aceptada_por uuid, creada_at timestamptz, escalada_at timestamptz
)
alertas_sosafe_mock(id bigserial pk, solicitud_id bigint, payload jsonb, estado text, creada_at timestamptz)
```

## 9. Riesgos y cómo se manejan

| Riesgo | Mitigación |
|---|---|
| OSM tiene pocas etiquetas de accesibilidad en el área | Medirlo al principio. Mostrar "desconocido" honestamente y convertirlo en argumento: la vista para quien planifica muestra justo ese vacío de información |
| El mapa de ruido 2011 no se puede usar | Ruido estimado por tipo de vía, marcado como estimado |
| La API de Croma no permite descargar todas las paradas del área de una vez | Recorrer el área con búsquedas por radio en grilla (hasta 5 km, 100 por página) |
| pgRouting lento sobre el área completa | Limitar la subconsulta de tramos a un recuadro alrededor de origen y destino |
| Una alerta de prueba llega a una central real | Imposible por diseño: no hay credenciales de SOSAFE y la única implementación de `AvisoAutoridades` es la simulada |
| Un desconocido con malas intenciones se registra como voluntario | En la hackathon solo voluntarios marcados a mano; en el pitch, verificación real como trabajo futuro |
| Se acaba el tiempo | Orden de prioridad: (1) carga OSM + ruta `silla`/`normal` y **guía por cámara con el notebook** (ambas son núcleo), (2) mapa web, (3) respaldo de la guía en el celular, (4) perfiles `neuro` y `mayor`, (5) vista para quien planifica, (6) Google Places, (7) agente |

## 10. Trabajo futuro (para el pitch)

- **Guía por cámara completa** (después de §13): estado del semáforo peatonal con un modelo entrenado con fotos de Santiago, y navegación con el grafo en la calle, partiendo de Soundscape (código abierto, MIT): `soundscape-community/soundscape` (iOS) y `soundscape-community/soundscape-web-client` (web, TypeScript). Ojo: ya existe una app chilena llamada "Lazarillo", así que no conviene usar ese nombre.
- Reportes de la comunidad (vereda rota, obra sin señalizar) que alimentan el grafo.
- Integración real con SOSAFE y un botón de "crisis sensorial" coordinado con las centrales de Las Condes y Providencia.
- Verificación y capacitación de voluntarios (cómo acompañar una crisis sensorial, cómo guiar a una persona ciega).
- Avisos a contactos por SMS o WhatsApp.
- Datos en vivo de aglomeración y ruido (sensores, afluencia del Metro).
- Más comunas.

## 11. Qué queda a criterio de quien construye

- Librerías concretas del front (framework o JS plano) y del Worker.
- El detalle de los pesos de costo, mientras la demo muestre diferencias claras entre perfiles.
- Cómo se divide el `etl/` en pasos.

## 12. Decisiones tomadas por Claude que el equipo debe revisar

1. La historia de la demo (Tobalaba → Hospital del Salvador, tres perfiles).
2. MapLibre + OSM en vez del mapa de Google en el front.
3. Que la navegación a pie la haga pgRouting y no la API de rutas de Google.
4. El ruido estimado por tipo de vía como respaldo del mapa 2011.
5. La aglomeración como puntaje estático estimado.
6. La elevación desde un DEM público para el perfil de adulto mayor.
7. El modelo de datos y las fórmulas de costo (§7.3 y §7.4).
8. El agente con Claude como extra, no como parte del núcleo.
9. La estructura de carpetas del repo.
10. La historia de demo de la red de ayuda (§3, segunda parte).
11. PWA, Supabase Auth y Realtime, `pg_cron` para el escalamiento (§8.4).
12. Radio de 500 m para voluntarios y ubicación redondeada a ~200 m para quienes no aceptaron (§8.4).
13. Que los contactos de confianza usen la misma app en vez de SMS o WhatsApp.
14. El modelo de datos de la red (§8.5).
15. La guía por cámara (§13): nombre, objetivos, umbrales de izquierda/centro/derecha y de cercanía, regla de cambio a respaldo, Cloudflare Tunnel.

## 13. Guía por cámara

### 13.1 Qué es

Una persona ciega o con baja visión lleva el celular al pecho, con la cámara mirando hacia adelante (vista en primera persona), y escucha por auriculares qué tiene delante y hacia dónde está lo que busca. **No necesita mapa:** funciona en lugares que nadie mapeó. La prueba es la **UDD** (campus en Las Condes), que no está mapeada en Google Maps.

Nombre: **"guía por cámara"**, no "lazarillo", porque ya existe una app chilena con ese nombre.

### 13.2 Qué hace (decidido por el equipo: sin entrenar, por falta de tiempo)

> **Actualizado 2026-12-06:** ya no se elige objetivo; la guía describe todo lo que reconoce y avisa solo de lo nuevo. Ver `2026-12-06-rovalia-guia-camara-describe-todo-design.md`.

- **Objetivo:** la persona elige a dónde ir con botones grandes que lee el lector de pantalla: *puerta, escalera, ascensor, banca, salida* **[propuesta: lista]**. Rovalia la orienta hacia el objetivo cuando aparece en cámara.
- **Obstáculos:** avisa de lo que está en su camino: personas, bicicletas, sillas, autos, basureros, postes. Desde 2026-12-05 también mesas, mostradores, maceteros y columnas (ver el spec de mejoras).
- **Solo describe, nunca ordena.** Dice "escalera adelante, cerca", nunca "baja" ni "cruza". Acompaña al bastón o al perro guía; no los reemplaza (anti-objetivo de falsa confianza, §4).
- **Si no ve nada claro**, lo dice ("no veo el ascensor") y ofrece pedir ayuda a un voluntario (§8).

### 13.3 Dónde corre el modelo (decidido por el equipo: híbrido)

> **Actualizado 2026-12-05:** la guía corre **solo en el celular**; el servidor del notebook queda como herramienta de desarrollo (`?servidor=`). Ver `2026-12-05-rovalia-guia-camara-mejoras-design.md`. Lo que sigue es el diseño original.

- **Principal: el notebook.** El celular envía imágenes a un servidor en un notebook que corre Ultralytics (Python), y recibe las detecciones.
- **Respaldo: el celular.** Si el notebook no responde, el modelo corre en el navegador del celular (ONNX con onnxruntime-web).
- La lógica de la guía (qué decir y de qué lado suena) corre **siempre en el celular**. Lo único intercambiable es quién detecta, y ambos devuelven las detecciones en el mismo formato.

**[propuesta] Detalles:**
- **Modelo:** YOLOE-26 (vocabulario abierto) con el vocabulario fijado de antemano por texto, sin entrenar: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole`. Tamaño `s` en el notebook y `n` exportado a ONNX en el celular. Si YOLOE no se deja exportar a ONNX, el respaldo usa YOLO26n con las clases COCO (sin puerta, escalera ni ascensor), y la app lo dice.
- **Conexión:** WebSocket seguro (`wss://`). La página se sirve por HTTPS (Cloudflare Pages) y el navegador no la deja conectarse a `ws://` en la red local, así que el notebook se expone con **Cloudflare Tunnel** (`cloudflared`).
- **Frecuencia:** el celular manda una imagen JPEG de 640 px de ancho cada ~250 ms, y solo una a la vez (no manda otra hasta recibir la respuesta).
- **Cambio a respaldo:** si no hay respuesta en 1,5 s, o se corta la conexión, pasa al modelo del celular y dice "modo sin conexión". Vuelve al notebook cuando este responde bien 3 veces seguidas.
- **Privacidad:** el notebook no guarda imágenes; procesa cada una en memoria y la descarta.

### 13.4 Cómo guía **[propuesta]**

> **Actualizado 2026-12-06:** ya no se elige objetivo; la guía describe todo lo que reconoce y avisa solo de lo nuevo. El tono ya no suena del lado del objetivo: es un pitido de proximidad para el obstáculo del camino, que se acelera al acercarse, y el obstáculo se dice una vez ("Silla en el camino."), sin repetir cada 3 s. Ver `2026-12-06-rovalia-guia-camara-describe-todo-design.md`.

- **Dirección:** el centro de la caja de la detección en el tercio izquierdo, central o derecho de la imagen da "a la izquierda", "al frente" o "a la derecha".
- **Cercanía:** según la altura de la caja respecto de la imagen: > 50 % "cerca", 20–50 % "a unos pasos", < 20 % "lejos".
- **Sonido:**
  - un tono suena del lado del objetivo (Web Audio, paneo estéreo) y se repite más rápido al acercarse;
  - la voz (síntesis del navegador, en español) dice frases cortas;
  - un obstáculo cercano y al frente tiene prioridad sobre el objetivo;
  - la misma frase no se repite antes de 3 s.
- **Pantalla:** usa el bloqueo de suspensión (Wake Lock) para que la pantalla no se apague, y un botón grande de pausa. Todo funciona con lector de pantalla.

### 13.5 Riesgos

| Riesgo | Mitigación |
|---|---|
| El modelo sin entrenar no reconoce bien el ascensor o la escalera de la UDD | Probarlo en el lugar al principio y ajustar las palabras del vocabulario; decir "no veo X" en vez de adivinar |
| El wifi de la UDD es lento o bloquea el túnel | Respaldo en el celular; probar el túnel en la red de la UDD antes de la demo |
| El celular es lento con el modelo | Imagen de 320 px en modo respaldo; WebGPU si el navegador lo tiene |
| Alguien confía en la guía para algo peligroso | Solo describe; el texto de inicio lo dice; no hay instrucciones de cruce |
| Licencia AGPL-3.0 de Ultralytics | Sin problema en la hackathon; si Rovalia sigue, publicar el código o pagar la licencia comercial |

