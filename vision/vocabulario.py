"""Vocabulario fijo de la guía por cámara.

El orden es también el orden de índices del modelo ONNX: no cambiarlo.
Para ajustar el reconocimiento se cambia solo el texto en inglés.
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
]

NOMBRES_EN: list[str] = [en for en, _ in VOCABULARIO]
CLASES: list[str] = [es for _, es in VOCABULARIO]

OBJETIVOS: frozenset[str] = frozenset({"puerta", "escalera", "ascensor", "banca", "salida"})
OBSTACULOS: frozenset[str] = frozenset({"persona", "bicicleta", "silla", "auto", "basurero", "poste"})
