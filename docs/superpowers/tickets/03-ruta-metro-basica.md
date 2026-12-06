# 03: `ruta_metro` básica

**What to build:** quien pide una ruta larga puede recibir una combinación a pie → Metro → a pie, con el tiempo real del tren, comparada con la ruta solo a pie. Es la base de la ruta combinada: todavía no considera accesos ni la accesibilidad por sentido (eso es el ticket 04).

- Tabla de andenes de Metro desde Croma (`red_movilidad_route` por línea y `red_movilidad_stop` por andén): estación, línea, sentido, orden, `offset` en segundos, si es accesible e identificador del andén. Se carga en el ETL desde un archivo de datos versionado, igual que hoy las paradas de Croma, para que la carga no dependa de Croma en cada corrida.
- Función nueva `ruta_metro(origen, destino, perfil)`, aparte de `ruta`:
  1. toma las 3 estaciones más cercanas al origen y las 3 más cercanas al destino;
  2. evalúa los 9 pares: `ruta` a pie hasta el centro de la estación + tren (diferencia de `offset` + 5 min por combinación) + `ruta` a pie hasta el destino;
  3. convierte el tiempo en tren a metros equivalentes con una velocidad por perfil (punto de partida: `silla` 0,8 m/s, `mayor` 0,9 m/s, resto 1,2 m/s);
  4. devuelve la mejor combinación en tres segmentos (a pie, Metro, a pie), el costo total, las estaciones usadas y la comparación con la ruta solo a pie.
- Si ninguna combinación sirve, devuelve un error de negocio con el mismo formato que los de `ruta`.

**Blocked by:** None (can start immediately)

**Status:** hecho en la rama `oscar`

- [x] La tabla de andenes tiene Tobalaba → Salvador por la Línea 1 con una diferencia de `offset` de 340 s (dato verificado en Croma)
- [x] En un grafo de prueba con dos estaciones sintéticas lejanas entre sí, la combinación gana a la caminata sola cuando esta es larga, y pierde cuando es corta
- [x] El tramo en tren usa la diferencia de `offset` y suma la penalización por combinación cuando cambia de línea
- [x] La respuesta trae tres segmentos en el orden correcto, con el del Metro distinguible
- [x] Sin estaciones a distancia razonable, devuelve un error de negocio y no una excepción
- [x] `ruta` no cambia: sus tests siguen pasando
- [x] `supabase/README.md` documenta `ruta_metro`, su respuesta y sus errores
