# 09: Pedido de orientación desde la guía

**What to build:** cuando la guía no ve lo que la persona busca, "Pedir ayuda a un voluntario" abre un pedido de orientación ya armado ("busco el ascensor", con su ubicación) que solo hay que confirmar. Los voluntarios cercanos lo reciben con la ubicación aproximada, y el que acepta ve la exacta. Un pedido de orientación nunca escala a la central municipal.

- Tipo de pedido nuevo `orientacion`, con una descripción corta del objetivo.
- La guía abre la página de la red con el pedido precargado (objetivo y ubicación).

**Blocked by:** 08 (misma pantalla de la guía); y las Tasks 1–3 del plan de la red de ayuda (tablas, crear pedido, aceptar y escalamiento), que están fuera de este PRD

**Status:** bloqueado: faltan las Tasks 1–3 del plan de la red de ayuda (no están en el repo)

- [ ] Crear un pedido `orientacion` avisa a los voluntarios cercanos con la ubicación redondeada
- [ ] El job de escalamiento nunca escala un pedido `orientacion`, aunque pase el tiempo límite
- [ ] Un voluntario lo acepta igual que un pedido de cruce, y el que no aceptó lo ve como tomado
- [ ] El voluntario ve qué busca la persona
- [ ] Desde la guía, el enlace abre el pedido con el objetivo elegido y la persona solo confirma
- [ ] Todo el flujo funciona con lector de pantalla (sin violaciones de axe)
