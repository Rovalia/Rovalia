"""Lugares curados (etl/data/lugares_curados.json): protocolo, accesibilidad, fuente y estado de verificación.

Entrada de lugar: {"clave", "nombre", "lat"?, "lon"?, "tipo"?, "protocolo"?, "accesibilidad"?,
                   "contacto"? ({"telefono"?, "direccion"?}), "pendiente"? (lo que falta confirmar),
                   "fuente_url", "estado", "verificado_en"}
  - clave existente (p. ej. "osm:way/207738085") → se fusiona en ese lugar.
  - clave "curado:<slug>" con lat/lon → lugar nuevo (fuente "curado", tipo por defecto "safepoint").
Entrada de regla: {"regla": "brand", "brand", "protocolo", "fuente_url", "estado", "verificado_en"}
  → se aplica a todos los lugares con atributos.brand == brand. Las entradas por local la sobrescriben.

Lo que se carga desde una fuente pública va con estado "fuente_publica" y verificado_en null; solo el equipo
lo pasa a "verificado" con fecha. Un dato que la fuente no da queda null: no se inventa.
"""
from __future__ import annotations

import json
import logging
import re
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import Point

log = logging.getLogger(__name__)

ESTADOS = {"fuente_publica", "verificado"}
CONTACTO = {"telefono", "direccion"}
_FECHA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def cargar_curados(path: Path) -> list[dict]:
    return json.loads(Path(path).read_text("utf-8"))


def _nombre(e: dict) -> str:
    return e.get("clave") or f"regla brand {e.get('brand')}"


def validar_curados(curados: list[dict]) -> None:
    """ValueError con la clave (o la marca) de la primera entrada inválida."""
    for e in curados:
        n = _nombre(e)
        if not e.get("fuente_url"):
            raise ValueError(f"{n}: falta fuente_url")
        if e.get("estado") not in ESTADOS:
            raise ValueError(f"{n}: estado {e.get('estado')!r} fuera de {sorted(ESTADOS)}")
        v = e.get("verificado_en")
        if e["estado"] == "verificado" and not v:
            raise ValueError(f"{n}: estado verificado sin verificado_en")
        if v is not None and not (isinstance(v, str) and _FECHA.match(v)):
            raise ValueError(f"{n}: verificado_en {v!r} no es YYYY-MM-DD")
        if "regla" in e:
            if e["regla"] != "brand" or not e.get("brand"):
                raise ValueError(f"{n}: regla desconocida o sin brand")
            continue
        if not e.get("clave") or not e.get("nombre"):
            raise ValueError(f"{n}: falta clave o nombre")
        if e["clave"].startswith("curado:") and (e.get("lat") is None or e.get("lon") is None):
            raise ValueError(f"{n}: lugar curado nuevo sin lat/lon")
        c = e.get("contacto")
        if c is not None and (not isinstance(c, dict) or not c or set(c) - CONTACTO
                              or not all(isinstance(v, str) and v for v in c.values())):
            raise ValueError(f"{n}: contacto debe tener solo {sorted(CONTACTO)} con texto")
        if "pendiente" in e and not (isinstance(e["pendiente"], str) and e["pendiente"].strip()):
            raise ValueError(f"{n}: pendiente vacío")


def _con_protocolo(protocolo: dict | None) -> bool:
    p = protocolo or {}
    return bool(p.get("sala_calma") or p.get("personal_capacitado") or p.get("hora_silenciosa"))


def _fusionar(atributos: dict, e: dict) -> dict:
    a = dict(atributos) if isinstance(atributos, dict) else {}
    if "protocolo" in e:
        a["protocolo"] = e["protocolo"]
    for campo in ("accesibilidad", "contacto", "pendiente"):
        if campo in e:
            a[campo] = e[campo]
    a.update(fuente_url=e["fuente_url"], estado=e["estado"], verificado_en=e.get("verificado_en"))
    return a


def aplicar_curados(lugares: gpd.GeoDataFrame, curados: list[dict]) -> gpd.GeoDataFrame:
    validar_curados(curados)
    g = lugares.copy()
    g["atributos"] = g["atributos"].map(lambda a: dict(a) if isinstance(a, dict) else {})
    reglas = [e for e in curados if "regla" in e]
    locales = [e for e in curados if "regla" not in e]

    def aplicar(mask, e):
        g.loc[mask, "atributos"] = g.loc[mask, "atributos"].map(lambda a: _fusionar(a, e))
        if _con_protocolo(e.get("protocolo")):
            g.loc[mask, "es_safepoint"] = True

    for e in reglas:
        mask = g["atributos"].map(lambda a: a.get("brand") == e["brand"])
        if not mask.any():
            log.warning("Regla brand %s: sin locales en el área", e["brand"])
        aplicar(mask, e)

    nuevos = []
    for e in locales:
        mask = g["clave"] == e["clave"]
        if mask.any():
            aplicar(mask, e)
            g.loc[mask & g["nombre"].isna(), "nombre"] = e["nombre"]
        elif e["clave"].startswith("curado:"):
            nuevos.append(e)
        else:
            log.warning("Curado %s: la clave no está en los lugares de esta carga; se omite", e["clave"])

    if nuevos:
        puntos = [Point(e["lon"], e["lat"]) for e in nuevos]
        n = gpd.GeoDataFrame([{
            "clave": e["clave"], "tipo": e.get("tipo") or "safepoint", "nombre": e["nombre"],
            "es_safepoint": _con_protocolo(e.get("protocolo")), "atributos": _fusionar({}, e),
            "fuente": "curado", "google_place_id": None} for e in nuevos],
            geometry=puntos, crs="EPSG:4326").rename_geometry("geom")
        n["geom_original"] = gpd.GeoSeries(puntos, crs="EPSG:4326")
        g = gpd.GeoDataFrame(pd.concat([g, n], ignore_index=True), geometry="geom", crs="EPSG:4326")
        g["geom_original"] = gpd.GeoSeries(g["geom_original"].values, crs="EPSG:4326")
    g["es_safepoint"] = g["es_safepoint"].astype(bool)
    g["id"] = range(1, len(g) + 1)
    return g


def resumen_curados(lugares: gpd.GeoDataFrame) -> tuple[int, int]:
    """(lugares con datos curados, de ellos verificados)."""
    estados = [a.get("estado") for a in lugares["atributos"] if isinstance(a, dict)]
    return sum(e in ESTADOS for e in estados), sum(e == "verificado" for e in estados)
