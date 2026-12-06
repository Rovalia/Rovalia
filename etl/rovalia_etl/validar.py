"""Chequeos antes de escribir en la base. Si algo falla, no se escribe nada."""
from __future__ import annotations

import geopandas as gpd
import networkx as nx
import pandas as pd

from .config import BBOX

MARGEN_BBOX = 0.01
DOMINIO_SILLA = {"si", "no", "desconocido"}


def componente_principal(nodos: gpd.GeoDataFrame, tramos: gpd.GeoDataFrame) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """Se queda con la componente conexa más grande: un origen pegado a una isla daría sin_ruta."""
    g = nx.Graph()
    g.add_nodes_from(nodos["id"])
    g.add_edges_from(zip(tramos["source"], tramos["target"]))
    if g.number_of_nodes() == 0:
        return nodos, tramos
    mayor = max(nx.connected_components(g), key=len)
    return (nodos[nodos["id"].isin(mayor)].copy(),
            tramos[tramos["source"].isin(mayor) & tramos["target"].isin(mayor)].copy())


def _fuera(gdf, bbox) -> int:
    if gdf is None or len(gdf) == 0:
        return 0
    min_lat, min_lon, max_lat, max_lon = bbox
    b = gdf.geometry.bounds
    m = MARGEN_BBOX
    return int(((b.minx < min_lon - m) | (b.maxx > max_lon + m) | (b.miny < min_lat - m) | (b.maxy > max_lat + m)).sum())


def validar(nodos, tramos, lugares, relaciones: pd.DataFrame, bbox=BBOX) -> list[str]:
    p: list[str] = []
    ids = set(nodos["id"])
    for c in ("source", "target"):
        n = int((~tramos[c].isin(ids)).sum())
        if n:
            p.append(f"tramos.{c}: {n} apuntan a nodos que no existen")
    if tramos["largo_m"].isna().any() or (tramos["largo_m"] < 0).any():
        p.append("tramos.largo_m: nulos o negativos")
    malos = (~tramos["accesible_silla"].isin(DOMINIO_SILLA)).sum()
    if malos:
        p.append(f"tramos.accesible_silla: {malos} fuera de {sorted(DOMINIO_SILLA)}")
    for c in ("ruido", "aglomeracion"):
        if tramos[c].isna().any():
            p.append(f"tramos.{c}: {int(tramos[c].isna().sum())} nulos")
        elif not tramos[c].between(0, 1).all():
            p.append(f"tramos.{c}: valores fuera de [0, 1]")
    for nombre, gdf in (("nodos", nodos), ("tramos", tramos), ("lugares", lugares)):
        n = _fuera(gdf, bbox)
        if n:
            p.append(f"{nombre}: {n} geometrías fuera del BBOX (+{MARGEN_BBOX}°)")
    if len(lugares):
        n = int(lugares["clave"].duplicated().sum())
        if n:
            p.append(f"lugares.clave: {n} duplicadas")
    if len(relaciones):
        a_nodo = relaciones[relaciones["destino_tipo"] == "nodo"]
        n = int((~a_nodo["destino_id"].isin(ids)).sum())
        if n:
            p.append(f"relaciones: {n} destino_id que no están en nodos")
    return p


def recortar_a_bbox(nodos: gpd.GeoDataFrame, tramos: gpd.GeoDataFrame, bbox=BBOX,
                    margen: float = MARGEN_BBOX) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """Quita los nodos fuera del área (p. ej. senderos de cerro de Las Condes) y los tramos que los tocan."""
    min_lat, min_lon, max_lat, max_lon = bbox
    x, y = nodos.geometry.x, nodos.geometry.y
    dentro = (x >= min_lon - margen) & (x <= max_lon + margen) & (y >= min_lat - margen) & (y <= max_lat + margen)
    ids = set(nodos.loc[dentro, "id"])
    t = tramos[tramos["source"].isin(ids) & tramos["target"].isin(ids)]
    t = t[~_fuera_mask(t, bbox, margen)]  # un tramo puede salir del área y volver
    return nodos[dentro].copy(), t.copy()


def _fuera_mask(gdf, bbox, margen):
    min_lat, min_lon, max_lat, max_lon = bbox
    b = gdf.geometry.bounds
    return (b.minx < min_lon - margen) | (b.maxx > max_lon + margen) | (b.miny < min_lat - margen) | (b.maxy > max_lat + margen)


def recortar_lugares(lugares: gpd.GeoDataFrame, bbox=BBOX, margen: float = MARGEN_BBOX) -> gpd.GeoDataFrame:
    """Quita los lugares fuera del área (p. ej. un parque de cerro): si no, validar bloquearía la carga."""
    if len(lugares) == 0:
        return lugares
    min_lat, min_lon, max_lat, max_lon = bbox
    x, y = lugares.geometry.x, lugares.geometry.y
    dentro = (x >= min_lon - margen) & (x <= max_lon + margen) & (y >= min_lat - margen) & (y <= max_lat + margen)
    return lugares[dentro].copy()
