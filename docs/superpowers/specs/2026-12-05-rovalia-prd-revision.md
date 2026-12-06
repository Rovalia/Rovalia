# PRD: rutas que usan los datos, Metro accesible, índice de desvío y ajustes de la guía

**Fecha:** 2026-12-05
**Origen:** revisión de la spec (`2026-12-05-rovalia-design.md`, §14). Este PRD cubre solo lo que esa revisión decidió y que todavía no está en los planes ni en el código. El grafo base, la guía por cámara y la red de ayuda ya tienen su propio plan.
**Estado:** listo para implementar (`ready-for-agent`).

## Problem Statement

Rovalia promete rutas distintas según lo que necesita cada persona, pero hoy no cumple esa promesa con los datos que tiene.

- **La ruta en silla de ruedas sale casi igual a la normal.** El 96,5% de los tramos cargados quedan como "sin información". Una vereda solo cuenta como accesible si tiene rebaje en sus dos extremos, cosa que casi nunca pasa. Así, la vereda queda igual de "desconocida" que el eje de la calle, y como el eje suele ser más corto, la ruta va por el medio de la calzada. Los ~1.800 rebajes que alguien mapeó en Providencia casi no influyen. Peor aún: un rebaje sin rebajar en la esquina bloquea seguir por la vereda aunque la persona no vaya a cruzar.
- **Una persona ciega no tiene ruta propia.** Hay más de 300 cruces con semáforo sonoro mapeados en Providencia, pero ninguna ruta los prefiere.
- **El viaje de la demo no es realista.** De Metro Tobalaba al Hospital del Salvador son 3,5 km. Ninguna persona en silla de ruedas ni ningún adulto mayor los haría a pie: tomaría la Línea 1. Rovalia no sabe combinar caminata con Metro, ni que en Salvador solo uno de los cinco accesos tiene ascensor, ni que el andén hacia Los Domínicos no es accesible.
- **Quien planifica ve una anécdota, no un diagnóstico.** La vista para quien planifica muestra tramos sueltos en rojo y gris, pero no dice en qué zonas la ciudad obliga a desviarse, en cuáles no hay ruta accesible, ni en cuáles simplemente no hay datos. Si se mostrara solo cuánto se alarga la ruta, Las Condes (casi sin datos) se vería accesible: falsa confianza.
- **La guía por cámara se equivoca justo con lo peligroso.** Mide la cercanía por la altura de la caja: una banca a 1,5 m se anuncia "lejos" y un poste a 5 m "cerca". Además, las frases se dicen por la voz del navegador aunque la persona use su lector de pantalla, con su voz y su velocidad.
- **Cuando la guía no ve el ascensor, pedir ayuda no lleva a ningún lado.** No hay un tipo de pedido para "ayúdame a encontrar algo", y el enlace no abre un pedido armado.

## Solution

- **La ruta en silla usa la capa de veredas y cruces.** Una vereda sin escaleras ni prohibición pasa a "probable" (penalización leve). El rebaje solo afecta a los tramos que cruzan. Los ejes de calle cuya vereda ya está dibujada aparte se penalizan fuerte. La ruta sigue diciendo cuántos tramos son "probables" y cuántos "sin información", por separado.
- **Nuevo perfil para personas ciegas.** Prefiere cruces con semáforo sonoro, evita cruces sin semáforo y escaleras sin pasamanos, y dice en la tarjeta cuántos cruces de cada tipo tiene la ruta.
- **Rutas combinadas con Metro.** A pie hasta una estación, Metro, y a pie hasta el destino. En silla de ruedas solo se usa un andén accesible en el sentido del viaje, y la caminata termina en el acceso con ascensor. El tiempo en el tren es el real.
- **Índice de desvío por zona para quien planifica.** Por cada celda de ~300 m: cuánto se alarga la ruta en silla, qué parte de los viajes no tiene ruta en silla, y qué parte del recorrido no tiene información. Por defecto se ve la falta de información. Los andenes no accesibles por sentido aparecen como puntos de falla.
- **La guía mide la cercanía donde el objeto toca el suelo,** y habla por un solo canal: por defecto, el lector de pantalla de la persona.
- **Cuando la guía no ve el objetivo,** "Pedir ayuda" abre un pedido de orientación ya armado ("busco el ascensor"), que avisa a voluntarios cercanos y nunca escala a la central.

