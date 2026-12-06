# 06: Índice de desvío

**What to build:** quien planifica puede pedir, para cualquier recuadro, las celdas de ~300 m con tres medidas: cuánto se alarga la ruta en silla respecto de la normal, qué parte de los viajes no tiene ruta en silla y qué parte del recorrido no tiene información. La medida por defecto para mostrar es la falta de información, para que Las Condes no parezca accesible por no tener datos.

- Paso nuevo del ETL, que corre una vez después de la carga:
  1. grilla de ~300 m sobre las dos comunas;
  2. por celda, 10 pares al azar con origen en la celda y destino a 300–1.500 m;
  3. para cada par, `ruta(silla)` y `ruta(normal)`;
  4. guarda por celda: geometría, comuna, mediana de la razón de largos, % de pares sin ruta `silla`, % de tramos `desconocido` recorridos y número de pares.
- Tabla `desvio_celdas` y función de lectura `desvio(bbox)`, con el mismo límite de tamaño que las capas actuales, que devuelve GeoJSON.
- La semilla del azar es fija, para que dos corridas sobre la misma carga den lo mismo.

**Blocked by:** 01 (sin la regla nueva, el índice mide el problema viejo)

**Status:** hecho en la rama `oscar`

- [x] Sobre una celda sintética donde todo es `desconocido`, la razón de largos es ~1 y el % desconocido es ~100%
- [x] Sobre una celda sintética con una escalera que aísla un destino, el % sin ruta `silla` refleja ese par
- [x] Con la misma semilla, dos corridas dan las mismas celdas
- [x] `desvio(bbox)` devuelve solo las celdas del recuadro y rechaza recuadros demasiado grandes con el mismo error que `capas`
- [x] El paso se puede correr solo, sin recargar el grafo, e informa cuántas rutas calculó y cuánto tardó
- [x] `supabase/README.md` documenta la tabla, la función y que la capa por defecto es el % desconocido
