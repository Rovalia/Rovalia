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


def accesibilidad_silla(tags: dict, kerb_extremos: list[str | None]) -> tuple[str, str | None]:
    """Un tramo sin información nunca es accesible: sin datos ⇒ 'desconocido'."""
    highway = como_lista(tags.get("highway"))
    wheelchair = como_lista(tags.get("wheelchair"))
    if "steps" in highway:
        return "no", "escalera"
    if "no" in wheelchair:
        return "no", "wheelchair_no"
    if "raised" in kerb_extremos:
        return "no", "sin_rebaje"
    if any(w in ("yes", "limited") for w in wheelchair):
        return "si", None
    if len(kerb_extremos) == 2 and all(k in ("lowered", "flush") for k in kerb_extremos):
        return "si", None
    return "desconocido", None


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
