# 07: Guía: cercanía por el borde inferior de la caja

**What to build:** una persona ciega oye "cerca" cuando un obstáculo bajo (banca, basurero, silla) está a uno o dos pasos, y no oye "cerca" por un poste alto a varios metros. La cercanía se mide por dónde toca el suelo el objeto (el borde inferior de la caja), no por la altura de la caja. El texto de inicio pide llevar el celular "con la cámara hacia adelante, sin inclinarlo".

Punto de partida de los umbrales, a calibrar en la UDD: borde inferior > 0,85 "cerca", 0,65–0,85 "a unos pasos", el resto "lejos". Una caja que toca el borde inferior de la imagen cuenta como "cerca".

**Blocked by:** None (can start immediately)

**Status:** hecho en la rama `oscar`, salvo verificar el test de pantalla (ver abajo)

- [x] Una banca baja cuyo borde inferior está cerca del fondo de la imagen es "cerca", aunque su caja sea baja
- [x] Un poste alto cuyo borde inferior está a media imagen no es "cerca", aunque su caja ocupe casi todo el alto
- [x] Una caja que toca el borde inferior es "cerca"
- [x] El intervalo del tono sigue la nueva cercanía
- [x] El test de "nunca da órdenes de movimiento" sigue pasando con las frases nuevas
- [x] El texto de inicio incluye "sin inclinarlo" (test escrito en la suite de pantalla; falta verlo correr con Node ≥ 22.22, que jsdom 31 exige)
- [x] Los umbrales están en constantes con nombre, para calibrarlos en la UDD sin tocar la lógica
