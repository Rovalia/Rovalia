"""Relaciones del grafo de conocimiento. Por ahora una: lugar —cerca_de→ nodo."""
from __future__ import annotations

import geopandas as gpd
import pandas as pd

from .config import CRS_METROS

COLUMNAS = ["origen_id", "destino_tipo", "destino_id", "tipo", "atributos"]


def cerca_de(lugares: gpd.GeoDataFrame, nodos: gpd.GeoDataFrame, radio_m: float = 75) -> pd.DataFrame:
    """Cada lugar con cada nodo a ≤ radio_m, medido desde la geometría original del lugar
    (el borde de un parque, no su centroide)."""
    if len(lugares) == 0 or len(nodos) == 0:
        return pd.DataFrame(columns=COLUMNAS)
    orig = gpd.GeoSeries(lugares["geom_original"].values, crs="EPSG:4326").to_crs(CRS_METROS)
    zona = gpd.GeoDataFrame({"origen_id": lugares["id"].values}, geometry=orig.buffer(radio_m).values, crs=CRS_METROS)
    n = gpd.GeoDataFrame({"destino_id": nodos["id"].values}, geometry=nodos.to_crs(CRS_METROS).geometry.values,
                         crs=CRS_METROS)
    j = gpd.sjoin(zona, n, predicate="intersects", how="inner")
    if len(j) == 0:
        return pd.DataFrame(columns=COLUMNAS)
    pos = j.index.to_numpy()
    dist = orig.iloc[pos].reset_index(drop=True).distance(
        n.geometry.iloc[j["index_right"].to_numpy()].reset_index(drop=True))
    r = pd.DataFrame({
        "origen_id": j["origen_id"].to_numpy(),
        "destino_tipo": "nodo",
        "destino_id": j["destino_id"].to_numpy(),
        "tipo": "cerca_de",
        "atributos": [{"distancia_m": int(round(d))} for d in dist],
    })
    return r[[d <= radio_m for d in dist]].reset_index(drop=True)


def acceso_de(lugares) -> pd.DataFrame:
    """acceso_metro —acceso_de→ su estación (el lugar 'parada' de Croma con ese stop_id)."""
    estacion = {a.get("stop_id"): i for i, t, a in zip(lugares["id"], lugares["tipo"], lugares["atributos"])
                if t == "parada" and a.get("stop_id")}
    filas = [{"origen_id": i, "destino_tipo": "lugar", "destino_id": estacion[a["estacion"]],
              "tipo": "acceso_de", "atributos": {}}
             for i, t, a in zip(lugares["id"], lugares["tipo"], lugares["atributos"])
             if t == "acceso_metro" and a.get("estacion") in estacion]
    return pd.DataFrame(filas, columns=COLUMNAS)
