"""Vocabulario fijo de la guía por cámara.

El orden es también el orden de índices del modelo ONNX: no cambiarlo.
Para ajustar el reconocimiento se cambia el texto en inglés o se agrega un prototipo al final.
"""

VOCABULARIO: list[tuple[str, str]] = [
    ("door", "puerta"),
    ("stairs", "escalera"),
    ("elevator door", "ascensor"),
    ("bench", "banca"),
    ("exit sign", "salida"),
    ("person", "persona"),
    ("bicycle", "bicicleta"),
    ("chair", "silla"),
    ("car", "auto"),
    ("trash can", "basurero"),
    ("pole", "poste"),
    # Prototipos nuevos (2026-12-05): van al final para no mover los índices del ONNX.
    # Una clave puede repetirse: el modelo evalúa cada texto por separado y la guía
    # los anuncia con el mismo nombre.
    ("a photo of a glass door", "puerta"),
    ("a table", "mesa"),
    ("a table covered with a black cloth", "mesa"),
    ("a counter", "mostrador"),
    ("a flower pot", "macetero"),
    ("a pillar", "columna"),
    ("a wall", "pared"),  # superficie: solo para "algo tapa la cámara" (2026-12-06)
]

NOMBRES_EN: list[str] = [en for en, _ in VOCABULARIO]
CLASES: list[str] = [es for _, es in VOCABULARIO]

OBJETIVOS: frozenset[str] = frozenset({"puerta", "escalera", "ascensor", "banca", "salida"})
OBSTACULOS: frozenset[str] = frozenset(
    {"persona", "bicicleta", "silla", "auto", "basurero", "poste", "mesa", "mostrador", "macetero", "columna"}
)

# Superficies: no se anuncian por sí solas; la página las usa para saber si algo tapa la cámara.
SUPERFICIES: frozenset[str] = frozenset({"pared"})

# Varias descripciones para una clase difícil: su embedding de texto es el promedio
# de las frases (ensamble). En una prueba con una puerta de madera lejana, "door" solo
# daba ≤ 0,09 y este ensamble ~0,15–0,31. Las clases que no están aquí usan su nombre.
# La puerta de vidrio usa el mismo recurso: en la captura del 2026-12-05 subió de ~0,20 a ~0,33 (PyTorch, 320 px).
DESCRIPCIONES: dict[str, list[str]] = {
    "door": ["a photo of a door", "a photo of a wooden door", "a photo of an open door"],
    "a photo of a glass door": ["a photo of a glass door", "glass doors", "a glass entrance door"],
    "a wall": ["a wall", "a wooden wall panel"],
}

# Confianza mínima para anunciar algo. La puerta tiene un umbral propio más bajo;
# la página la confirma en 2 de 3 cuadros antes de anunciarla (orientacion.ts).
CONF_MINIMA = 0.35
# "pared" 0,4: la puerta pegada a la cámara da 0,45 y las paredes de madera lejanas, 0,25-0,32.
CONF_POR_CLASE: dict[str, float] = {"puerta": 0.15, "pared": 0.4}


def conf_minima(clase: str) -> float:
    return CONF_POR_CLASE.get(clase, CONF_MINIMA)
