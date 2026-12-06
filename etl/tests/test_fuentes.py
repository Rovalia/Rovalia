import json

import networkx as nx
import osmnx as ox
import geopandas as gpd
import pytest
from shapely.geometry import Point

from rovalia_etl.config import DATA_DIR
from rovalia_etl.fuentes import red_osm, features_osm


def grafo_chico():
    g = nx.MultiDiGraph(crs="EPSG:4326")
    for i, x in enumerate([-70.000, -70.001, -70.002]):
        g.add_node(i + 1, x=x, y=-34.5, street_count=1 if i in (0, 2) else 3)
    g.add_edge(1, 2, key=0, length=91.7, osmid=10)
    g.add_edge(2, 3, key=0, length=91.7, osmid=11)
    return g


def grafo_lineal_con_kerb():
    # 1 — 2 — 3, ida y vuelta (como la red walk). El 2 es intermedio y tiene kerb.
    g = nx.MultiDiGraph(crs="EPSG:4326")
    g.add_node(1, x=-70.000, y=-34.5)
    g.add_node(2, x=-70.001, y=-34.5, kerb="lowered")
    g.add_node(3, x=-70.002, y=-34.5)
    for u, v in [(1, 2), (2, 1), (2, 3), (3, 2)]:
        g.add_edge(u, v, key=0, length=91.7, osmid=10, highway="footway")
    return g


def test_red_se_descarga_una_vez_y_luego_sale_de_cache(tmp_path, monkeypatch):
    llamadas = []
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: llamadas.append(k) or grafo_lineal_con_kerb())
    red_osm(["X"], tmp_path)
    red_osm(["X"], tmp_path)
    assert len(llamadas) == 1 and (tmp_path / "red_walk.graphml").exists()
    assert llamadas[0].get("simplify") is False and llamadas[0].get("network_type") == "walk"


def test_con_cache_no_usa_la_red(tmp_path, monkeypatch):
    ox.save_graphml(grafo_chico(), tmp_path / "red_walk.graphml")
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: pytest.fail("usó la red"))
    assert red_osm(["X"], tmp_path).number_of_nodes() == 3


def test_simplificar_conserva_kerb(tmp_path, monkeypatch):
    monkeypatch.setattr(ox, "graph_from_place", lambda *a, **k: grafo_lineal_con_kerb())
    g = red_osm(["X"], tmp_path)
    assert any(d.get("kerb") == "lowered" for _, d in g.nodes(data=True))


def test_features_cacheadas_en_parquet(tmp_path, monkeypatch):
    llamadas = []
    gdf = gpd.GeoDataFrame({"amenity": ["bench"]}, geometry=[Point(-70.0, -34.5)], crs="EPSG:4326")
    monkeypatch.setattr(ox, "features_from_place", lambda *a, **k: llamadas.append(1) or gdf)
    a = features_osm(["X"], {"amenity": "bench"}, "bancas", tmp_path)
    b = features_osm(["X"], {"amenity": "bench"}, "bancas", tmp_path)
    assert len(llamadas) == 1 and (tmp_path / "bancas.parquet").exists()
    assert len(a) == len(b) == 1


def test_paradas_snapshot_valido():
    p = json.loads((DATA_DIR / "paradas_red_movilidad.json").read_text("utf-8"))
    assert len(p) > 25 and any("Tobalaba" in x["name"] for x in p)
    assert len({x["stop_id"] for x in p}) == len(p)


def test_reintenta_en_varios_servidores_overpass(tmp_path, monkeypatch):
    usados = []

    def falla_hasta_el_tercero(*a, **k):
        usados.append(ox.settings.overpass_url)
        if len(usados) < 3:
            raise ConnectionError("caído")
        return gpd.GeoDataFrame({"amenity": ["bench"]}, geometry=[Point(-70.0, -34.5)], crs="EPSG:4326")

    original = ox.settings.overpass_url
    monkeypatch.setattr(ox, "features_from_place", falla_hasta_el_tercero)
    assert len(features_osm(["X"], {"amenity": "bench"}, "bancas", tmp_path)) == 1
    assert len(set(usados)) == 3 and usados[0] == original
    assert ox.settings.overpass_url == original
