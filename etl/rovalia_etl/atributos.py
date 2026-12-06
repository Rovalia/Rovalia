"""Reglas puras por tramo: accesibilidad en silla, ruido por tipo de vía, pendiente de la etiqueta incline."""
from __future__ import annotations

import re

RUIDO_VIA = {
    "motorway": 1.0, "trunk": 1.0,
    "primary": 0.85, "secondary": 0.65, "tertiary": 0.45,
    "residential": 0.25, "unclassified": 0.25, "service": 0.25,
    "living_street": 0.15, "pedestrian": 0.15,
}
RUIDO_DEFECTO = 0.2  # footway, path, steps, cycleway, sin dato y cualquier otro
VIAS_VEHICULARES = {"motorway", "trunk", "primary", "secondary", "tertiary",
                    "residential", "unclassified", "service", "living_street"}


def como_lista(v) -> list:
    """OSMnx deja listas cuando la simplificación une tramos con etiquetas distintas."""
    if v is None:
        return []
    if isinstance(v, (list, tuple, set)):
        return [x for x in v if x is not None]
    if isinstance(v, float) and v != v:  # NaN
        return []
    return [v]


def _base(highway: str) -> str:
    return highway[:-5] if isinstance(highway, str) and highway.endswith("_link") else highway


CLAVES_SIDEWALK = ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right")


def eje_con_vereda_aparte(tags: dict) -> bool:
    """Eje de calle cuya vereda ya está dibujada aparte (sidewalk[:both|left|right]=separate)."""
    if not es_vehicular(tags.get("highway")):
        return False
    return any("separate" in como_lista(tags.get(c)) for c in CLAVES_SIDEWALK)


def es_cruce(tags: dict, cruce_extremos=()) -> bool:
    """Cruce: footway=crossing, o eje de calle con un nodo highway=crossing en un extremo."""
    return "crossing" in como_lista(tags.get("footway")) or (es_vehicular(tags.get("highway")) and any(cruce_extremos))


def accesibilidad_silla(tags: dict, kerb_extremos: list[str | None],
                        cruce_extremos: list[bool] = ()) -> tuple[str, str | None]:
    """Regla de spec §7.4.1, en orden. El rebaje está en un nodo y solo afecta a los tramos que cruzan.
    Un tramo sin información nunca es accesible: sin datos ⇒ 'desconocido' (o 'probable' si es vereda)."""
    highway = como_lista(tags.get("highway"))
    wheelchair = como_lista(tags.get("wheelchair"))
    cruce = es_cruce(tags, cruce_extremos)
    if "steps" in highway:
        return "no", "escalera"
    if "no" in wheelchair:
        return "no", "wheelchair_no"
    if cruce and "raised" in kerb_extremos:
        return "no", "sin_rebaje"
    if any(w in ("yes", "limited") for w in wheelchair):
        return "si", None
    if cruce and len(kerb_extremos) == 2 and all(k in ("lowered", "flush") for k in kerb_extremos):
        return "si", None
    if "sidewalk" in como_lista(tags.get("footway")):
        return "probable", None
    return "desconocido", None


SIN_SEMAFORO = {"uncontrolled", "unmarked", "marked", "zebra", "no"}


def tipo_cruce_nodo(tags: dict) -> str | None:
    """Tipo de cruce para una persona ciega según las etiquetas del nodo; None si el nodo no es cruce ni semáforo.
    Un semáforo sin traffic_signals:sound=yes cuenta como sin sonido: casi nadie etiqueta el 'no'."""
    highway = como_lista(tags.get("highway"))
    crossing = como_lista(tags.get("crossing"))
    semaforo = "traffic_signals" in highway or "traffic_signals" in crossing or bool(como_lista(tags.get("traffic_signals")))
    if semaforo:
        return "sonoro" if "yes" in como_lista(tags.get("traffic_signals:sound")) else "semaforo_sin_sonido"
    if any(c in SIN_SEMAFORO for c in crossing):
        return "sin_semaforo"
    if "crossing" in highway or crossing:
        return "desconocido"
    return None


def escalera_sin_pasamanos(tags: dict) -> bool:
    """Escalera con handrail=no o sin dato de pasamanos."""
    if "steps" not in como_lista(tags.get("highway")):
        return False
    return "yes" not in como_lista(tags.get("handrail"))


def ruido_por_via(highway) -> float:
    valores = [RUIDO_VIA.get(_base(h), RUIDO_DEFECTO) for h in como_lista(highway)]
    return max(valores, default=RUIDO_DEFECTO)


def es_vehicular(highway) -> bool:
    return any(_base(h) in VIAS_VEHICULARES for h in como_lista(highway))


_INCLINE = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*%\s*$")


def parse_incline(valor) -> float | None:
    for v in como_lista(valor):
        m = _INCLINE.match(str(v))
        if m:
            return abs(float(m.group(1)))
    return None
