"""Índice de desvío (spec §7.5) para la vista de quien planifica.

python -m rovalia_etl.desvio [--semilla N] [--bbox MIN_LAT MIN_LON MAX_LAT MAX_LON]

Corre después de la carga, sin recargar el grafo:
  1. grilla de celdas de ~300 m sobre el área;
  2. por celda, 10 pares al azar: origen en un nodo de la celda, destino en un nodo a 300–1.500 m;
  3. para cada par, ruta(silla) y ruta(normal);
  4. por celda: mediana de la razón de largos silla/normal, % de pares sin ruta silla, % de tramos
     'desconocido' recorridos (en la ruta normal: el recorrido natural, no el que silla eligió para
     esquivarlos) y número de pares.
La semilla es fija: dos corridas sobre la misma carga dan las mismas celdas.
"""
from __future__ import annotations

import argparse
import os
import random
import statistics
import sys
import time
from pathlib import Path

import numpy as np
import psycopg
from pyproj import Transformer
from shapely.geometry import Point, box
from shapely.ops import transform

from .config import BBOX, CRS_METROS

CELDA_M = 300
PARES_POR_CELDA = 10
DIST_MIN_M, DIST_MAX_M = 300, 1500
SEMILLA = 2026

_A_METROS = Transformer.from_crs("EPSG:4326", CRS_METROS, always_xy=True)
_A_GRADOS = Transformer.from_crs(CRS_METROS, "EPSG:4326", always_xy=True)


def _nodos(conn, bbox, margen_m):
    min_lat, min_lon, max_lat, max_lon = bbox
    margen = margen_m / 90_000  # grados, holgado
    filas = conn.execute(
        "select id, ST_X(geom), ST_Y(geom) from nodos "
        "where geom && ST_MakeEnvelope(%s,%s,%s,%s,4326) order by id",
        (min_lon - margen, min_lat - margen, max_lon + margen, max_lat + margen)).fetchall()
    ids = np.array([f[0] for f in filas], dtype=np.int64)
    lon = np.array([f[1] for f in filas])
    lat = np.array([f[2] for f in filas])
    x, y = _A_METROS.transform(lon, lat)
    return ids, lat, lon, np.asarray(x), np.asarray(y)


def _ruta(conn, o, d, perfil):
    return conn.execute("select ruta(%s,%s,%s,%s,%s)", (o[0], o[1], d[0], d[1], perfil)).fetchone()[0]


