"""Ascensores de Metro desde metro.cl (js/estaciones.php): los accesos de tipo 'D' son ascensores."""
from __future__ import annotations

import logging
import re
from pathlib import Path

import geopandas as gpd
import requests
from shapely.geometry import Point

from .fuentes import SinCache
from .lugares import _vacio

log = logging.getLogger(__name__)

URL_ACCESOS = "https://www.metro.cl/js/estaciones.php?estacion={codigo}"
USER_AGENT = "Mozilla/5.0 (compatible; RovaliaBot/0.1)"

_ARREGLO = re.compile(r"var\s+accesos\s*=\s*\[(.*?)\]\s*;", re.S)
_ACCESO = re.compile(r"\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*'([^']*)'\s*,\s*\"([^\"]*)\"\s*\]")


def parsear_accesos(js: str) -> list[dict]:
    """[lat, lon, 'tipo', "nombre"] del arreglo `var accesos = [...]`. Sin arreglo → lista vacía."""
    m = _ARREGLO.search(js)
    if not m:
        return []
    return [{"lat": float(a), "lon": float(o), "tipo": t, "nombre": n} for a, o, t, n in _ACCESO.findall(m.group(1))]


def codigos_metro(stop_id: str) -> list[str]:
    """Croma junta los códigos de una estación de combinación con '-': 'TB-TOB' → ['TB', 'TOB']."""
    return [c for c in stop_id.split("-") if c]


def _js(codigo: str, cache_dir: Path, sin_red: bool) -> str:
    archivo = Path(cache_dir) / "metro" / f"{codigo}.js"
    if archivo.exists():
        return archivo.read_text("utf-8")
    if sin_red:
        raise SinCache(f"Falta {archivo}; corre una vez con red para llenar la caché.")
    r = requests.get(URL_ACCESOS.format(codigo=codigo), headers={"User-Agent": USER_AGENT}, timeout=30)
    r.raise_for_status()
    archivo.parent.mkdir(parents=True, exist_ok=True)
    archivo.write_text(r.text, "utf-8")
    return r.text


def ascensores_metro(paradas: gpd.GeoDataFrame, cache_dir: Path, sin_red: bool) -> gpd.GeoDataFrame:
    """Un lugar tipo ascensor por acceso 'D' de cada estación de Metro (paradas de Croma).

    La clave usa las coordenadas redondeadas a 5 decimales (no el orden del arreglo, que Metro puede cambiar);
    los códigos de una misma estación de combinación suelen devolver los mismos accesos: se deduplican.
    """
    metro = paradas[paradas["fuente"] == "croma_red_movilidad"] if len(paradas) else paradas
    filas, puntos, vistas = [], [], set()
    for _, p in metro.iterrows():
        stop_id = p["atributos"]["stop_id"]
        for codigo in codigos_metro(stop_id):
            for a in parsear_accesos(_js(codigo, cache_dir, sin_red)):
                if a["tipo"] != "D":
                    continue
                clave = f"metro:{stop_id}:asc:{a['lat']:.5f},{a['lon']:.5f}"
                if clave in vistas:
                    continue
                vistas.add(clave)
                filas.append({"clave": clave, "tipo": "ascensor", "nombre": a["nombre"] or f"Ascensor {p['nombre']}",
                              "es_safepoint": False,
                              "atributos": {"estacion": stop_id, "nombre_estacion": p["nombre"]},
                              "fuente": "metro.cl", "google_place_id": None})
                puntos.append(Point(a["lon"], a["lat"]))
    if not filas:
        return _vacio()
    g = gpd.GeoDataFrame(filas, geometry=puntos, crs="EPSG:4326").rename_geometry("geom")
    g["geom_original"] = gpd.GeoSeries(puntos, crs="EPSG:4326")
    return g
