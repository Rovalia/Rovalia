"""Ingesta con caché: la primera corrida descarga a cache_dir, las siguientes no tocan la red."""
from __future__ import annotations

import logging
import urllib.request
from pathlib import Path

import geopandas as gpd
import networkx as nx
import osmnx as ox

from .config import BBOX

log = logging.getLogger(__name__)

# Deben estar puestas antes de cualquier descarga.
ETIQUETAS_NODO = ["kerb", "crossing", "traffic_signals", "traffic_signals:sound",
                  "traffic_signals:vibration", "button_operated", "tactile_paving"]
for _t in ["footway", "wheelchair", "incline", "surface",
           "sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right", "handrail"]:
    if _t not in ox.settings.useful_tags_way:
        ox.settings.useful_tags_way = list(ox.settings.useful_tags_way) + [_t]
for _t in ETIQUETAS_NODO:
    if _t not in ox.settings.useful_tags_node:
        ox.settings.useful_tags_node = list(ox.settings.useful_tags_node) + [_t]

# Si el servidor principal falla, se prueban estos en orden (Overpass se cae seguido).
OVERPASS_ALTERNATIVOS = [
    "https://overpass.private.coffee/api",
    "https://maps.mail.ru/osm/tools/overpass/api",
    "https://overpass.kumi.systems/api",
]
DEM_URL = (
    "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S34_00_W071_00_DEM/"
    "Copernicus_DSM_COG_10_S34_00_W071_00_DEM.tif"
)


class SinCache(RuntimeError):
    """Falta un archivo en la caché y se pidió correr sin red."""


def _lugares(comunas: list[str]) -> list[str]:
    return [f"{c}, Santiago, Chile" for c in comunas]


def _con_reintento(fn):
    original = ox.settings.overpass_url
    servidores = [original] + [u for u in OVERPASS_ALTERNATIVOS if u != original]
    try:
        for i, url in enumerate(servidores):
            ox.settings.overpass_url = url
            try:
                return fn()
            except Exception as e:
                if i == len(servidores) - 1:
                    raise
                log.warning("Overpass %s falló (%s); pruebo %s", url, str(e)[:200], servidores[i + 1])
    finally:
        ox.settings.overpass_url = original


def red_osm(comunas: list[str], cache_dir: Path, sin_red: bool = False) -> nx.MultiDiGraph:
    archivo = Path(cache_dir) / "red_walk.graphml"
    if archivo.exists():
        return ox.load_graphml(archivo)
    if sin_red:
        raise SinCache(f"Falta {archivo}; corre una vez con red para llenar la caché.")
    g = _con_reintento(lambda: ox.graph_from_place(_lugares(comunas), network_type="walk", simplify=False))
    # simplify=True borraría los nodos intermedios con kerb; los conservamos.
    g = ox.simplify_graph(g, node_attrs_include=ETIQUETAS_NODO)
    archivo.parent.mkdir(parents=True, exist_ok=True)
    ox.save_graphml(g, archivo)
    return g


def features_osm(comunas: list[str], tags: dict, nombre: str, cache_dir: Path,
                 sin_red: bool = False) -> gpd.GeoDataFrame:
    archivo = Path(cache_dir) / f"{nombre}.parquet"
    if archivo.exists():
        return gpd.read_parquet(archivo)
    if sin_red:
        raise SinCache(f"Falta {archivo}; corre una vez con red para llenar la caché.")
    gdf = _con_reintento(lambda: ox.features_from_place(_lugares(comunas), tags))
    gdf = gdf.reset_index()
    # Parquet no acepta columnas de tipo mixto (listas, dicts): todo lo que no es geometría, a texto.
    for col in gdf.columns:
        if col != "geometry" and gdf[col].dtype == object:
            gdf[col] = gdf[col].map(lambda v: None if v is None or v != v else str(v))
    archivo.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_parquet(archivo)
    return gdf


def dem(cache_dir: Path, sin_red: bool = False) -> Path | None:
    archivo = Path(cache_dir) / "dem_s34_w071.tif"
    if not archivo.exists():
        if sin_red:
            return None
        try:
            archivo.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(DEM_URL, archivo)
        except Exception as e:
            log.warning("No se pudo bajar el DEM (%s); la pendiente sale de incline", e)
            archivo.unlink(missing_ok=True)
            return None
    return archivo if _cubre_bbox(archivo) else None


def _cubre_bbox(archivo: Path) -> bool:
    import rasterio

    try:
        with rasterio.open(archivo) as r:
            b = r.bounds
    except Exception:
        return False
    min_lat, min_lon, max_lat, max_lon = BBOX
    return b.left <= min_lon and b.right >= max_lon and b.bottom <= min_lat and b.top >= max_lat
