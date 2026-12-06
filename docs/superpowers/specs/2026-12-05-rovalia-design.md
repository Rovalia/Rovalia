# Rovalia: documento de diseño

**Fecha:** 2026-12-05
**Estado:** borrador para revisión del equipo. Revisado el 2026-12-05 en una sesión de preguntas (decisiones en §14).
**Track:** 01 · Sociedad, Ciudades y Territorio (CChC)

> Convención: lo que decidió el equipo va sin marca. Lo que propuso Claude y el equipo todavía no ha confirmado va marcado como **[propuesta]**.

---

## 1. Intención

La información con que se planifican las ciudades está dispersa y es ilegible (enunciado del track). En movilidad esto le pega más fuerte a quien menos margen tiene. Para una persona en silla de ruedas, una persona ciega, una persona neurodivergente o un adulto mayor, la "ruta más corta" de Google Maps puede pasar por una vereda sin rebaje, por un cruce sin semáforo sonoro, por una avenida ensordecedora o por una cuesta sin dónde sentarse.

**Rovalia es movilidad inteligente para personas con discapacidad, neurodivergentes y de tercera edad.** Junta en un solo grafo datos que hoy no se hablan entre sí (calles de OpenStreetMap, Metro, ruido, lugares) y calcula rutas según lo que necesita cada persona, a pie o combinando con Metro.

Esos mismos datos, vistos al revés, muestran **dónde falla la ciudad**. Eso es lo que le sirve a quien planifica, y es lo que conecta el proyecto con el track.

Para una persona ciega, Rovalia es además una **guía por cámara** (parte del núcleo, decidido por el equipo): con el celular al pecho y auriculares, le dice qué tiene delante y la orienta hacia una puerta, una escalera o un ascensor, incluso en lugares que ningún mapa tiene (§13).

Rovalia tiene una segunda parte: **una red de ayuda entre personas**. Quien lo necesita puede pedir ayuda puntual (por ejemplo, una persona ciega que no encuentra el ascensor o necesita cruzar una calle) o apretar un **SOS de crisis** (por ejemplo, una persona neurodivergente que se está desregulando). El aviso llega a sus contactos de confianza, a voluntarios registrados cercanos y, si hace falta, a la central de seguridad municipal vía SOSAFE (simulada en la hackathon). El mapa y la red se conectan: el SOS guía a la persona al safepoint más cercano.

## 2. Para quién

| Perfil | Qué necesita |
|---|---|
| Persona en silla de ruedas / movilidad reducida | Tramos transitables: rebajes en los cruces, sin escaleras, y estaciones de Metro con acceso y andén accesibles |
| Persona ciega o con baja visión (rutas) | Cruces con semáforo sonoro, pocas calles sin semáforo, escaleras con pasamanos |
| Persona ciega o con baja visión (guía por cámara) | Saber qué tiene delante y llegar a una puerta, escalera o ascensor en un lugar que ningún mapa tiene (§13) |
| Persona ciega o con baja visión (red de ayuda) | Pedir a alguien cercano que la oriente, la acompañe a cruzar o en un tramo difícil |
| Persona neurodivergente | Poco ruido y poca gente; *safepoints* (lugares tranquilos donde parar) cerca del camino |
| Adulto mayor | Pocas pendientes, trayectos cortos entre lugares de descanso (bancas, plazas) |
| Quien planifica (municipio, CChC) | Ver dónde la ciudad obliga a desviarse, dónde no hay ruta accesible y dónde no hay información |
| Voluntario registrado (puede ser un adulto mayor) | Recibir pedidos cercanos, aceptarlos y saber cómo ayudar a esa persona |
| Contacto de confianza | Enterarse de inmediato si la persona que lo eligió está en crisis, y dónde está |

## 3. Historia de la demo

**Un solo hilo: una persona, un viaje** (decidido en la revisión, §14). Unos 4 minutos.

> Valentina es ciega y tiene control en el **Hospital del Salvador** (Providencia). Sale de **Metro Tobalaba**.

1. **Mapa (~45 s).** Su ruta con perfil `ciego`, combinando con Metro (a pie → Línea 1 de Tobalaba a Salvador → a pie), frente a la ruta `normal`. La tarjeta dice por qué: "3 cruces con semáforo sonoro, 1 sin información". Cambiar el perfil a `silla` muestra en 5 s otra ruta, que entra y sale por los accesos con ascensor (Tobalaba B, Salvador C).
2. **Llegada (~60 s, en vivo).** La guía por cámara la lleva del acceso al ascensor. A mitad de camino se apaga el notebook: la guía sigue en "modo sin conexión". **La demo se hace en la UDD**, no en el hospital, y se dice así: "lo probamos aquí, en la UDD, que no está en ningún mapa". Respaldo: un video grabado de la llegada.
3. **Si algo falla (~30 s).** "No veo el ascensor" → "Pedir ayuda" abre un pedido de tipo `orientacion` ya armado → un voluntario lo acepta en el segundo celular.
4. **Cierre (~45 s).** La **vista para quien planifica**: "esto vivió Valentina; esto es lo que la ciudad no sabe". El andén de Salvador hacia Los Domínicos sin acceso accesible, y Providencia frente a Las Condes: dos comunas vecinas, una mapeada y la otra casi sin datos.

El SOS de crisis y los perfiles `neuro` y `mayor` se nombran o se muestran en una diapositiva; no van en vivo salvo que sobre tiempo.

## 4. Objetivos, no-objetivos y anti-objetivos

