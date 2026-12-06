from pathlib import Path

import geopandas as gpd
import pytest
from shapely.geometry import Point

from rovalia_etl.fuentes import SinCache
from rovalia_etl.metro import ascensores_metro, codigos_metro, parsear_accesos

FIXTURE = Path(__file__).parent / "fixtures" / "metro_estaciones_TB.js"


def paradas(*filas):
    return gpd.GeoDataFrame({"tipo": ["parada"] * len(filas), "fuente": ["croma_red_movilidad"] * len(filas),
                             "nombre": [f[1] for f in filas],
                             "atributos": [{"stop_id": f[0]} for f in filas]},
                            geometry=[Point(-70.6, -33.4)] * len(filas), crs="EPSG:4326").rename_geometry("geom")


def test_parsear_accesos_tobalaba():
    a = parsear_accesos(FIXTURE.read_text("utf-8"))
    assert len(a) == 8
    d = [x for x in a if x["tipo"] == "D"]
    assert len(d) == 2
    assert a[0] == {"lat": -33.41848, "lon": -70.6015, "tipo": "D", "nombre": ""}
    assert a[2]["nombre"] == "Av. Luis Thayer Ojeda Sur" and a[2]["tipo"] == "aD"


def test_parsear_accesos_sin_arreglo():
    assert parsear_accesos("var locations = [];") == []


def test_codigos_metro():
    assert codigos_metro("TB-TOB") == ["TB", "TOB"]
    assert codigos_metro("AL") == ["AL"]


def test_ascensores_dedup_y_clave(tmp_path):
    (tmp_path / "metro").mkdir()
    for c in ("TB", "TOB"):   # los dos códigos devuelven el mismo JS
        (tmp_path / "metro" / f"{c}.js").write_text(FIXTURE.read_text("utf-8"), "utf-8")
    g = ascensores_metro(paradas(("TB-TOB", "Tobalaba")), tmp_path, sin_red=True)
    assert len(g) == 2
    assert (g["tipo"] == "ascensor").all() and (g["fuente"] == "metro.cl").all() and (~g["es_safepoint"]).all()
    assert "metro:TB-TOB:asc:-33.41848,-70.60150" in set(g["clave"])
    assert g.iloc[0]["atributos"] == {"estacion": "TB-TOB", "nombre_estacion": "Tobalaba"}
    assert g.iloc[0]["geom"].x == pytest.approx(-70.6015)


def test_ascensores_sin_red_sin_cache(tmp_path):
    with pytest.raises(SinCache):
        ascensores_metro(paradas(("TB-TOB", "Tobalaba")), tmp_path, sin_red=True)


def test_ascensores_ignora_paradas_de_bus(tmp_path):
    p = paradas(("TB-TOB", "Tobalaba"))
    p["fuente"] = "osm"
    assert len(ascensores_metro(p, tmp_path, sin_red=True)) == 0
