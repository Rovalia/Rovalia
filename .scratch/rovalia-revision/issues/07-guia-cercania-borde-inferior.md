# 07: Guía: cercanía por el borde inferior de la caja

**What to build:** una persona ciega oye "cerca" cuando un obstáculo bajo (banca, basurero, silla) está a uno o dos pasos, y no oye "cerca" por un poste alto a varios metros. La cercanía se mide por dónde toca el suelo el objeto (el borde inferior de la caja), no por la altura de la caja. El texto de inicio pide llevar el celular "con la cámara hacia adelante, sin inclinarlo".

Punto de partida de los umbrales, a calibrar en la UDD: borde inferior > 0,85 "cerca", 0,65–0,85 "a unos pasos", el resto "lejos". Una caja que toca el borde inferior de la imagen cuenta como "cerca".

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Una banca baja cuyo borde inferior está cerca del fondo de la imagen es "cerca", aunque su caja sea baja
- [ ] Un poste alto cuyo borde inferior está a media imagen no es "cerca", aunque su caja ocupe casi todo el alto
- [ ] Una caja que toca el borde inferior es "cerca"
- [ ] El intervalo del tono sigue la nueva cercanía
- [ ] El test de "nunca da órdenes de movimiento" sigue pasando con las frases nuevas
- [ ] El texto de inicio incluye "sin inclinarlo"
- [ ] Los umbrales están en constantes con nombre, para calibrarlos en la UDD sin tocar la lógica
