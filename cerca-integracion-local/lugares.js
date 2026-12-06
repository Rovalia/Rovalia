"use strict";

const documentedPlaces = [
  {
    name: "Biblioteca Municipal de Providencia",
    area: "Providencia",
    address: "Manuel Montt 101",
    type: "quiet",
    label: "Salas de lectura y estudio",
    position: [-70.62012, -33.42991],
    detail: "El municipio informa que el edificio cuenta con salas de lectura y estudio, sofás y baños para usuarios.",
    pending: "Ruido, disponibilidad de sala tranquila y acceso entre pisos por confirmar.",
    phone: "226543162",
    source: "https://providencia.cl/provi/explora/noticias/montecarmelo/biblioteca-municipal-abre-en-manuel-montt-101-con-edificio-completamente",
    location: "https://www.openstreetmap.org/way/624169011"
  },
  {
    name: "Café Literario Parque Balmaceda",
    area: "Providencia",
    address: "Av. Providencia 410",
    type: "quiet",
    label: "Espacio de lectura",
    position: [-70.62866, -33.43422],
    detail: "Sede de la red municipal de bibliotecas en Parque Balmaceda.",
    pending: "Ruido, aforo y acceso a baños por confirmar.",
    phone: "226543860",
    source: "https://biblioteca.providencia.cl/provi/site/edic/base/port/sedes_biblioteca.html",
    location: "https://www.openstreetmap.org/way/296558777"
  },
  {
    name: "Biblioteca al Aire Libro · Plaza Uruguay",
    area: "Providencia",
    address: "Guillermo Acuña esquina Av. El Bosque",
    type: "quiet",
    label: "Lectura al aire libre",
    position: [-70.59263, -33.43707],
    detail: "Punto de lectura de las bibliotecas municipales. El marcador referencia el centro de la plaza.",
    pending: "Ruido, sombra y acceso al punto de atención por confirmar.",
    phone: "+56939142256",
    source: "https://biblioteca.providencia.cl/provi/site/edic/base/port/sedes_biblioteca.html",
    location: "https://www.openstreetmap.org/way/23395423"
  },
  {
    name: "Casona de la Diversidad e Inclusión",
    area: "Providencia",
    address: "Miguel Claro 543",
    type: "access",
    label: "Primera planta y baño accesible informados",
    position: [-70.61983, -33.43447],
    detail: "La Municipalidad de Providencia informa acceso a la primera planta, salas multiuso y baño accesible universal.",
    pending: "Ruido y disponibilidad de apoyos de comunicación por confirmar.",
    source: "https://providencia.cl/provi/comunidad/discapacidad/dispacidad-dideco",
    location: "https://www.openstreetmap.org/way/1328483395"
  },
  {
    name: "Parque Araucano",
    area: "Las Condes",
    address: "Av. Presidente Riesco 5877",
    type: "quiet",
    label: "Pausa al aire libre · obras anunciadas",
    position: [-70.57227, -33.40224],
    detail: "La ficha municipal identifica áreas verdes, senderos y una rosaleda. El parque también recibe eventos y actividades deportivas.",
    pending: "Consulta los accesos disponibles durante las obras. Ruido y condiciones de accesibilidad por sector por confirmar.",
    source: "https://www.lascondes.cl/vive-las-condes/turismo-atractivos-turisticos-parques-urbanos/",
    extraSource: "https://www.lascondes.cl/comienza-la-transformacion-de-parque-araucanolas-condes-inicia-obras-para-convertirlo-en-referente-sudamericano/"
  },
  {
    name: "Parque Juan Pablo II",
    area: "Las Condes",
    address: "Cerro Colorado 6130",
    type: "quiet",
    label: "Áreas verdes y senderos pavimentados",
    position: [-70.56782, -33.40019],
    detail: "El municipio informa áreas de pasto y senderos pavimentados. También hay juegos, deportes y un sector para perros.",
    pending: "Ruido, pendientes y continuidad del recorrido accesible por confirmar.",
    source: "https://www.lascondes.cl/vive-las-condes/turismo-atractivos-turisticos-parques-urbanos/",
    location: "https://www.openstreetmap.org/way/23678057"
  }
];