**Objetivos**
- Rutas por perfil (`silla`, `ciego`, `neuro`, `mayor`, `normal`), en **Providencia y Las Condes**, calculadas sobre un grafo propio.
- Rutas que combinan caminata y **Metro** (a pie → Metro → a pie), respetando el acceso y el andén accesibles (§7.4.2).
- Un grafo de conocimiento que una calles, estaciones y accesos de Metro, lugares y safepoints.
- Un mapa web donde se elige el perfil, el origen y el destino, y se ve la ruta con su explicación ("evita 2 tramos sin rebaje", "4 tramos sin información").
- Una vista para quien planifica con los puntos de falla y un **índice de desvío** por zona (§7.5).
- Una guía por cámara para personas ciegas que funciona sin mapa (§13).
- Una red de ayuda: pedido de ayuda puntual y SOS de crisis, con aviso escalonado a contactos de confianza, voluntarios cercanos y la central municipal (SOSAFE simulado).

**No-objetivos (por ahora)**
- Guía por cámara en la calle abierta para cruzar avenidas: la demo de §13 es en interiores y patios (UDD), y Rovalia nunca indica cuándo cruzar.
- Buses en las rutas combinadas: su accesibilidad depende del vehículo y del conductor, no de la parada. Solo Metro.
- App nativa (iOS o Android).
- Cobertura de todo Santiago.
- Sensores, cámaras o medición en vivo de aglomeración.
- Reportes de la comunidad sobre el estado de las calles (pueden quedar como idea en el pitch).
- Integración real con SOSAFE: no hay acceso a su API, así que se simula.
- Verificación real de voluntarios (antecedentes, capacitación): en la hackathon se marca a mano.
- Avisos por SMS, WhatsApp o push: los contactos de confianza usan la misma app y **reciben avisos solo con la app abierta** (§8.4).

**Anti-objetivos (cosas que harían fracasar el proyecto aunque "funcione")**
- **Dar falsa confianza.** Que un tramo no tenga información **no significa que sea accesible**. La ruta debe decir "sin información" y nunca presentarlo como seguro. Esto vale también para el mapa de quien planifica: una zona sin datos no puede verse como una zona sin problemas (§7.5).
- **Romper los términos de Google.** No se guardan datos de Google Places en la base, solo el `place_id`. Y el contenido de Google **no se dibuja sobre el mapa MapLibre**: se muestra solo en una tarjeta de texto fuera del mapa, con la atribución de Google (§7.5).
- **Una demo bonita sin datos reales detrás.** Los datos pueden ser aproximados, pero deben venir de fuentes reales y decir cuál es cada una.
- **Enviar una alerta real a una central municipal.** Nunca, ni en pruebas ni en la demo. Todo lo de SOSAFE va rotulado como "simulado".
- **Exponer dónde está una persona vulnerable.** Su ubicación exacta solo la ven sus contactos de confianza y el voluntario que aceptó el pedido; los demás voluntarios ven una zona aproximada.
- **Mandar seguridad o Carabineros a una crisis sensorial por defecto.** Más ruido y más desconocidos pueden empeorarla. La central se avisa solo según la regla de escalamiento (§8.2).
- **Dar órdenes de movimiento a una persona ciega.** Ni la guía por cámara ni las rutas dicen "cruza" o "baja"; solo describen (§13.2).

## 5. Restricciones

- **Tiempo de hackathon:** se prioriza que la demo funcione de punta a punta sobre la completitud.
- **Stack decidido por el equipo:** **Cloudflare** para el front y **Supabase** para el back.
- **Área:** Providencia + Las Condes.
- **Google Maps Platform:** sus términos solo permiten guardar `place_id`, y prohíben mostrar su contenido sobre un mapa que no sea de Google.
- **Ruido:** el mapa de ruido del Gran Santiago (MMA, 2011) solo está publicado como PDF y visor web, sin capa GIS descargable. El ruido se estima por tipo de vía (§7.2).
- **Cobertura de OSM (medida el 2026-12-05 con Overpass):**

  | | Providencia | Las Condes |
  |---|---|---|
  | Cruces (`highway=crossing`) | 2.042 | 2.219 |
  | Nodos de rebaje (`kerb` / `barrier=kerb`) | 1.795 (1.263 rebajados, 321 sin rebaje) | 44 |
  | Veredas dibujadas aparte (`footway=sidewalk`) | 1.673 tramos / 171 km | 1.042 / 214 km |
  | Ejes con `sidewalk=separate` | 639 | 1.076 |
  | Cruces con `traffic_signals:sound` | 303 | 162 |
  | `tactile_paving` | 471 nodos | 292 nodos |
  | Escaleras | 178 | 105 |
  | Bancas | 500 | 172 |
  | Paradas de bus con `wheelchair` | 2 de ~240 | 1 de ~450 |

  En el corredor Tobalaba–Salvador, el 76% de los cruces dibujados como tramo propio tienen dato de rebaje, pero la mayoría de los cruces son un punto sobre el eje de la calle, sin dato. Las Condes está casi sin datos de rebaje: se presenta como hallazgo, no como falla (§7.5).