## User Stories

**Persona en silla de ruedas**
1. Como persona en silla de ruedas, quiero que mi ruta vaya por las veredas y no por el medio de la calle, para no exponerme a los autos.
2. Como persona en silla de ruedas, quiero que mi ruta cruce por esquinas con rebaje cuando el dato existe, para no quedar atrapada frente a una solera.
3. Como persona en silla de ruedas, quiero que un rebaje sin rebajar en una esquina no me impida seguir por la misma vereda, para no tener que dar vueltas innecesarias.
4. Como persona en silla de ruedas, quiero saber cuántos tramos de mi ruta son "probables" y cuántos "sin información", para decidir si me arriesgo.
5. Como persona en silla de ruedas, quiero que nunca se me presente un tramo sin información como accesible, para no confiar en algo que nadie verificó.
6. Como persona en silla de ruedas, quiero que mi ruta evite las escaleras y los tramos marcados como no aptos, para no encontrarme con un obstáculo imposible.
7. Como persona en silla de ruedas, quiero que Rovalia me proponga tomar el Metro cuando el viaje es largo, para no recorrer kilómetros a pulso.
8. Como persona en silla de ruedas, quiero que la ruta me lleve al acceso de la estación que tiene ascensor, para no llegar a una boca con solo escaleras.
9. Como persona en silla de ruedas, quiero que Rovalia no use un andén que no es accesible en mi sentido de viaje, para no quedar atrapada en el andén equivocado.
10. Como persona en silla de ruedas, quiero ver el viaje en tres partes (a pie, Metro, a pie) con el tramo del Metro distinguible, para entender qué tengo que hacer en cada parte.
11. Como persona en silla de ruedas, quiero que la tarjeta me diga si una estación no tiene accesos etiquetados, para saber que el punto de llegada es aproximado.
12. Como persona en silla de ruedas, quiero comparar la ruta combinada con la ruta solo a pie, para elegir la que me acomode.

**Persona ciega o con baja visión (rutas)**
13. Como persona ciega, quiero una ruta que prefiera cruces con semáforo sonoro, para cruzar con una señal que puedo oír.
14. Como persona ciega, quiero que mi ruta evite cruces sin semáforo, para no depender de adivinar cuándo pasan los autos.
15. Como persona ciega, quiero que mi ruta evite escaleras sin pasamanos, para no arriesgar una caída.
16. Como persona ciega, quiero que la tarjeta me diga cuántos cruces tiene mi ruta con semáforo sonoro, sin sonido, sin semáforo y sin información, para prepararme.
17. Como persona ciega, quiero que la tarjeta y la ruta se puedan leer enteras con mi lector de pantalla, para no depender de ver el mapa.
18. Como persona ciega, quiero que la ruta nunca me diga "cruza" ni "baja", solo qué hay, para que la decisión siga siendo mía y de mi bastón o mi perro guía.
19. Como persona ciega, quiero poder combinar con Metro igual que los demás perfiles, para hacer viajes largos.

