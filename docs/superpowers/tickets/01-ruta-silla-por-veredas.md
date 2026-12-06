# 01: La ruta `silla` va por las veredas

**What to build:** una persona en silla de ruedas pide una ruta y Rovalia la lleva por la capa de veredas y cruces dibujados, no por el eje de la calle. El rebaje de una esquina solo afecta a los tramos que cruzan; una vereda que pasa por esa esquina sigue siendo transitable. La respuesta de `ruta` dice, por separado, cuántos tramos son `probable` y cuántos `desconocido`, y nunca presenta ninguno de los dos como accesible.

Regla de `accesible_silla`, evaluada en orden (spec §7.4.1, PRD "Implementation Decisions"):

| Tramo | Valor |
|---|---|
| escaleras | `no` (escalera) |
| `wheelchair=no` | `no` |
| cruce (`footway=crossing`, o eje con nodo `highway=crossing`) con algún rebaje `raised` | `no` (sin_rebaje) |
| `wheelchair=yes/limited` | `si` |
| cruce con rebaje `lowered`/`flush` en ambos extremos | `si` |
| vereda (`footway=sidewalk`) que no cae en lo anterior | `probable` |
| todo lo demás | `desconocido` |

Costo `silla`: `si` ×1, `probable` ×1,2, `desconocido` ×3, `no` excluido; tramos con `eje_con_vereda_aparte` (eje con `sidewalk`/`sidewalk:both|left|right` = `separate`) ×5. El ETL conserva la etiqueta `sidewalk` y el dato de cruce de los nodos.

El front todavía no existe: este ticket termina en la función `ruta` y en su contrato en `supabase/README.md`.

**Blocked by:** None (can start immediately)

**Status:** hecho en la rama `oscar` (la verificación con datos reales se anota abajo)

- [x] La regla de accesibilidad devuelve cada fila de la tabla de arriba (tests del cálculo de atributos, con tramos y nodos sintéticos)
- [x] Un rebaje `raised` en un nodo compartido por una vereda y un cruce marca `no` solo el cruce; la vereda queda `probable`
- [x] `eje_con_vereda_aparte` reconoce las variantes de `sidewalk` con valor `separate`
- [x] El esquema acepta `probable` en `accesible_silla` y tiene la columna `eje_con_vereda_aparte`, en una migración nueva del rango del grafo
- [x] En un grafo de prueba con un eje corto `desconocido` con vereda aparte y una vereda `probable` algo más larga, `ruta(..., 'silla')` toma la vereda y `ruta(..., 'normal')` el eje
- [x] En un grafo de prueba, un rebaje `raised` en la esquina no impide a `silla` seguir por la vereda
- [x] La respuesta de `ruta` trae los conteos de tramos `probable` y `desconocido` por separado, y mantiene `tramos_desconocidos` por compatibilidad
- [x] `supabase/README.md` documenta la nueva regla, el nuevo valor y los nuevos campos
- [x] Tras una carga real, el % de tramos `desconocido` en Providencia baja respecto del 96,5% actual (anotar el número en el contrato)

**Carga real (2026-12-05, base local):** desconocido 74,8 % del total (antes 96,5 %); Providencia 67,4 %, Las Condes 79,2 %.