- **SOSAFE sin acceso:** existe una API para desarrolladores ([sosafeapp.com/developers](https://www.sosafeapp.com/developers)), pero el equipo no tiene acceso. Se simula detrás de una pieza intercambiable.
- **Accesibilidad de la propia app:** la red y la guía las usan personas ciegas, así que tienen que funcionar enteras con lector de pantalla (VoiceOver/TalkBack).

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
Croma: Red Movilidad (Metro) ───┼──► etl/ normaliza y calcula ─────────►├ lugares, safepoints, accesos de Metro
Elevación (DEM) ────────────────┘      los atributos por tramo          ├ metro_andenes (orden, tiempos, accesible)
                                       y el índice de desvío            ├ relaciones (grafo de conocimiento)
                                                                        ├ desvio_celdas (vista para quien planifica)
                                                                        └ funciones ruta(), ruta_metro(), capas(), puntos_falla(), desvio()
                                                                                     ▲
Cloudflare Pages (mapa MapLibre + OSM) ──► Cloudflare Worker ────────────────────────┘
                                                └──► Google Places (en el momento; se guarda solo place_id)
```

### 7.2 Fuentes de datos

| Fuente | Qué aporta | Cómo |
|---|---|---|
| **OpenStreetMap** | Red peatonal y etiquetas de tramo (`wheelchair`, `highway=steps`, `incline`, `footway`, `sidewalk`, `handrail`) y de nodo (`kerb`, `barrier=kerb`, `crossing`, `traffic_signals:sound`, `traffic_signals:vibration`, `tactile_paving`, `button_operated`); `amenity=bench`, `amenity=toilets`, parques, bibliotecas; **accesos de Metro** (`railway=subway_entrance` con `wheelchair` y `elevator`) | OSMnx, red `walk`, con las etiquetas extra pedidas explícitamente (`useful_tags_node`/`useful_tags_way`). La simplificación conserva los nodos con esas etiquetas |
| **Croma: Red Movilidad** | Estaciones y **andenes** de Metro con `wheelchair_boarding` por andén (o sea, por sentido de viaje), líneas, y el orden de las estaciones con `offset_seconds` (tiempo de viaje entre estaciones) | `red_movilidad_stops_search`, `red_movilidad_stop` y `red_movilidad_route`. Verificado: Tobalaba → Salvador = 340 s; en Salvador, el andén hacia Los Domínicos (`SA_L1_V1`) es `not_accessible` aunque la estación sea accesible. Solo se cargan las estaciones de Metro; las paradas de bus vienen de OSM |
| **Ruido** | Nivel de ruido por calle | Estimado por tipo de vía de OSM (`trunk`/`primary` = ruidoso, `residential`/`footway` = tranquilo); las veredas toman el de la vía vehicular más cercana. `ruido_fuente = 'estimado_tipo_via'`. El mapa MMA 2011 queda fuera de la hackathon: solo existe en PDF. En el pitch: "con el mapa oficial del MMA, esto mejora" |
| **Elevación** | Pendiente de cada tramo | **[propuesta]** DEM público (Copernicus 30 m) mediante `osmnx.elevation`; si no se alcanza, la etiqueta `incline` de OSM |
| **Google Places** | Atributos de accesibilidad de negocios (`accessibilityOptions`: entrada, baño, estacionamiento) | Desde el Worker, en el momento, para el lugar que se consulta; solo se guarda `place_id`. Se muestra solo en una tarjeta de texto fuera del mapa, con atribución |

**Aglomeración [propuesta]:** no hay datos en vivo. Se usa un puntaje estático por tramo según la densidad de comercio cercano (OSM `shop`/`amenity`), la cercanía a estaciones grandes y el tipo de vía. Se presenta como estimación.

### 7.3 Modelo de datos

```sql
-- Grafo de calles (pgRouting)
nodos(id bigint pk, geom geometry(Point,4326),
      kerb text, semaforo_sonoro bool, tactil bool)
tramos(
  id bigint pk, source bigint, target bigint, geom geometry(LineString,4326),
  largo_m float,
  pendiente_pct float,        -- null = sin dato
  ruido float,                -- 0..1
  ruido_fuente text,          -- 'estimado_tipo_via'
  aglomeracion float,         -- 0..1, estimado
  accesible_silla text,       -- 'si' | 'probable' | 'no' | 'desconocido'  (regla en §7.4.1)
  motivo_no_accesible text,   -- 'escalera' | 'sin_rebaje' | 'wheelchair_no' | ...
  cruce_ciego text,           -- 'sonoro' | 'semaforo_sin_sonido' | 'sin_semaforo' | 'desconocido' | null (no es cruce)
  escalera_sin_pasamanos bool,
  eje_con_vereda_aparte bool, -- eje de calle con sidewalk=separate (la vereda ya está dibujada)
  osm_id bigint
)

-- Grafo de conocimiento
lugares(id pk, tipo text, nombre text, geom geometry(Point,4326),
        es_safepoint bool, atributos jsonb, fuente text, google_place_id text)
        -- tipo: 'estacion_metro' | 'acceso_metro' | 'parada' | 'banca' | 'bano' | 'parque' | 'biblioteca' | 'templo' | ...
        -- acceso_metro.atributos: {estacion, ref, wheelchair, elevator}
relaciones(origen_id, destino_id, tipo text, atributos jsonb)
        -- tipo: 'cerca_de' (lugar↔tramo/nodo), 'sirve_linea', 'es_safepoint_de', 'acceso_de', ...

-- Metro (desde Croma)
metro_andenes(estacion text, linea text, sentido text, orden int, offset_s int, accesible bool, stop_id text)

-- Vista para quien planifica (precalculada, §7.5)
desvio_celdas(id pk, geom geometry(Polygon,4326), comuna text,
              razon_mediana float, pct_sin_ruta float, pct_desconocido float, n_pares int)
```

### 7.4 Rutas

#### 7.4.1 A pie, por perfil

Una función SQL `ruta(o_lat, o_lon, d_lat, d_lon, perfil)` busca el nodo más cercano a cada punto, ejecuta `pgr_dijkstra` con un costo por perfil y devuelve la geometría, el largo, el costo y una lista de "por qué" (tramos evitados, tramos `probable` y `desconocido` por separado, cruces por tipo, safepoints cercanos).

**Regla de `accesible_silla` (decidida en la revisión).** El rebaje está en un nodo y solo afecta a los tramos que **cruzan**, no a la vereda que pasa por esa esquina:

| Tramo | Valor |
|---|---|
| `highway=steps` | `'no'` (`escalera`) |
| `wheelchair=no` | `'no'` |
| Cruce (`footway=crossing`, o eje con nodo `highway=crossing`) con algún rebaje `raised` | `'no'` (`sin_rebaje`) |
| `wheelchair=yes/limited` | `'si'` |
| Cruce con rebaje `lowered`/`flush` en ambos extremos | `'si'` |
| Vereda (`footway=sidewalk`) que no cae en ninguna fila anterior | `'probable'` |
| Todo lo demás | `'desconocido'` |

Sin esta regla, una vereda entre dos esquinas sin rebaje en ambos extremos quedaba `'desconocido'` (igual que el eje de la calle) y la ruta `silla` prefería el eje. Un rebaje `raised` en la unión de la vereda con el cruce bloqueaba además seguir por la vereda.

| Perfil | Costo del tramo |
|---|---|
| `silla` | `'si'`: `largo_m`; `'probable'`: `largo_m × 1,2`; `'desconocido'`: `largo_m × 3`; `'no'`: **excluido**. Los ejes con `eje_con_vereda_aparte` se penalizan fuerte (punto de partida: ×5) para que la ruta use la capa de veredas y cruces, que es la que tiene datos |
| `ciego` | Cruces: `'sonoro'` ×1, `'semaforo_sin_sonido'` ×2, `'desconocido'` ×2,5, `'sin_semaforo'` ×4. Escaleras sin pasamanos ×3. Veredas `'probable'` ×1. Mismo castigo a `eje_con_vereda_aparte` que en `silla` |
| `neuro` | `largo_m × (1 + 2·ruido + 2·aglomeracion)` |
| `mayor` | `largo_m × (1 + 0.1·max(pendiente_pct,0))`, con una penalización extra en tramos largos sin banca cerca |
| `normal` | `largo_m` (sirve de comparación en la demo) |

Los pesos son un punto de partida y se ajustan para que la demo se vea sensata. La tarjeta de la ruta siempre dice cuántos tramos `probable` y `desconocido` tiene, y cuántos cruces de cada tipo; nunca los presenta como accesibles.

#### 7.4.2 Combinando con Metro (decidido en la revisión)

Una RPC aparte, `ruta_metro(o_lat, o_lon, d_lat, d_lon, perfil)`, que usa `ruta()` y no toca `tramos` ni `costo_tramo`:

1. Toma las 3 estaciones más cercanas al origen y las 3 más cercanas al destino que sirven para el viaje.
2. Para `silla`, una estación sirve solo si el **andén en el sentido del viaje** es accesible según Croma (`metro_andenes.accesible`). Para los demás perfiles sirve cualquier andén.
3. La caminata termina en el **acceso** de la estación: para `silla`, el acceso con `wheelchair=yes` de OSM (el que tiene `elevator=yes` si hay más de uno); para los demás, el más cercano. Si la estación no tiene accesos etiquetados, se usa el centro de la estación y la tarjeta lo dice.
4. Evalúa los 9 pares: `ruta(origen → acceso A)` + tramo en Metro + `ruta(acceso B → destino)`. El tramo en Metro cuesta la diferencia de `offset_s` entre las estaciones, más 5 min por combinación.
5. Devuelve la mejor combinación, en tres segmentos (el del Metro se dibuja punteado), y la compara con la ruta solo a pie.

Para comparar costos a pie y en Metro, el tiempo del Metro se convierte a metros equivalentes con una velocidad de caminata por perfil **[propuesta: `silla` 0,8 m/s, `mayor` 0,9 m/s, resto 1,2 m/s]**. Si no alcanza el tiempo, la demo cae a un viaje solo a pie más corto sin romper nada.

### 7.5 Front (Cloudflare Pages)

- Mapa **MapLibre GL** con teselas OSM, sin el mapa de Google.
- Selector de perfil, origen y destino (precargados con el viaje de la demo).
- Ruta dibujada y comparada con la ruta `normal`; tarjeta con el "por qué" (tramos `probable`/`desconocido`, cruces por tipo, acceso de Metro usado).
- Safepoints, bancas, estaciones y accesos de Metro como capas.
- **Google Places:** solo en una tarjeta de texto fuera del mapa, con la atribución de Google. Nunca como capa o marcador sobre MapLibre.
- **Vista para quien planifica:**
  - tramos `accesible_silla='no'` o `'desconocido'` en rojo/gris (`puntos_falla`);
  - **andenes no accesibles por sentido** como capa de `puntos_falla` (por ejemplo, Salvador hacia Los Domínicos);
  - **índice de desvío** por celda (`desvio(bbox)` sobre `desvio_celdas`), con tres medidas: razón mediana entre el largo `silla` y el `normal`, % de pares sin ruta `silla`, y % de tramos `desconocido` recorridos. **La capa por defecto es el % desconocido**: si se mostrara solo la razón de largos, Las Condes (casi sin datos) se vería accesible, que es justo el anti-objetivo de falsa confianza;
  - Providencia y Las Condes lado a lado: "dos comunas vecinas, una mapeada y la otra no".

**Cálculo del índice de desvío (decidido en la revisión).** Un script del ETL, `etl/rovalia_etl/desvio.py`, que corre después de la carga y una sola vez:
1. una grilla de celdas de ~300 m sobre Providencia y Las Condes;
2. por celda, 10 pares al azar con origen en la celda y destino a 300–1.500 m;
3. para cada par, `ruta(silla)` y `ruta(normal)`;
4. guarda por celda la mediana de la razón de largos, el % de pares sin ruta `silla` y el % de tramos `desconocido`.

Son ~30.000 rutas: unos minutos corriendo localmente contra Supabase.

### 7.6 Worker (Cloudflare)

- Guarda en secreto las claves de Google y de Supabase (service role, si hace falta).
- Endpoints: `/ruta` (llama a las RPC de Supabase) y `/lugar/:place_id` (consulta Google Places en el momento).
- **Extra si sobra tiempo [propuesta]:** un agente con Claude que responde preguntas en lenguaje natural ("¿dónde hay un lugar tranquilo cerca de Los Leones?") usando como herramientas consultas a Supabase.

### 7.7 Estructura del repo

```
etl/            script Python de carga (OSMnx, Croma, elevación → Supabase) e índice de desvío
supabase/       migraciones SQL (tablas, índices, funciones ruta, ruta_metro, capas, puntos_falla, desvio)
vision/         servidor de detección de la guía por cámara (notebook)
web/            front estático para Cloudflare Pages (mapa, guía, red, central)
docs/           diseño y planes
```

## 8. Red de ayuda

### 8.1 Qué hace

- **Pedido de ayuda puntual:** la persona elige el tipo y se envía a voluntarios cercanos. El primero que acepta la recibe; los demás ven que ya fue tomado. Tipos:
  - `'orientacion'`: "ayúdame a encontrar…" (por ejemplo, el ascensor). Es el que abre la guía por cámara cuando no ve el objetivo, con el pedido ya armado (§13.2);
  - `'cruce'`: "ayúdame a cruzar la calle";
  - `'acompanamiento'`: "acompáñame un tramo".

  Ninguno de estos tres escala nunca a la central.
- **SOS de crisis:** un botón grande y siempre visible. Al apretarlo se avisa de inmediato a los contactos de confianza y a los voluntarios cercanos, y la app muestra la ruta al safepoint más cercano (usa la §7.4.1 con perfil `neuro`).
- **Preferencias de la persona,** configuradas de antemano y enviadas con cada aviso: por ejemplo "no me toquen", "hablen bajo", "necesito tiempo antes de responder", "soy ciega, ofrézcanme el brazo".

### 8.2 Regla de escalamiento (decidida por el equipo)

1. **Primero:** contactos de confianza + voluntarios registrados cercanos.
2. **A la central municipal (SOSAFE) solo si es un SOS de crisis y:**
   - la persona aprieta el botón aparte **"Necesito ayuda urgente / estoy en peligro"**, que escala de inmediato; o
   - **nadie acepta el aviso en 3 minutos** (en la demo, 30 s).
3. **Aceptar** lo puede hacer un voluntario o un **contacto de confianza** ("voy en camino"); cualquiera de los dos detiene el escalamiento. La persona puede cerrar su SOS en cualquier momento ("estoy bien").
4. Las preferencias de la persona viajan con el aviso, también a la central.

### 8.3 SOSAFE simulado (decidido por el equipo: mock)

- El código habla con SOSAFE a través de **una sola pieza intercambiable** (`aviso_autoridades`). Hoy la implementación es falsa; con acceso real se reemplaza solo esa pieza.
- La API falsa imita una API de alertas: recibe tipo, ubicación, mensaje y preferencias; devuelve un id; avanza por estados `recibida → en_atencion → cerrada`.
- Una pantalla **"Central municipal (simulada)"** muestra en vivo las alertas que llegan, en un mapa y en una lista, con el rótulo "SIMULACIÓN" siempre visible.
- Precedente para el pitch: Las Condes ya tiene con SOSAFE un botón "encerrona" conectado a su central 24/7, y Providencia un botón contra el acoso callejero conectado a su central de cámaras. Un botón de **crisis sensorial** sigue el mismo modelo.

### 8.4 Cómo se construye **[propuesta]**

- **App web instalable (PWA)** en el mismo proyecto de Cloudflare Pages, para que funcione en el celular sin app nativa.
- **Supabase Auth** para las cuentas (enlace por correo). Cada cuenta tiene un rol: `persona`, `voluntario` o ambos. `voluntario_verificado` se marca a mano en la hackathon.
- **Supabase Realtime** para que los avisos lleguen al instante a los teléfonos y a la pantalla de la central.
  - **Límite conocido (decidido en la revisión: se acepta y se dice):** Realtime solo entrega avisos mientras la app está abierta. En la demo funciona porque los dispositivos están con la app abierta; en la vida real, un contacto con el teléfono en el bolsillo no se entera. En producción hacen falta push (Web Push en la PWA, o app nativa) o SMS/WhatsApp. Si sobra tiempo, Web Push en Android es barato.
- **Cercanía:** voluntarios con la app abierta y ubicación compartida, a ≤ 500 m. Los voluntarios que no aceptaron ven la ubicación redondeada (~200 m); la exacta, solo quien aceptó y los contactos de confianza.
- **Escalamiento por tiempo:** un job en la base (`pg_cron`, cada 15 s en la demo) escala los SOS abiertos que superaron el tiempo límite.
- **Políticas de acceso (RLS):** cada persona ve solo sus pedidos; un voluntario ve los pedidos abiertos cercanos y los que aceptó; un contacto ve los de quien lo eligió.

### 8.5 Modelo de datos **[propuesta]**

```sql
perfiles(user_id uuid pk, nombre text, roles text[], voluntario_verificado bool, preferencias jsonb)
contactos_confianza(user_id uuid, contacto_id uuid, primary key(user_id, contacto_id))
ubicaciones_voluntarios(user_id uuid pk, geom geometry(Point,4326), actualizada_at timestamptz)
solicitudes(
  id bigserial pk, user_id uuid, tipo text,          -- 'orientacion' | 'cruce' | 'acompanamiento' | 'crisis'
  urgente bool default false,
  estado text,                                       -- 'abierta' | 'aceptada' | 'escalada' | 'cerrada'
  geom geometry(Point,4326), preferencias jsonb,
  aceptada_por uuid,                                 -- voluntario o contacto de confianza
  creada_at timestamptz, escalada_at timestamptz
)
alertas_sosafe_mock(id bigserial pk, solicitud_id bigint, payload jsonb, estado text, creada_at timestamptz)
```

## 9. Riesgos y cómo se manejan

| Riesgo | Mitigación |
|---|---|
| OSM tiene pocas etiquetas de accesibilidad en el área | Medido (§5): Providencia tiene buena cobertura en la capa de veredas y cruces; Las Condes casi nada. Mostrar "desconocido" honestamente y convertirlo en argumento: la vista para quien planifica muestra justo ese vacío |
| La ruta `silla` sale igual a la `normal` porque recorre los ejes de calle | Regla de §7.4.1: vereda `probable`, rebaje solo en cruces, castigo a ejes con `sidewalk=separate` |
| El ruido oficial no se puede usar | Ruido estimado por tipo de vía, marcado como estimado |
| La API de Croma no permite descargar todo de una vez | Solo se cargan las estaciones de Metro (33 en el área) y sus líneas: pocas llamadas |
| Croma y OSM no coinciden en la accesibilidad de una estación | Croma decide el andén (por sentido); OSM decide el acceso (§7.4.2) |
| pgRouting lento sobre el área completa | Limitar la subconsulta de tramos a un recuadro alrededor de origen y destino; el índice de desvío se precalcula |
| Una alerta de prueba llega a una central real | Imposible por diseño: no hay credenciales de SOSAFE y la única implementación de `aviso_autoridades` es la simulada |
| Un desconocido con malas intenciones se registra como voluntario | En la hackathon solo voluntarios marcados a mano; en el pitch, verificación real como trabajo futuro |
| La demo tiene demasiadas historias | Un solo hilo (§3); el resto en diapositiva |
| Se acaba el tiempo | Orden de prioridad (decidido en la revisión): (1) carga OSM con la regla de §7.4.1 + rutas `silla`, `ciego` y `normal`, y **guía por cámara con el notebook** (ambas son núcleo); (2) mapa web; (3) `ruta_metro`; (4) red mínima: pedido de ayuda → aviso a un voluntario → aceptar (sin escalamiento), con el enlace desde la guía; (5) índice de desvío y vista para quien planifica; (6) respaldo de la guía en el celular (ONNX); (7) perfiles `neuro` y `mayor`; (8) SOS de crisis, escalamiento y central simulada; (9) tarjeta de Google Places; (10) agente |

El SOS de crisis baja al 8º lugar solo en prioridad; su diseño (§8.2) no cambia, incluida la regla de no mandar seguridad a una crisis sensorial por defecto.

## 10. Trabajo futuro (para el pitch)

- **Guía por cámara completa** (después de §13): estado del semáforo peatonal con un modelo entrenado con fotos de Santiago, y navegación con el grafo en la calle, partiendo de Soundscape (código abierto, MIT): `soundscape-community/soundscape` (iOS) y `soundscape-community/soundscape-web-client` (web, TypeScript). Ojo: ya existe una app chilena llamada "Lazarillo", así que no conviene usar ese nombre.
- App nativa, para guía con la pantalla apagada y avisos push.
- Buses en las rutas combinadas, y estado en vivo de los ascensores del Metro.
- El mapa oficial de ruido del MMA como capa GIS.
- Reportes de la comunidad (vereda rota, obra sin señalizar) que alimentan el grafo.
- Integración real con SOSAFE y un botón de "crisis sensorial" coordinado con las centrales de Las Condes y Providencia.
- Verificación y capacitación de voluntarios (cómo acompañar una crisis sensorial, cómo guiar a una persona ciega).
- Avisos a contactos por push, SMS o WhatsApp.
- Datos en vivo de aglomeración y ruido (sensores, afluencia del Metro).
- Más comunas.

## 11. Qué queda a criterio de quien construye

- Librerías concretas del front (framework o JS plano) y del Worker.
- El detalle de los pesos de costo, mientras la demo muestre diferencias claras entre perfiles.
- Cómo se divide el `etl/` en pasos.

## 12. Decisiones tomadas por Claude que el equipo debe revisar

Las marcadas con ✔ se revisaron el 2026-12-05 (§14).

1. ✔ La historia de la demo: reemplazada por el hilo de Valentina (§3).
2. MapLibre + OSM en vez del mapa de Google en el front.
3. Que la navegación a pie la haga pgRouting y no la API de rutas de Google.
4. ✔ El ruido estimado por tipo de vía: pasa a ser la fuente principal.
5. La aglomeración como puntaje estático estimado.
6. La elevación desde un DEM público para el perfil de adulto mayor.
7. ✔ El modelo de datos y las fórmulas de costo (§7.3 y §7.4): regla de `accesible_silla`, perfil `ciego`, `ruta_metro`.
8. El agente con Claude como extra, no como parte del núcleo.
9. La estructura de carpetas del repo.
10. ✔ La historia de demo de la red de ayuda: el SOS sale del guion en vivo; entra el pedido de `orientacion`.
11. ✔ PWA, Supabase Auth y Realtime, `pg_cron` para el escalamiento (§8.4), con el límite de Realtime dicho explícitamente.
12. Radio de 500 m para voluntarios y ubicación redondeada a ~200 m para quienes no aceptaron (§8.4).
13. ✔ Que los contactos de confianza usen la misma app en vez de SMS o WhatsApp (con el límite de §8.4).
14. El modelo de datos de la red (§8.5).
15. ✔ La guía por cámara (§13): cercanía por el borde inferior de la caja y un solo canal de voz. Siguen sin revisar: nombre, lista de objetivos, umbrales de dirección, regla de cambio a respaldo, Cloudflare Tunnel.

## 13. Guía por cámara

### 13.1 Qué es

Una persona ciega o con baja visión lleva el celular al pecho, con la cámara mirando hacia adelante (vista en primera persona), y escucha por auriculares qué tiene delante y hacia dónde está lo que busca. **No necesita mapa:** funciona en lugares que nadie mapeó. La prueba es la **UDD** (campus en Las Condes), que no está mapeada en Google Maps.

Nombre: **"guía por cámara"**, no "lazarillo", porque ya existe una app chilena con ese nombre.

### 13.2 Qué hace (decidido por el equipo: sin entrenar, por falta de tiempo)

- **Objetivo:** la persona elige a dónde ir con botones grandes que lee el lector de pantalla: *puerta, escalera, ascensor, banca, salida* **[propuesta: lista]**. Rovalia la orienta hacia el objetivo cuando aparece en cámara.
- **Obstáculos:** avisa de lo que está en su camino: personas, bicicletas, sillas, autos, basureros, postes.
- **Solo describe, nunca ordena.** Dice "escalera adelante, cerca", nunca "baja" ni "cruza". Acompaña al bastón o al perro guía; no los reemplaza (anti-objetivo de falsa confianza, §4).
- **Si no ve nada claro**, lo dice ("no veo el ascensor") y ofrece pedir ayuda a un voluntario: abre un pedido de tipo `'orientacion'` ya armado con el objetivo ("busco el ascensor") y la ubicación (§8.1), no solo la página de la red.

### 13.3 Dónde corre el modelo (decidido por el equipo: híbrido)

- **Principal: el notebook.** El celular envía imágenes a un servidor en un notebook que corre Ultralytics (Python), y recibe las detecciones.
- **Respaldo: el celular.** Si el notebook no responde, el modelo corre en el navegador del celular (ONNX con onnxruntime-web).
- La lógica de la guía (qué decir y de qué lado suena) corre **siempre en el celular**. Lo único intercambiable es quién detecta, y ambos devuelven las detecciones en el mismo formato.

**[propuesta] Detalles:**
- **Modelo:** YOLOE-26 (vocabulario abierto) con el vocabulario fijado de antemano por texto, sin entrenar: `door, stairs, elevator door, bench, exit sign, person, bicycle, chair, car, trash can, pole`. Tamaño `s` en el notebook y `n` exportado a ONNX en el celular. Si YOLOE no se deja exportar a ONNX, el respaldo usa YOLO26n con las clases COCO (sin puerta, escalera ni ascensor), y la app lo dice.
- **Conexión:** WebSocket seguro (`wss://`). La página se sirve por HTTPS (Cloudflare Pages) y el navegador no la deja conectarse a `ws://` en la red local, así que el notebook se expone con **Cloudflare Tunnel** (`cloudflared`).
- **Frecuencia:** el celular manda una imagen JPEG de 640 px de ancho cada ~250 ms, y solo una a la vez (no manda otra hasta recibir la respuesta).
- **Cambio a respaldo:** si no hay respuesta en 1,5 s, o se corta la conexión, pasa al modelo del celular y dice "modo sin conexión". Vuelve al notebook cuando este responde bien 3 veces seguidas.
- **Privacidad:** el notebook no guarda imágenes; procesa cada una en memoria y la descarta.

### 13.4 Cómo guía

- **Dirección [propuesta]:** el centro de la caja de la detección en el tercio izquierdo, central o derecho de la imagen da "a la izquierda", "al frente" o "a la derecha".
- **Cercanía (decidido en la revisión): por el borde inferior de la caja (`y2`), no por su altura.** Con la cámara a una altura conocida y mirando de frente, el punto donde el objeto toca el suelo baja en la imagen al acercarse, sea cual sea su tamaño. Punto de partida: `y2 > 0,85` "cerca", `0,65–0,85` "a unos pasos", el resto "lejos"; una caja que toca el borde inferior cuenta como "cerca". Los umbrales se calibran en la prueba de la UDD con el celular sujeto al pecho como en la demo. El texto de inicio pide llevarlo "con la cámara hacia adelante, sin inclinarlo".

  Por qué: con la altura de la caja, una banca a 1,5 m ocupa ~17% de la imagen y se anunciaba "lejos", un basurero a 1 m "lejos" o "a unos pasos", y un poste a 5 m "cerca". Los obstáculos bajos son justo con los que una persona ciega tropieza.
- **Sonido:**
  - un tono suena del lado del objetivo (Web Audio, paneo estéreo) y se repite más rápido al acercarse;
  - un obstáculo cercano y al frente tiene prioridad sobre el objetivo;
  - la misma frase no se repite antes de 3 s.
- **Voz: un solo canal (decidido en la revisión).** Si la frase sale por la síntesis del navegador y también por la región `aria-live`, con TalkBack o VoiceOver encendido se oye dos veces y las voces se pisan. El navegador no avisa si hay un lector de pantalla activo, así que lo elige la persona una vez y la app lo recuerda:
  - interruptor **"Usar mi lector de pantalla para los avisos"**, activado por defecto: las frases de guía van solo por una región `aria-live` (con la voz y velocidad que la persona ya usa); el tono sigue por Web Audio;
  - desactivado: las frases van solo por `speechSynthesis` (en español), y la región `aria-live` lleva solo estado y errores;
  - en los dos modos, los errores y estados van por `aria-live="polite"`; `assertive` queda para los avisos de conexión ("Modo sin conexión", "Conexión recuperada") y, con lector, para los obstáculos urgentes, que no pueden esperar su turno (van solo ahí, no también en la región de frases);
  - un test verifica que una frase de guía nunca sale por los dos canales a la vez.
- **Pantalla:** usa el bloqueo de suspensión (Wake Lock) para que la pantalla no se apague, y un botón grande de pausa. Todo funciona con lector de pantalla.

### 13.5 Riesgos

| Riesgo | Mitigación |
|---|---|
| El modelo sin entrenar no reconoce bien el ascensor o la escalera de la UDD | Probarlo en el lugar al principio y ajustar las palabras del vocabulario; decir "no veo X" en vez de adivinar |
| La cercanía no corresponde a la distancia real | Medida por el borde inferior de la caja (§13.4) y calibrada en la UDD |
| Con lector de pantalla las frases se oyen dos veces | Un solo canal de voz según el modo (§13.4) |
| El wifi de la UDD es lento o bloquea el túnel | Respaldo en el celular; probar el túnel en la red de la UDD antes de la demo |
| El celular es lento con el modelo | Imagen de 320 px en modo respaldo; WebGPU si el navegador lo tiene |
| Alguien confía en la guía para algo peligroso | Solo describe; el texto de inicio lo dice; no hay instrucciones de cruce |
| Licencia AGPL-3.0 de Ultralytics | Sin problema en la hackathon; si Rovalia sigue, publicar el código o pagar la licencia comercial |

## 14. Decisiones de la revisión del 2026-12-05

Tomadas por el equipo en una sesión de preguntas sobre esta spec. Ya están incorporadas en las secciones indicadas.

| # | Decisión | Dónde |
|---|---|---|
| 1 | El ruteo es el núcleo; la red de ayuda se arma con lo mínimo una vez que el núcleo funciona. La guía por cámara también es núcleo | §1, §9 |
| 2 | Rutas combinadas a pie + Metro (multimodal simple), solo Metro | §4, §7.4.2 |
| 3 | Área: Providencia y Las Condes. Las Condes, casi sin datos, se presenta como hallazgo en la vista para quien planifica; la demo de rutas va en Providencia | §5, §7.5 |
| 4 | Google Places solo en una tarjeta de texto fuera del mapa, con atribución | §4, §7.5 |
| 5 | Un contacto de confianza puede aceptar un SOS y detener el escalamiento; la persona siempre puede cerrarlo | §8.2 |
| 6 | Se acepta que Realtime solo avisa con la app abierta, y se dice explícitamente | §8.4 |
| 7 | Índice de desvío precalculado en el ETL, con tres medidas; por defecto se muestra el % desconocido | §7.5 |
| 8 | Vereda `probable`; el rebaje solo afecta a los cruces; castigo a los ejes con `sidewalk=separate` | §7.4.1 |
| 9 | El dato de rebaje se lleva del nodo al tramo en el ETL, conservando los nodos con etiquetas al simplificar | §7.2, §7.4.1 |
| 10 | Factor ×3 para `desconocido` en `silla`, siempre con el contador en la tarjeta | §7.4.1 |
| 11 | Ruido estimado por tipo de vía como fuente principal; el mapa MMA queda fuera de la hackathon | §7.2 |
| 12 | Cercanía de la guía por el borde inferior de la caja | §13.4 |
| 13 | Un solo canal de voz en la guía, con el lector de pantalla por defecto | §13.4 |
| 14 | `ruta_metro` como RPC aparte, Task nueva del plan del grafo | §7.4.2 |
| 15 | Nuevo perfil `ciego` en las rutas. Primero se pensó después de `neuro` y `mayor`; con la demo de Valentina (#17) subió a la prioridad 1, junto a `silla` y `normal` | §7.4.1, §3, §9 |
| 16 | Andén accesible según Croma y en el sentido del viaje; acceso con ascensor según OSM; tiempos desde `offset_seconds`; los andenes no accesibles son una capa de `puntos_falla` | §7.4.2, §7.5 |
| 17 | Demo con un solo hilo (Valentina) | §3 |
| 18 | Nuevo orden de prioridad; nuevo tipo de pedido `'orientacion'`, que nunca escala | §9, §8.1 |

**Pendiente de llevar a los planes y al código** (esta revisión solo cambió la spec):
- Plan del grafo y `etl/`: regla de `accesible_silla` (§7.4.1) en `atributos.py` y sus tests; columnas `sidewalk`, `cruce_ciego`, `escalera_sin_pasamanos`, `eje_con_vereda_aparte`; perfil `ciego` y `'probable'` en `costo_tramo` y en la lista de perfiles válidos de `ruta()`; Task nueva de `ruta_metro` y `metro_andenes`; Task nueva de `desvio.py`, `desvio_celdas` y `desvio(bbox)`; capa de andenes en `puntos_falla`.
- Plan de la guía y `web/src/guia/`: `cercania()` todavía usa la altura de la caja; el interruptor de canal de voz (hoy la región `aria-live` lleva solo estado y errores y las frases van por `speechSynthesis`, que equivale al modo "desactivado"); el enlace "Pedir ayuda" con el pedido de `orientacion` ya armado.
- Plan de la red: tipo `'orientacion'` en `solicitudes` y en `crear_solicitud`; nueva prioridad (pedido y aceptación antes que el escalamiento).
- Índice de planes: el nuevo orden de §9.
