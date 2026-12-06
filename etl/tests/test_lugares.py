import json

import geopandas as gpd
import pytest
from shapely.geometry import Point, box

from conftest import a_lonlat
from rovalia_etl.config import DATA_DIR
from rovalia_etl.lugares import lugares_osm, marcar_banca_cerca, paradas_croma, unir_lugares


def features(filas):
    """Como el caché de OSM: cada feature trae element e id (por defecto node/1, node/2, ...)."""
    filas = [({"element": "node", "id": i + 1, **f}, g) for i, (f, g) in enumerate(filas)]
    cols = sorted({k for f, _ in filas for k in f})
    return gpd.GeoDataFrame({c: [f.get(c) for f, _ in filas] for c in cols},
                            geometry=[g for _, g in filas], crs="EPSG:4326")


@pytest.fixture
def features_osm_min():
    return features([({"element": "node", "id": 1, "amenity": "bench", "name": "Banca"}, Point(a_lonlat(0, 0))),
                     ({"element": "way", "id": 2, "leisure": "park", "name": "Parque"},
                      box(*a_lonlat(0, 0), *a_lonlat(100, 100)))])


def test_paradas_croma():
    p = paradas_croma(DATA_DIR / "paradas_red_movilidad.json")
    tob = p[p["nombre"].str.contains("Tobalaba")]
    assert len(tob) == 1
    assert (p["tipo"] == "parada").all() and (~p["es_safepoint"]).all()
    assert (p["fuente"] == "croma_red_movilidad").all()
    assert all(a["wheelchair_boarding"] in {"accessible", "not_accessible", "unknown"} for a in p["atributos"])
    assert tob.iloc[0]["atributos"]["lineas"] == ["L1", "L4"]


def test_tipos_osm():
    pt = Point(a_lonlat(0, 0))
    parque = box(*a_lonlat(0, 0), *a_lonlat(200, 200))
    f = features([
        ({"amenity": "library", "name": "Biblioteca X"}, pt),
        ({"leisure": "park", "name": "Parque Y"}, parque),
        ({"amenity": "bench"}, pt),
        ({"amenity": "toilets"}, pt),
        ({"amenity": "place_of_worship"}, pt),
        ({"highway": "bus_stop", "name": "Parada Z", "wheelchair": "yes"}, pt),
        ({"amenity": "parking"}, pt),          # no es de ningún tipo: se descarta
    ])
    l = lugares_osm(f)
    pares = list(zip(l["tipo"], l["es_safepoint"]))
    assert pares == [("biblioteca", True), ("parque", True), ("banca", False), ("bano", False),
                     ("templo", True), ("parada", False)]
    assert l.iloc[1]["geom"].geom_type == "Point" and l.iloc[1]["geom_original"].geom_type == "Polygon"
    assert l.iloc[5]["atributos"]["wheelchair_boarding"] == "accessible"
    assert (l["fuente"] == "osm").all()


def test_unir_lugares_ids():
    pt = Point(a_lonlat(0, 0))
    a = lugares_osm(features([({"amenity": "bench"}, pt), ({"amenity": "toilets"}, pt)]))
    b = paradas_croma(DATA_DIR / "paradas_red_movilidad.json")
    u = unir_lugares(a, b)
    assert list(u["id"]) == list(range(1, len(a) + len(b) + 1))


def test_banca_cerca(mini_red):
    _, tramos = mini_red
    bancas = lugares_osm(features([({"amenity": "bench"}, Point(a_lonlat(100, -50)))]))  # 50 m de la primary
    t = marcar_banca_cerca(tramos, bancas)
    by = t.set_index("id")["banca_cerca"]
    assert bool(by[1]) is True                 # primary a 50 m
    assert bool(by[4]) is False                # vereda a 100 m
    assert t["banca_cerca"].dtype == bool


def test_lugares_osm_clave(features_osm_min):
    g = lugares_osm(features_osm_min)
    assert set(g["clave"]) == {"osm:node/1", "osm:way/2"}


def test_paradas_croma_clave(tmp_path):
    ruta = tmp_path / "paradas.json"
    ruta.write_text(json.dumps([{"stop_id": "TB-TOB", "name": "Tobalaba", "latitude": -33.418,
                                 "longitude": -70.601, "route_codes": ["L1", "L4"]}]), "utf-8")
    assert paradas_croma(ruta).iloc[0]["clave"] == "metro:TB-TOB"


def test_clave_estable_entre_cargas(features_osm_min):
    otra = features_osm_min.copy()
    otra.loc[0, "name"] = "Nuevo nombre"
    otra.loc[0, "amenity"] = "toilets"   # cambió de tipo en OSM
    assert list(lugares_osm(features_osm_min)["clave"]) == list(lugares_osm(otra)["clave"])
