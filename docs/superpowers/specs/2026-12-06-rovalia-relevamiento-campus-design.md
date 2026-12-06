# Relevamiento del campus UDD

Fecha: 2026-12-06. Estado: aprobado en conversación.

## Por qué

La demo de la hackathon guía a una persona por el campus Rector Ernesto Silva Bafalluy de la UDD
(Av. La Plaza 680, Las Condes; ~-33.3919, -70.5005) de un punto A a un punto B, por la mejor ruta
para su condición. El campus ya está en el grafo (208 tramos, senderos de OSM), pero todos tienen
`accesible_silla = 'desconocido'` y sin ruido, gente ni bancas reales: las rutas de `silla`, `mayor`
y `normal` salen idénticas (probado: 635 m las tres). Sin datos del campus la demo no muestra nada.

El equipo recorre el campus con el celular y etiqueta los tramos. Cada marca cambia el grafo al
instante: la ruta de Aúna se puede probar durante el recorrido.

## Qué es

`web/relevar.html`: página para el celular de quien camina.

- Mapa centrado en el campus, tu punto GPS y los tramos pintados por estado: gris = sin relevar,
  verde = accesible en silla, rojo = no accesible; borde amarillo si tiene guía podotáctil.
- **Marcar un tramo:** se toca el tramo (o "el más cercano a mí") y se abre una hoja con botones
  grandes. Cada grupo es opcional; solo se envía lo que se tocó:
  - Silla: accesible / no accesible (motivo: escalera, peldaño, superficie, angosto, pendiente, otro)
  - Pendiente: plana / suave / fuerte → `pendiente_pct` 0 / 4 / 10
  - Ruido: bajo / medio / alto → `ruido` 0,1 / 0,4 / 0,8 (`ruido_fuente = 'relevamiento'`)
  - Gente: poca / media / mucha → `aglomeracion` 0 / 0,4 / 0,8
  - Banca cerca: sí / no → `banca_cerca`
  - Guía podotáctil: sí / no → `guia_podotactil` (columna nueva)
- **Marcar un punto** en tu posición: rampa, ascensor, escalera, entrada accesible, baño accesible,
  guía podotáctil, acceso al campus, otro; con nota opcional.
- **Grabar un camino que falta:** empezar, caminar, terminar. Se crea un tramo nuevo, unido a los
  nodos que hay a ≤ 12 m de sus extremos (si no hay, nodos nuevos). Solo se une por los extremos.
- **Deshacer** cualquier marca propia o ajena (lista de las últimas marcas).
- Se refresca cada 15 s: se ven las marcas del resto del equipo.
- Sin señal: las marcas quedan en una cola en el teléfono y se envían al volver la conexión.

## Quién escribe

Solo el equipo, con un **código de relevamiento** que se escribe una vez (queda en el teléfono).
`privado.relevamiento_codigos` guarda el sha256 del código; cada RPC de escritura lo valida. El
código se crea a mano en SQL y no se versiona. Con el código se escribe también el nombre de quien
marca (`autor`, ≤ 40 caracteres) para saber quién hizo qué.

## Datos

- `public.relevamiento`: una fila por marca (`tipo` tramo | punto | trazo, `geom`, `cambios`,
  `antes`, `autor`, `creado_en`). Sin acceso directo de la API: solo RPC.
- `tramos.guia_podotactil bool` y `tramos.relevado_en timestamptz` (nuevas, nulas). El ETL no las
  escribe: quedan nulas al recargar.
- Los `id` de tramos cambian en cada carga del ETL, así que una marca de tramo guarda la geometría
  del tramo. `privado.reaplicar_relevamiento()` (la llama el ETL al final de la carga) vuelve a
  crear los trazos y aplica las marcas en orden, buscando el tramo por geometría (Hausdorff ≤ 4 m).
- Deshacer una marca de tramo: se vuelve a los valores `antes` de la primera marca de ese tramo y se
  aplican las restantes en orden. Deshacer un trazo borra su tramo y los nodos que quedaron sueltos.
- Los nodos y tramos que crea un trazo usan ids desde 9·10¹² (secuencia propia), lejos de los del
  ETL y de los ids de OSM.

## RPC (todas `security definer`)

| RPC | Código | Qué hace |
|---|---|---|
| `relevamiento_entrar(codigo)` | sí | `{ok, equipo}` |
| `relevamiento_tramos(bbox)` | no | FeatureCollection de tramos con todos sus atributos |
| `relevamiento_marcas(codigo, bbox)` | sí | puntos, trazos y las últimas 50 marcas |
| `relevamiento_marcar_tramo(codigo, tramo_id, cambios, autor)` | sí | aplica y devuelve el tramo |
| `relevamiento_marcar_punto(codigo, lat, lon, tipo, nota, autor)` | sí | guarda el punto |
| `relevamiento_trazo(codigo, coords, autor)` | sí | crea el tramo nuevo |
| `relevamiento_deshacer(codigo, marca_id)` | sí | borra la marca y recalcula |

## Fuera de alcance

- La ilustración de la UDD sobre el mapa, los lugares del campus (leyenda del mapa desplegable) y la
  UI de la demo: vienen después, con los datos ya levantados.
- Que `ruta` use la guía podotáctil (no hay perfil para personas ciegas todavía): por ahora solo se
  guarda y se ve en la herramienta.
- Unir un trazo a otros caminos por el medio (solo se une por los extremos).
