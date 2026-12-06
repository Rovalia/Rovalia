import geopandas as gpd
import pytest
from shapely.geometry import Point, box

from conftest import a_lonlat
from rovalia_etl.lugares import lugares_osm, unir_lugares
from rovalia_etl.relaciones import cerca_de


def nodos(pos):
    return gpd.GeoDataFrame({"id": list(pos)}, geometry=[Point(a_lonlat(*p)) for p in pos.values()],
                            crs="EPSG:4326").rename_geometry("geom")


def lugar(geom, **tags):
    f = gpd.GeoDataFrame({k: [v] for k, v in {"element": "node", "id": 1, **tags}.items()}, geometry=[geom], crs="EPSG:4326")
    return unir_lugares(lugares_osm(f))


def test_un_nodo_cerca_otro_lejos():
    l = lugar(Point(a_lonlat(0, 0)), amenity="library")
    r = cerca_de(l, nodos({11: (30, 0), 12: (100, 0)}))
    assert len(r) == 1
    f = r.iloc[0]
    assert (f["origen_id"], f["destino_tipo"], f["destino_id"], f["tipo"]) == (1, "nodo", 11, "cerca_de")
    assert f["atributos"]["distancia_m"] == pytest.approx(30, abs=2)


def test_lejos_de_todo_no_genera_filas():
    l = lugar(Point(a_lonlat(0, 0)), amenity="library")
    assert len(cerca_de(l, nodos({11: (200, 0)}))) == 0


def test_parque_grande_mide_desde_el_borde():
    parque = box(*a_lonlat(0, 0), *a_lonlat(400, 400))     # centroide a ~200 m del borde
    l = lugar(parque, leisure="park")
    r = cerca_de(l, nodos({11: (200, -20)}))                 # 20 m al sur del borde
    assert len(r) == 1 and r.iloc[0]["atributos"]["distancia_m"] == pytest.approx(20, abs=2)
