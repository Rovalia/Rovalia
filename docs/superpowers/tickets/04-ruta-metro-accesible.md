# 04: `ruta_metro` accesible

**What to build:** una persona en silla de ruedas recibe una ruta combinada que solo usa andenes accesibles en su sentido de viaje y que entra y sale de las estaciones por el acceso con ascensor. Si una estación no tiene accesos etiquetados, la respuesta lo dice.

- Los accesos de Metro (`railway=subway_entrance`) se cargan desde OSM como lugares de tipo `acceso_metro`, con su estación, referencia, `wheelchair` y `elevator`, relacionados con su estación.
- Para `silla`: una estación sirve solo si el andén en el sentido del viaje es accesible (Croma); la caminata termina en el acceso con `wheelchair=yes`, y si hay varios, en el que tiene `elevator=yes`.
- Para los demás perfiles: sirve cualquier andén y la caminata termina en el acceso más cercano.
- Sin accesos etiquetados: la caminata termina en el centro de la estación y la respuesta lo marca.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Los accesos de Tobalaba y Salvador quedan cargados con su `wheelchair` y `elevator` (Tobalaba B y Salvador C con ascensor)
- [ ] En un escenario de prueba, `silla` descarta la estación más cercana cuando su andén en el sentido del viaje no es accesible y usa la siguiente
- [ ] En un escenario de prueba, `silla` termina en el acceso con ascensor aunque haya otro más cercano, y `normal` termina en el más cercano
- [ ] Una estación sin accesos etiquetados se usa con su centro y la respuesta lo marca
- [ ] La respuesta dice qué acceso y qué andén se usaron
- [ ] `supabase/README.md` documenta el comportamiento por perfil
