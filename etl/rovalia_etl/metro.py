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