**Persona ciega o con baja visión (guía por cámara)**
20. Como persona ciega, quiero que una banca o un basurero a un metro de mí se anuncie como "cerca", para no tropezar con obstáculos bajos.
21. Como persona ciega, quiero que un poste lejano no se anuncie como "cerca", para no frenarme sin motivo.
22. Como persona ciega, quiero que un objeto cortado por el borde inferior de la imagen se considere cerca, para que la guía no lo subestime.
23. Como persona ciega que usa TalkBack o VoiceOver, quiero que las frases de la guía las lea mi propio lector, con la voz y la velocidad que ya conozco.
24. Como persona ciega, quiero no oír nunca la misma frase dos veces por dos voces que se pisan, para entender lo que se me dice.
25. Como persona ciega que no usa lector de pantalla, quiero poder cambiar a la voz del navegador, para recibir los avisos igual.
26. Como persona ciega, quiero que la app recuerde qué canal elegí, para no configurarlo cada vez.
27. Como persona ciega, quiero que los errores y estados no interrumpan lo que mi lector está diciendo, salvo el aviso de "modo sin conexión", para no perder el hilo.
28. Como persona ciega, quiero que el texto de inicio me pida llevar el celular al pecho sin inclinarlo, para que las distancias sean correctas.
29. Como persona ciega, quiero que cuando la guía no ve lo que busco, "Pedir ayuda" abra un pedido ya armado con lo que busco y dónde estoy, para no tener que escribirlo.

**Red de ayuda**
30. Como persona ciega, quiero pedir "ayúdame a encontrar el ascensor" como un tipo de pedido propio, para que el voluntario sepa qué necesito antes de llegar.
31. Como persona que pide orientación, quiero que el pedido nunca escale a la central municipal, para no movilizar seguridad por algo que no es una emergencia.
32. Como voluntario, quiero ver que el pedido es de orientación y qué busca la persona, para llegar preparado.
33. Como voluntario, quiero aceptar un pedido de orientación igual que uno de cruce, para no aprender otra forma.
34. Como voluntario que no aceptó, quiero ver solo la zona aproximada de quien pide orientación, para respetar su privacidad.

**Quien planifica (municipio, CChC)**
35. Como quien planifica, quiero ver por zona cuánto se alarga la ruta en silla de ruedas respecto de la normal, para saber dónde la ciudad obliga a desviarse.
36. Como quien planifica, quiero ver por zona qué parte de los viajes no tiene ninguna ruta en silla, para encontrar las zonas aisladas.
37. Como quien planifica, quiero ver por zona qué parte del recorrido no tiene información, para saber dónde falta mapear antes de concluir nada.
38. Como quien planifica, quiero que la capa por defecto sea la falta de información, para que una zona sin datos no se vea como una zona sin problemas.
39. Como quien planifica, quiero ver Providencia y Las Condes lado a lado, para mostrar que dos comunas vecinas tienen niveles de información muy distintos.
40. Como quien planifica, quiero ver qué andenes de Metro no son accesibles en algún sentido, para priorizar inversiones.
41. Como quien planifica, quiero saber cuántos viajes de prueba respaldan el número de cada zona, para no sobreinterpretar zonas con pocos datos.
42. Como quien planifica, quiero que el mapa cargue rápido aunque mire toda una comuna, para usarlo en una reunión.

**Equipo que presenta la demo**
43. Como presentador, quiero que la ruta `ciego` de Tobalaba al Hospital del Salvador combine con Metro y muestre sus cruces, para abrir la historia de Valentina.
44. Como presentador, quiero cambiar a `silla` y ver en segundos otra ruta que entra y sale por los accesos con ascensor, para mostrar que los perfiles importan.
45. Como presentador, quiero que la vista para quien planifica muestre el andén de Salvador y el contraste entre comunas, para cerrar con el argumento del track.
46. Como presentador, quiero que si `ruta_metro` falla la demo pueda caer a un viaje solo a pie sin romper el resto, para no quedar en blanco.

**Equipo que mantiene los datos**
47. Como quien corre el ETL, quiero que el cálculo de accesibilidad y de cruces sea una regla pura y probada, para cambiarla sin miedo.
48. Como quien corre el ETL, quiero que el índice de desvío se calcule una vez después de la carga, para no cargar la base en vivo.
49. Como quien corre el ETL, quiero que las estaciones, andenes y accesos de Metro se carguen con pocas llamadas a Croma, para que la carga no dependa de un servicio lento.
50. Como quien usa la API, quiero que los nuevos perfiles y funciones sigan el contrato existente (errores de negocio como respuesta y errores de validación como 400), para no reescribir el front.

