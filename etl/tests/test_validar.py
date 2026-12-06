import numpy as np
import pandas as pd

from rovalia_etl.red import calcular_atributos
from rovalia_etl.validar import componente_principal, validar
from test_red import VACIO

BBOX_TEST = (-34.6, -70.1, -34.4, -69.9)
REL_VACIAS = pd.DataFrame(columns=["origen_id", "destino_tipo", "destino_id", "tipo", "atributos"])


def sanos(mini_red):
    nodos, tramos = mini_red
    tramos = calcular_atributos(nodos, tramos, VACIO, VACIO)
    tramos["banca_cerca"] = False
    return componente_principal(nodos, tramos)


def test_componente_principal_quita_la_isla(mini_red):
    nodos, tramos = sanos(mini_red)
    assert sorted(tramos["id"]) == [1, 2, 3, 4, 5, 6]
    assert sorted(nodos["id"]) == [1, 2, 3, 4, 5, 6]


def test_datos_sanos_sin_problemas(mini_red):
    nodos, tramos = sanos(mini_red)
    assert validar(nodos, tramos, VACIO.assign(id=[]), REL_VACIAS, bbox=BBOX_TEST) == []


def test_ruido_nulo(mini_red):
    nodos, tramos = sanos(mini_red)
    tramos.loc[tramos.index[0], "ruido"] = np.nan
    assert any("ruido" in p for p in validar(nodos, tramos, VACIO.assign(id=[]), REL_VACIAS, bbox=BBOX_TEST))


def test_target_inexistente(mini_red):
    nodos, tramos = sanos(mini_red)
    tramos.loc[tramos.index[0], "target"] = 999
    assert any("target" in p for p in validar(nodos, tramos, VACIO.assign(id=[]), REL_VACIAS, bbox=BBOX_TEST))


def test_fuera_del_area(mini_red):
    # mini_red está en ZONA_TEST, fuera de Providencia/Las Condes: validar con el BBOX real lo marca
    nodos, tramos = sanos(mini_red)
    assert any("BBOX" in p for p in validar(nodos, tramos, VACIO.assign(id=[]), REL_VACIAS, bbox=(-33.48, -70.64, -33.35, -70.47)))


def test_relacion_a_nodo_inexistente(mini_red):
    nodos, tramos = sanos(mini_red)
    rel = pd.DataFrame([{"origen_id": 1, "destino_tipo": "nodo", "destino_id": 999, "tipo": "cerca_de", "atributos": {}}])
    assert any("relaciones" in p for p in validar(nodos, tramos, VACIO.assign(id=[]), rel, bbox=BBOX_TEST))


def test_recortar_a_bbox_quita_nodos_fuera_y_sus_tramos(mini_red):
    from rovalia_etl.validar import recortar_a_bbox
    nodos, tramos = mini_red
    # BBOX que deja fuera solo a la isla (nodos 7 y 8, a ~500 m al noreste)
    caja = (BBOX_TEST[0], BBOX_TEST[1], -34.497, -69.997)
    n, t = recortar_a_bbox(nodos, tramos, caja, margen=0)
    assert sorted(n["id"]) == [1, 2, 3, 4, 5, 6]
    assert 7 not in set(t["id"]) and len(t) == 6


def test_recortar_lugares_fuera_del_area():
    import geopandas as gpd
    from shapely.geometry import Point
    from rovalia_etl.validar import recortar_lugares
    from conftest import a_lonlat
    l = gpd.GeoDataFrame({"tipo": ["parque", "banca"]},
                         geometry=[Point(a_lonlat(0, 0)), Point(a_lonlat(5000, 0))], crs="EPSG:4326").rename_geometry("geom")
    caja = (BBOX_TEST[0], BBOX_TEST[1], -34.497, -69.997)
    r = recortar_lugares(l, caja, margen=0)
    assert list(r["tipo"]) == ["parque"]


def test_validar_clave_duplicada(mini_red):
    import geopandas as gpd
    from shapely.geometry import Point
    from conftest import a_lonlat
    nodos, tramos = sanos(mini_red)
    lugares = gpd.GeoDataFrame({"id": [1, 2], "clave": ["osm:node/1", "osm:node/1"]},
                               geometry=[Point(a_lonlat(0, 0)), Point(a_lonlat(10, 0))], crs="EPSG:4326")
    assert any("lugares.clave" in p for p in validar(nodos, tramos, lugares, REL_VACIAS, bbox=BBOX_TEST))
