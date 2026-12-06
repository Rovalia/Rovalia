"""Lugares del grafo de conocimiento: OSM (bancas, baños, safepoints, paradas de bus) y estaciones de Croma."""
from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import Point

from .config import CRS_METROS

# (columna OSM, valores) → (tipo, es_safepoint). El orden decide si un feature calza en dos.
TIPOS_OSM = [
    ("amenity", {"library"}, "biblioteca", True),
    ("leisure", {"park", "garden"}, "parque", True),
    ("amenity", {"bench"}, "banca", False),
    ("amenity", {"toilets"}, "bano", False),
    ("amenity", {"place_of_worship"}, "templo", True),
    ("highway", {"bus_stop"}, "parada", False),
]
TAGS_OSM = {"amenity": ["library", "bench", "toilets", "place_of_worship"],
            "leisure": ["park", "garden"], "highway": ["bus_stop"]}
COLUMNAS = ["clave", "tipo", "nombre", "es_safepoint", "atributos", "fuente", "google_place_id"]
SILLA_OSM = {"yes": "accessible", "limited": "accessible", "no": "not_accessible"}


def _vacio() -> gpd.GeoDataFrame:
    g = gpd.GeoDataFrame({c: [] for c in COLUMNAS}, geometry=gpd.GeoSeries([], crs="EPSG:4326"), crs="EPSG:4326")
    g = g.rename_geometry("geom")
    g["geom_original"] = gpd.GeoSeries([], crs="EPSG:4326")
    return g


def _texto(v):
    return None if v is None or (isinstance(v, float) and v != v) else str(v)


# Textos libres de OSM que lee el clasificador (línea C). La clave es el tag tal cual; si no viene, no va.
TEXTOS_OSM = ["description", "wheelchair:description"]


def _textos_osm(f) -> dict:
    return {t: v for t in TEXTOS_OSM if (v := _texto(f.get(t))) is not None}


def lugares_osm(features: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    if features is None or len(features) == 0:
        return _vacio()
    filas, geoms = [], []
    for _, f in features.iterrows():
        for col, valores, tipo, safe in TIPOS_OSM:
            if _texto(f.get(col)) in valores:
                atributos = {}
                if tipo == "parada":
                    atributos["wheelchair_boarding"] = SILLA_OSM.get(_texto(f.get("wheelchair")), "unknown")
                atributos.update(_textos_osm(f))
                # Clave estable entre cargas: no depende del tipo ni del nombre, solo del objeto OSM.
                filas.append({"clave": f"osm:{f['element']}/{int(f['id'])}", "tipo": tipo,
                              "nombre": _texto(f.get("name")), "es_safepoint": safe,
                              "atributos": atributos, "fuente": "osm", "google_place_id": None})
                geoms.append(f.geometry)
                break
    return _a_gdf(filas, geoms, features.crs)


def _a_gdf(filas: list[dict], geoms: list, crs) -> gpd.GeoDataFrame:
    """Filas + geometrías OSM → lugares con geom = centroide y geom_original = la forma OSM."""
    if not filas:
        return _vacio()
    original = gpd.GeoSeries(geoms, crs=crs).to_crs("EPSG:4326")
    puntos = original.to_crs(CRS_METROS).centroid.to_crs("EPSG:4326")
    g = gpd.GeoDataFrame(filas, geometry=puntos.values, crs="EPSG:4326").rename_geometry("geom")
    g["geom_original"] = gpd.GeoSeries(original.values, crs="EPSG:4326")
    return g


# Tag OSM → clave en atributos de un comercio. Si el tag no viene, la clave no aparece (no se inventa).
ATRIBUTOS_COMERCIO = [("wheelchair", "wheelchair"), ("toilets:wheelchair", "toilets_wheelchair"),
                      ("brand", "brand")]


def lugares_comercio(pois: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Comercios OSM (shop=* y las amenity de AMENITY_POIS, ya filtrados en main) como lugares tipo comercio."""
    if pois is None or len(pois) == 0:
        return _vacio()
    filas, geoms = [], []
    for _, f in pois.iterrows():
        shop, amenity = _texto(f.get("shop")), _texto(f.get("amenity"))
        categoria = amenity or (f"shop:{shop}" if shop else None)
        if categoria is None:
            continue
        atributos = {"categoria": categoria}
        for tag, clave in ATRIBUTOS_COMERCIO:
            v = _texto(f.get(tag))
            if v is not None:
                atributos[clave] = v
        atributos.update(_textos_osm(f))
        filas.append({"clave": f"osm:{f['element']}/{int(f['id'])}", "tipo": "comercio",
                      "nombre": _texto(f.get("name")), "es_safepoint": False,
                      "atributos": atributos, "fuente": "osm", "google_place_id": None})
        geoms.append(f.geometry)
    return _a_gdf(filas, geoms, pois.crs)


def paradas_croma(path: Path) -> gpd.GeoDataFrame:
    datos = json.loads(Path(path).read_text("utf-8"))
    filas = [{
        "clave": f"metro:{p['stop_id']}", "tipo": "parada", "nombre": p["name"], "es_safepoint": False,
        "atributos": {"stop_id": p["stop_id"],
                      "wheelchair_boarding": p.get("wheelchair_boarding") or "unknown",
                      "lineas": p.get("route_codes", []), "sistemas": p.get("systems", [])},
        "fuente": "croma_red_movilidad", "google_place_id": None,
    } for p in datos]
    puntos = [Point(p["longitude"], p["latitude"]) for p in datos]
    g = gpd.GeoDataFrame(filas, geometry=puntos, crs="EPSG:4326").rename_geometry("geom")
    g["geom_original"] = gpd.GeoSeries(puntos, crs="EPSG:4326")
    return g


def unir_lugares(*gdfs: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    partes = [g for g in gdfs if g is not None and len(g)]
    if not partes:
        u = _vacio()
    else:
        u = gpd.GeoDataFrame(pd.concat(partes, ignore_index=True), geometry="geom", crs="EPSG:4326")
        u["geom_original"] = gpd.GeoSeries(u["geom_original"].values, crs="EPSG:4326")
    u.insert(0, "id", range(1, len(u) + 1))
    return u


def marcar_banca_cerca(tramos: gpd.GeoDataFrame, lugares: gpd.GeoDataFrame, radio_m: float = 75) -> gpd.GeoDataFrame:
    t = tramos.copy()
    t["banca_cerca"] = False
    bancas = lugares[lugares["tipo"] == "banca"] if len(lugares) else lugares
    if len(bancas) == 0:
        return t
    b = gpd.GeoDataFrame(geometry=gpd.GeoSeries(bancas["geom_original"].values, crs="EPSG:4326").to_crs(CRS_METROS))
    zona = gpd.GeoDataFrame(geometry=t.to_crs(CRS_METROS).geometry.buffer(radio_m), index=t.index)
    j = gpd.sjoin(zona, b, predicate="intersects", how="inner")
    t.loc[j.index.unique(), "banca_cerca"] = True
    t["banca_cerca"] = t["banca_cerca"].astype(bool)
    return t