## Implementation Decisions

**Regla de accesibilidad en silla (ETL).** La clasificación por tramo pasa a cuatro valores: `si`, `probable`, `no`, `desconocido`. Se evalúa en este orden:

| Tramo | Valor |
|---|---|
| escaleras | `no` (escalera) |
| `wheelchair=no` | `no` |
| cruce (tramo `footway=crossing`, o eje con un nodo `highway=crossing`) con algún rebaje `raised` | `no` (sin rebaje) |
| `wheelchair=yes/limited` | `si` |
| cruce con rebaje `lowered`/`flush` en ambos extremos | `si` |
| vereda (`footway=sidewalk`) que no cae en lo anterior | `probable` |
| todo lo demás | `desconocido` |

El rebaje vive en el nodo y **solo** afecta a los tramos que cruzan. Una vereda que pasa por esa esquina no se ve afectada.

**Nuevos atributos por tramo (ETL y esquema).**
- `cruce_ciego`: `sonoro` | `semaforo_sin_sonido` | `sin_semaforo` | `desconocido`, o nulo si el tramo no es un cruce. Sale de las etiquetas de nodo de semáforo, sonido y tipo de cruce.
- `escalera_sin_pasamanos`.
- `eje_con_vereda_aparte`: eje de calle con `sidewalk=separate`, `sidewalk:both=separate` o equivalentes.

El ETL debe conservar las etiquetas `sidewalk`, `handrail`, `traffic_signals`, `traffic_signals:vibration` y `button_operated`. Los nodos con etiquetas relevantes no se pierden al simplificar el grafo.

**Costos (función de costo por perfil).** Los pesos son un punto de partida y se pueden ajustar mientras la demo muestre diferencias claras.
- **`silla`:**
  - `si` ×1, `probable` ×1,2, `desconocido` ×3;
  - `no` queda excluido;
  - `eje_con_vereda_aparte` ×5.
- **`ciego`:**
  - cruces: `sonoro` ×1, `semaforo_sin_sonido` ×2, `desconocido` ×2,5, `sin_semaforo` ×4;
  - escaleras sin pasamanos ×3;
  - `probable` ×1;
  - `eje_con_vereda_aparte` ×5.
- La lista de perfiles válidos de la ruta suma `ciego`.
- La función de costo nunca devuelve nulo.

**Respuesta de la ruta a pie.** Además de lo actual, devuelve:
- el conteo de tramos `probable` y de tramos `desconocido`, por separado;
- el conteo de cruces por tipo de `cruce_ciego`.

El campo actual de tramos desconocidos se mantiene, por compatibilidad.

**Metro (esquema y ETL).**
- Una tabla de andenes con: estación, línea, sentido, orden, `offset` en segundos, si es accesible y el identificador del andén en Croma. Todo sale de Croma: la ruta de cada línea da el orden y los tiempos, y el andén da la accesibilidad.
- Los accesos de Metro se cargan desde OSM como lugares de tipo `acceso_metro`, con su estación, referencia, `wheelchair` y `elevator`, y se relacionan con su estación.

**Ruta combinada (nueva función, aparte de la ruta a pie).** Recibe origen, destino y perfil, y no modifica la ruta a pie ni su costo.
1. Toma las 3 estaciones válidas más cercanas al origen y las 3 más cercanas al destino.
2. Para `silla`, una estación es válida solo si el andén en el sentido del viaje es accesible.
3. La caminata termina en el acceso con `wheelchair=yes` (el que tiene ascensor si hay varios) para `silla`, y en el acceso más cercano para el resto. Si no hay accesos etiquetados, termina en el centro de la estación y se marca.
4. Evalúa los 9 pares: ruta a pie + tren (diferencia de `offset` + 5 min por combinación) + ruta a pie. El tiempo en tren se convierte a metros equivalentes con una velocidad por perfil (punto de partida: `silla` 0,8 m/s, `mayor` 0,9 m/s, resto 1,2 m/s).
5. Devuelve tres segmentos (a pie, Metro, a pie), el costo total, el acceso y el andén usados, y la comparación con la ruta solo a pie.