def calcular_desvio(conn: psycopg.Connection, bbox=BBOX, semilla: int = SEMILLA, comunas=None,
                    celda_m: float = CELDA_M, pares_por_celda: int = PARES_POR_CELDA) -> dict:
    """Calcula las celdas del recuadro y las reemplaza en desvio_celdas, dentro de la transacción en curso
    (no hace commit). comunas: GeoDataFrame opcional con columna 'nombre' para rotular cada celda."""
    inicio = time.perf_counter()
    rnd = random.Random(semilla)
    ids, lat, lon, x, y = _nodos(conn, bbox, DIST_MAX_M)
    min_lat, min_lon, max_lat, max_lon = bbox
    x0, y0 = _A_METROS.transform(min_lon, min_lat)
    x1, y1 = _A_METROS.transform(max_lon, max_lat)
    nx_, ny_ = max(1, int(np.ceil((x1 - x0) / celda_m))), max(1, int(np.ceil((y1 - y0) / celda_m)))

    celdas, pares, rutas = [], [], 0
    for i in range(nx_):
        for j in range(ny_):
            cx0, cy0 = x0 + i * celda_m, y0 + j * celda_m
            en_celda = np.flatnonzero((x >= cx0) & (x < cx0 + celda_m) & (y >= cy0) & (y < cy0 + celda_m))
            if len(en_celda) == 0:
                continue
            razones, sin_ruta, desconocidos, recorridos, n = [], 0, 0, 0, 0
            for _ in range(pares_por_celda):
                o = int(rnd.choice(list(en_celda)))
                dist = np.hypot(x - x[o], y - y[o])
                candidatos = np.flatnonzero((dist >= DIST_MIN_M) & (dist <= DIST_MAX_M))
                if len(candidatos) == 0:
                    continue
                d = int(rnd.choice(list(candidatos)))
                normal = _ruta(conn, (lat[o], lon[o]), (lat[d], lon[d]), "normal")
                silla = _ruta(conn, (lat[o], lon[o]), (lat[d], lon[d]), "silla")
                rutas += 2
                if "error" in normal:
                    continue
                n += 1
                pares.append({"celda": (i, j), "origen": int(ids[o]), "destino": int(ids[d])})
                desconocidos += normal["tramos_desconocidos"]
                recorridos += len(normal["geojson"]["features"])
                if "error" in silla:
                    sin_ruta += 1
                elif normal["largo_m"] > 0:
                    razones.append(silla["largo_m"] / normal["largo_m"])
            if n == 0:
                continue
            poligono = transform(_A_GRADOS.transform, box(cx0, cy0, cx0 + celda_m, cy0 + celda_m))
            celdas.append({
                "geom": poligono.wkt,
                "comuna": _comuna(comunas, poligono.centroid),
                "razon_mediana": statistics.median(razones) if razones else None,
                "pct_sin_ruta": 100 * sin_ruta / n,
                "pct_desconocido": 100 * desconocidos / recorridos if recorridos else None,
                "n_pares": n,
            })

    conn.execute("delete from desvio_celdas where geom && ST_MakeEnvelope(%s,%s,%s,%s,4326)",
                 (min_lon, min_lat, max_lon, max_lat))
    for c in celdas:
        conn.execute(
            "insert into desvio_celdas(geom,comuna,razon_mediana,pct_sin_ruta,pct_desconocido,n_pares) "
            "values (ST_GeomFromText(%s,4326),%s,%s,%s,%s,%s)",
            (c["geom"], c["comuna"], c["razon_mediana"], c["pct_sin_ruta"], c["pct_desconocido"], c["n_pares"]))
    return {"celdas": celdas, "pares": pares, "rutas": rutas, "segundos": time.perf_counter() - inicio}


def _comuna(comunas, punto: Point):
    if comunas is None or len(comunas) == 0:
        return None
    dentro = comunas[comunas.geometry.contains(punto)]
    return str(dentro.iloc[0]["nombre"]) if len(dentro) else None


def _comunas_osm():
    """Polígonos de las comunas desde OSM (Nominatim), con caché en etl/cache."""
    import geopandas as gpd
    import osmnx as ox

    from .config import CACHE_DIR, COMUNAS
    archivo = Path(CACHE_DIR) / "comunas.parquet"
    if archivo.exists():
        return gpd.read_parquet(archivo)
    g = ox.geocode_to_gdf([f"{c}, Santiago, Chile" for c in COMUNAS])[["geometry"]]
    g["nombre"] = COMUNAS
    archivo.parent.mkdir(parents=True, exist_ok=True)
    g.to_parquet(archivo)
    return g


def main(argv=None) -> int:
    from dotenv import load_dotenv

    ap = argparse.ArgumentParser(prog="rovalia_etl.desvio")
    ap.add_argument("--semilla", type=int, default=SEMILLA)
    ap.add_argument("--bbox", type=float, nargs=4, default=None, metavar=("MIN_LAT", "MIN_LON", "MAX_LAT", "MAX_LON"),
                    help="calcular solo este recuadro (por defecto, toda el área)")
    args = ap.parse_args(argv)
    load_dotenv(Path(__file__).parents[1] / ".env")
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("ERROR: falta DATABASE_URL en etl/.env", file=sys.stderr)
        return 1
    try:
        comunas = _comunas_osm()
    except Exception as e:  # sin red: las celdas quedan sin comuna, el índice sirve igual
        print(f"Aviso: sin polígonos de comunas ({str(e)[:120]})", file=sys.stderr)
        comunas = None
    with psycopg.connect(url, autocommit=False) as conn:
        r = calcular_desvio(conn, bbox=tuple(args.bbox) if args.bbox else BBOX, semilla=args.semilla, comunas=comunas)
        conn.commit()
    print(f"Celdas {len(r['celdas'])} · pares {len(r['pares'])} · rutas calculadas {r['rutas']} "
          f"· {r['segundos']:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
