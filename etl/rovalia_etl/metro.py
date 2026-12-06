"""Andenes de Metro desde Croma (Red Movilidad), guardados en etl/data/metro_andenes.json.

El archivo se arma una vez con las herramientas de Croma (red_movilidad_route por línea, para el orden y
el offset de cada andén, y red_movilidad_stops_search, para su estación y accesibilidad) y se versiona:
la carga no depende de Croma en cada corrida.
"""
from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
from shapely.geometry import Point

COLUMNAS_ANDEN = ["stop_id", "estacion", "nombre", "linea", "sentido", "orden", "offset_s", "accesible"]


def andenes_croma(path: Path) -> gpd.GeoDataFrame:
    datos = json.loads(Path(path).read_text("utf-8"))
    filas = [{c: a[c] for c in COLUMNAS_ANDEN} for a in datos]
    puntos = [Point(a["lon"], a["lat"]) for a in datos]
    return gpd.GeoDataFrame(filas, geometry=puntos, crs="EPSG:4326").rename_geometry("geom")


RADIO_ACCESO_M = 300  # un acceso más lejos que esto de toda estación de Metro no se asigna


def _texto(v):
    return None if v is None or (isinstance(v, float) and v != v) else str(v)


def accesos_metro(features: gpd.GeoDataFrame, paradas: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Accesos de Metro de OSM (railway=subway_entrance) como lugares 'acceso_metro'.
    Cada uno toma la estación de Metro de Croma más cercana (≤ 300 m): atributos.estacion es su stop_id."""
    from .config import CRS_METROS
    from .lugares import _vacio

    if features is None or len(features) == 0 or "railway" not in features.columns:
        return _vacio()
    f = features[features["railway"] == "subway_entrance"]
    es_metro = paradas["atributos"].map(lambda a: "metro" in (a.get("sistemas") or []))
    est = paradas[es_metro]
    if len(f) == 0 or len(est) == 0:
        return _vacio()
    puntos = f.geometry.to_crs(CRS_METROS).centroid
    e = gpd.GeoDataFrame({"estacion": [a["stop_id"] for a in est["atributos"]]},
                         geometry=est.geometry.to_crs(CRS_METROS).values, crs=CRS_METROS)
    j = gpd.sjoin_nearest(gpd.GeoDataFrame(geometry=puntos.values, crs=CRS_METROS), e,
                          how="left", max_distance=RADIO_ACCESO_M)
    j = j[~j.index.duplicated()]
    filas, geoms = [], []
    for (_, acc), estacion, punto in zip(f.iterrows(), j["estacion"], puntos.to_crs("EPSG:4326")):
        if _texto(estacion) is None:
            continue
        filas.append({"tipo": "acceso_metro", "nombre": _texto(acc.get("name")), "es_safepoint": False,
                      "atributos": {"estacion": estacion, "ref": _texto(acc.get("ref")),
                                    "wheelchair": _texto(acc.get("wheelchair")),
                                    "elevator": _texto(acc.get("elevator"))},
                      "fuente": "osm", "google_place_id": None})
        geoms.append(punto)
    if not filas:
        return _vacio()
    g = gpd.GeoDataFrame(filas, geometry=geoms, crs="EPSG:4326").rename_geometry("geom")
    g["geom_original"] = gpd.GeoSeries(geoms, crs="EPSG:4326")
    return g