Si ninguna combinación sirve, devuelve un error de negocio y el front muestra la ruta a pie.

**Índice de desvío (paso nuevo del ETL, después de la carga).**
1. Grilla de ~300 m sobre las dos comunas.
2. Por celda, 10 pares al azar con origen en la celda y destino a 300–1.500 m.
3. Para cada par, ruta `silla` y ruta `normal`.
4. Se guarda por celda: geometría, comuna, mediana de la razón de largos, % de pares sin ruta `silla`, % de tramos `desconocido` recorridos y número de pares.

Una nueva función de lectura por recuadro (con el mismo límite de tamaño que las capas actuales) entrega las celdas como GeoJSON. La medida por defecto en el front es el % desconocido.

**Puntos de falla.** Suman una capa de andenes no accesibles por sentido, que se distingue por su tipo de capa, igual que hoy se distinguen tramos y nodos.

**Guía por cámara.**
- La cercanía pasa a medirse por el borde inferior de la caja. Punto de partida: > 0,85 "cerca", 0,65–0,85 "a unos pasos", el resto "lejos". Si la caja toca el borde inferior, cuenta como "cerca". Los umbrales se calibran en la UDD.
- Nueva preferencia persistente: "Usar mi lector de pantalla para los avisos", activada por defecto.
  - **Activada:** las frases de guía van solo a una región `aria-live` dedicada.
  - **Desactivada:** van solo por la síntesis de voz del navegador.
  - **En ambos modos:** el tono paneado sigue igual; estados y errores van en `polite`, y solo "Modo sin conexión" va en `assertive`.
- El texto de inicio agrega "sin inclinarlo".
- "Pedir ayuda a un voluntario" abre la página de la red con un pedido de `orientacion` precargado con el objetivo, y la persona solo tiene que confirmar.

**Red de ayuda.**
- El tipo de pedido suma `orientacion`. Lleva una descripción corta del objetivo ("busco el ascensor") y nunca escala, igual que `cruce` y `acompanamiento`.
- Las reglas de ubicación aproximada para voluntarios que no aceptaron se aplican igual.

**Orden de construcción.**
1. Regla de accesibilidad + perfiles `silla`, `ciego` y `normal`.
2. Ruta combinada.
3. Pedido de orientación con su enlace desde la guía.
4. Índice de desvío y capa de andenes.

Los cambios de cercanía y de canal de voz de la guía son independientes y pueden ir en paralelo.

## Testing Decisions

**Qué hace un buen test aquí.** Prueba el comportamiento que ve quien usa la función (qué ruta sale, qué dice la tarjeta, qué frase se oye), no cómo está implementado. Los grafos y las escenas son sintéticos y pequeños, construidos para que solo un comportamiento correcto pase. Ningún test depende de la carga real.

**Punto de prueba principal: las funciones SQL**, llamadas con la conexión de test sobre grafos sintéticos en la zona de test, que se revierten al terminar. Mismo patrón que los tests actuales de la ruta, con su grafo de dos caminos parametrizable. Casos:
- **`silla`:** prefiere una vereda `probable` a un eje `desconocido` más corto con vereda aparte, y no cruza por un cruce con rebaje `raised`. Un rebaje `raised` en la esquina **no** bloquea seguir por la vereda.
- **Conteos:** la respuesta separa los tramos `probable` de los `desconocido`.
- **`ciego`:** prefiere el cruce sonoro aunque sea más largo, evita la escalera sin pasamanos y cuenta los cruces por tipo.
- **`ruta_metro`:**
  - en `silla` descarta una estación cuyo andén no es accesible en el sentido del viaje, aunque sea la más cercana;
  - en `silla` termina en el acceso con ascensor, y otro perfil en el más cercano;
  - usa el `offset` real;
  - sin estaciones válidas devuelve un error de negocio.
