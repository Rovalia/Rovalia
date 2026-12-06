# 02: El perfil `ciego`

**What to build:** una persona ciega pide una ruta con perfil `ciego` y Rovalia prefiere cruces con semáforo sonoro, evita cruces sin semáforo y escaleras sin pasamanos. La respuesta dice cuántos cruces de cada tipo tiene la ruta. Ninguna parte de la respuesta da órdenes de movimiento.

Atributos nuevos por tramo (ETL y esquema):
- `cruce_ciego`: `sonoro` | `semaforo_sin_sonido` | `sin_semaforo` | `desconocido`, nulo si el tramo no es un cruce. Sale de las etiquetas de nodo de semáforo, sonido y tipo de cruce.
- `escalera_sin_pasamanos`.

El ETL conserva `traffic_signals`, `traffic_signals:vibration`, `button_operated` y `handrail`.

Costo `ciego` (punto de partida): cruces `sonoro` ×1, `semaforo_sin_sonido` ×2, `desconocido` ×2,5, `sin_semaforo` ×4; escaleras sin pasamanos ×3; `probable` ×1; `eje_con_vereda_aparte` ×5.

**Blocked by:** 01 (misma regla de atributos, mismo esquema y misma función de costo)

**Status:** hecho en la rama `oscar`

- [x] El cálculo de atributos devuelve cada valor de `cruce_ciego` a partir de nodos sintéticos, y nulo para tramos que no cruzan
- [x] `escalera_sin_pasamanos` es verdadero solo para escaleras con `handrail=no` o sin dato de pasamanos
- [x] `ruta` acepta `ciego` como perfil válido; un perfil desconocido sigue dando `perfil_invalido`
- [x] En un grafo de prueba con un cruce `sin_semaforo` corto y uno `sonoro` más largo, `ciego` toma el sonoro y `normal` el corto
- [x] En un grafo de prueba, `ciego` evita una escalera sin pasamanos si hay alternativa
- [x] La respuesta de `ruta` trae el conteo de cruces por tipo de `cruce_ciego`
- [x] `supabase/README.md` documenta el perfil y los campos nuevos
