"""Grafo OSMnx → GeoDataFrames de nodos y tramos con sus atributos."""
from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import networkx as nx
import osmnx as ox
import pandas as pd

from .atributos import (CLAVES_SIDEWALK, RUIDO_DEFECTO, accesibilidad_silla, como_lista,
                        eje_con_vereda_aparte, es_vehicular, parse_incline, ruido_por_via)
from .config import CRS_METROS

LARGO_MIN_DEM_M = 30   # en tramos más cortos el DEM de 30 m da pendientes falsas
TOPE_PENDIENTE = 25.0
RADIO_VIA_M = 20
RADIO_POIS_M = 50
RADIO_METRO_M = 150


def agregar_pendiente(g: nx.MultiDiGraph, dem_path: Path | None) -> nx.MultiDiGraph:
    if dem_path is not None:
        g = ox.elevation.add_node_elevations_raster(g, str(dem_path), cpus=1)
        g = ox.elevation.add_edge_grades(g, add_absolute=True)
    for _, _, d in g.edges(data=True):
        grade = d.get("grade_abs")
        if dem_path is not None and grade is not None and grade == grade and float(d.get("length", 0)) >= LARGO_MIN_DEM_M:
            d["pendiente_pct"] = min(float(grade) * 100, TOPE_PENDIENTE)
        else:
            d["pendiente_pct"] = parse_incline(d.get("incline"))
    return g


def _primero(v):
    l = como_lista(v)
    return l[0] if l else None


def red_a_gdfs(g: nx.MultiDiGraph) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    gu = ox.convert.to_undirected(g)
    n, e = ox.convert.graph_to_gdfs(gu, nodes=True, edges=True, fill_edge_geometry=True)

    def col(df, c):
        return df[c] if c in df.columns else pd.Series([None] * len(df), index=df.index)

    nodos = gpd.GeoDataFrame({
        "id": n.index.astype("int64"),
        "kerb": col(n, "kerb").map(_primero).values,
        "semaforo_sonoro": (col(n, "traffic_signals:sound").map(_primero) == "yes").values,
        "tactil": (col(n, "tactile_paving").map(_primero) == "yes").values,
        # highway=crossing o cualquier etiqueta crossing=*: el nodo es un cruce (spec §7.4.1).
        "cruce": ((col(n, "highway").map(lambda v: "crossing" in como_lista(v)))
                  | col(n, "crossing").map(lambda v: len(como_lista(v)) > 0)).values,
    }, geometry=n.geometry.values, crs=n.crs).rename_geometry("geom")

    e = e.reset_index()
    tramos = gpd.GeoDataFrame({
        "id": range(1, len(e) + 1),
        "source": e["u"].astype("int64").values,
        "target": e["v"].astype("int64").values,
        "largo_m": e["length"].astype(float).values,
        "osm_id": col(e, "osmid").map(_primero).values,
        "highway": col(e, "highway").values,
        "footway": col(e, "footway").values,
        "wheelchair": col(e, "wheelchair").values,
        "incline": col(e, "incline").values,
        "pendiente_pct": col(e, "pendiente_pct").values,
        **{c: col(e, c).values for c in CLAVES_SIDEWALK},
    }, geometry=e.geometry.values, crs=e.crs).rename_geometry("geom")
    return nodos, tramos


def _cuenta_cerca(tramos_m: gpd.GeoDataFrame, puntos: gpd.GeoDataFrame, radio: float) -> pd.Series:
    if puntos is None or len(puntos) == 0:
        return pd.Series(0, index=tramos_m.index)
    p = gpd.GeoDataFrame(geometry=puntos.to_crs(CRS_METROS).geometry.representative_point())
    zona = gpd.GeoDataFrame(geometry=tramos_m.geometry.buffer(radio), index=tramos_m.index)
    j = gpd.sjoin(zona, p, predicate="intersects", how="inner")
    return j.groupby(level=0).size().reindex(tramos_m.index, fill_value=0)


def calcular_atributos(nodos: gpd.GeoDataFrame, tramos: gpd.GeoDataFrame,
                       pois: gpd.GeoDataFrame, metro: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    t = tramos.copy()
    kerb = dict(zip(nodos["id"], nodos["kerb"]))
    cruce = dict(zip(nodos["id"], nodos["cruce"])) if "cruce" in nodos.columns else {}

    def etiquetas(fila) -> dict:
        claves = ("highway", "footway", "wheelchair") + CLAVES_SIDEWALK
        return {c: fila[c] for c in claves if c in t.columns}

    filas = [etiquetas(f) for _, f in t.iterrows()]
    acc = [accesibilidad_silla(tags, [kerb.get(s), kerb.get(d)], [bool(cruce.get(s)), bool(cruce.get(d))])
           for tags, s, d in zip(filas, t["source"], t["target"])]
    t["accesible_silla"] = [a for a, _ in acc]
    t["motivo_no_accesible"] = [m for _, m in acc]
    t["eje_con_vereda_aparte"] = [eje_con_vereda_aparte(tags) for tags in filas]

    # Ruido: por tipo de vía; veredas y cruces toman el de la vía vehicular más cercana (≤ 20 m).
    t["ruido"] = t["highway"].map(ruido_por_via).astype(float)
    tm = t.to_crs(CRS_METROS)
    es_vereda = t["footway"].map(lambda f: any(x in ("sidewalk", "crossing") for x in como_lista(f)))
    vias = tm[t["highway"].map(es_vehicular)][["ruido", tm.geometry.name]]
    veredas = tm[es_vereda][[tm.geometry.name]]
    if len(veredas):
        if len(vias):
            j = gpd.sjoin_nearest(veredas, vias, max_distance=RADIO_VIA_M, how="left")
            cercano = j.groupby(level=0)["ruido"].max()
            t.loc[cercano.index, "ruido"] = cercano.fillna(RUIDO_DEFECTO)
        else:
            t.loc[veredas.index, "ruido"] = RUIDO_DEFECTO
    t["ruido_fuente"] = "estimado_tipo_via"

    n_pois = _cuenta_cerca(tm, pois, RADIO_POIS_M)
    hay_metro = _cuenta_cerca(tm, metro, RADIO_METRO_M) > 0
    t["aglomeracion"] = (n_pois / 15).clip(upper=1) * 0.7 + hay_metro.astype(float) * 0.3
    return t