- **Índice de desvío:** sobre una celda sintética sin datos, el % desconocido es alto aunque la razón de largos sea ~1. La lectura por recuadro respeta el límite de tamaño.
- **Puntos de falla:** incluyen los andenes no accesibles con su tipo de capa.

**Punto de prueba secundario: el cálculo de atributos del ETL**, sobre nodos y tramos sintéticos, igual que los tests actuales de atributos y de red. Casos:
- cada fila de la tabla de `accesible_silla`;
- cada valor de `cruce_ciego`;
- que un rebaje en un nodo compartido afecte al cruce y no a la vereda;
- que `eje_con_vereda_aparte` reconozca las variantes de `sidewalk`.

**Guía por cámara**, con los mismos tests unitarios de la lógica de orientación y de la pantalla con dependencias falsas que ya existen:
- **Cercanía:** con la nueva regla, una banca baja a corta distancia es "cerca" y un poste alto lejano no lo es.
- **Canal de voz:** con la preferencia activada, una frase de guía va a la región `aria-live` y no a la síntesis. Con la preferencia desactivada, al revés. **Nunca** a los dos.
- **Errores:** usan `polite`, salvo "Modo sin conexión".
- **Enlace de ayuda:** lleva un pedido de orientación con el objetivo elegido.
- La pantalla sigue sin violaciones de axe.

**Red de ayuda**, con los tests SQL de la red que define su plan:
- crear un pedido de `orientacion` avisa a los voluntarios con la ubicación redondeada;
- el job de escalamiento nunca lo escala, aunque pase el tiempo límite.

## Out of Scope

- Buses en las rutas combinadas, y el estado en vivo de los ascensores del Metro.
- Rutas que combinan más de un tramo de Metro con trasbordos a pie entre estaciones distintas.
- Instrucciones de cruce en la guía por cámara, o reconocimiento del estado del semáforo.
- Guía por GPS paso a paso en la calle.
- Avisos push, SMS o WhatsApp para los contactos.
- El mapa oficial de ruido del MMA.
- Cambios en el SOS de crisis, el escalamiento o la central simulada (su diseño no cambia; solo baja en prioridad).
- Recalcular el índice de desvío en vivo o con un job en la base.
- Ajustar los pesos de `neuro` y `mayor`.

## Further Notes

- **De dónde salen los números.** Medidos con Overpass el 2026-12-05. Providencia tiene 1.795 nodos de rebaje, 303 cruces con semáforo sonoro y 639 ejes con vereda aparte; Las Condes, 44 nodos de rebaje. Ese contraste es el argumento del track y por eso la vista para quien planifica no puede esconder la falta de información.
- **Datos del Metro verificados en Croma.** Tobalaba → Salvador son 340 s por la Línea 1. En Salvador, el andén `SA_L1_V1` (hacia Los Domínicos) es `not_accessible`, aunque OSM marca la estación entera como accesible. Los accesos con ascensor son Tobalaba B (Av. Nueva Providencia) y Salvador C (Av. Providencia Norte).
- **Discrepancia con el código actual de la guía.** El código ya evita que las frases se oigan dos veces, pero mandándolas siempre por la síntesis del navegador. Ese es el modo "desactivado" de la nueva preferencia; falta el modo por defecto.
- **Riesgo de demo.** Si la ruta combinada no está a tiempo, la demo cae a un viaje solo a pie más corto. Nada de lo demás depende de ella.
- Las decisiones y su justificación están en la spec, §14.
