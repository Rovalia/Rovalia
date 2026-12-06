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


# --- A1: comercios ---------------------------------------------------------
from rovalia_etl.lugares import lugares_comercio  # noqa: E402


def test_comercio_atributos():
    g = lugares_comercio(features([({"amenity": "cafe", "wheelchair": "no", "brand": "X", "name": "Café"},
                                    Point(a_lonlat(0, 0)))]))
    f = g.iloc[0]
    assert f["tipo"] == "comercio" and not f["es_safepoint"] and f["fuente"] == "osm"
    assert f["clave"] == "osm:node/1" and f["nombre"] == "Café"
    assert f["atributos"] == {"categoria": "cafe", "wheelchair": "no", "brand": "X"}


def test_comercio_shop():
    g = lugares_comercio(features([({"shop": "bakery", "toilets:wheelchair": "yes", "description": "Pan"},
                                    box(*a_lonlat(0, 0), *a_lonlat(20, 20)))]))
    a = g.iloc[0]["atributos"]
    assert a == {"categoria": "shop:bakery", "toilets_wheelchair": "yes", "description": "Pan"}
    assert g.iloc[0]["geom"].geom_type == "Point"


def test_comercio_sin_wheelchair_no_inventa():
    g = lugares_comercio(features([({"amenity": "pharmacy"}, Point(a_lonlat(0, 0)))]))
    assert "wheelchair" not in g.iloc[0]["atributos"]
    assert "brand" not in g.iloc[0]["atributos"]


def test_comercio_vacio():
    assert len(lugares_comercio(features([]))) == 0


# --- Textos de OSM para el clasificador (línea C): description y wheelchair:description ---
def test_comercio_guarda_textos_osm():
    g = lugares_comercio(features([({"amenity": "cafe", "description": "Café de barrio",
                                     "wheelchair:description": "Rampa por el costado"}, Point(a_lonlat(0, 0)))]))
    a = g.iloc[0]["atributos"]
    assert a["description"] == "Café de barrio" and a["wheelchair:description"] == "Rampa por el costado"


def test_lugares_osm_guarda_textos_osm():
    pt = Point(a_lonlat(0, 0))
    g = lugares_osm(features([({"amenity": "library", "description": "Sala tranquila",
                                "wheelchair:description": "Ascensor al 2° piso"}, pt),
                              ({"highway": "bus_stop", "wheelchair": "yes"}, pt)]))
    assert g.iloc[0]["atributos"] == {"description": "Sala tranquila", "wheelchair:description": "Ascensor al 2° piso"}
    assert g.iloc[1]["atributos"] == {"wheelchair_boarding": "accessible"}   # sin el tag, la clave no va
