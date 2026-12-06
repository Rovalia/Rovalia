# 05: Andenes no accesibles en `puntos_falla`

**What to build:** quien planifica ve en el mapa de fallas qué andenes de Metro no son accesibles en algún sentido (por ejemplo, Salvador hacia Los Domínicos), distinguidos de los tramos y nodos que ya muestra `puntos_falla`.

**Blocked by:** 04

**Status:** hecho en la rama `oscar`

- [x] `puntos_falla` incluye los andenes no accesibles dentro del recuadro, con un tipo de capa propio
- [x] Cada punto trae la estación, la línea y el sentido
- [x] Un andén accesible no aparece
- [x] El límite de tamaño del recuadro sigue aplicando
- [x] `supabase/README.md` documenta la nueva capa
