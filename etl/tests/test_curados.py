import json

import geopandas as gpd
import pytest
from shapely.geometry import Point

from conftest import a_lonlat
from rovalia_etl.config import DATA_DIR
from rovalia_etl.curados import aplicar_curados, cargar_curados, validar_curados
from rovalia_etl.lugares import lugares_comercio, lugares_osm, unir_lugares
from test_lugares import features

FUENTE = "https://ejemplo.cl/fuente"
HS = {"dias": "miércoles", "desde": "10:30", "hasta": "11:30"}


def base():
    pt = Point(a_lonlat(0, 0))
    osm = lugares_osm(features([({"amenity": "library", "name": "Biblioteca"}, pt)]))          # osm:node/1
    com = lugares_comercio(features([({"shop": "supermarket", "brand": "Unimarc", "name": "Unimarc A"}, pt),
                                     ({"shop": "supermarket", "brand": "Unimarc", "name": "Unimarc B"}, pt),
                                     ({"shop": "supermarket", "brand": "Unimarc", "name": "Unimarc C"}, pt),
                                     ({"amenity": "cafe", "name": "Café"}, pt)]))
    com["clave"] = ["osm:node/11", "osm:node/12", "osm:node/13", "osm:node/14"]
    return unir_lugares(osm, com)


def por_clave(g):
    return {r["clave"]: r for _, r in g.iterrows()}


def test_curado_fusiona_existente():
    g = aplicar_curados(base(), [{"clave": "osm:node/14", "nombre": "Café", "protocolo": {"personal_capacitado": True},
                                  "accesibilidad": {"rampa": True}, "fuente_url": FUENTE,
                                  "estado": "fuente_publica", "verificado_en": None}])
    c = por_clave(g)["osm:node/14"]
    assert c["es_safepoint"] and c["tipo"] == "comercio" and c["fuente"] == "osm"
    a = c["atributos"]
    assert a["categoria"] == "cafe"                                  # conserva lo de OSM
    assert a["protocolo"] == {"personal_capacitado": True} and a["accesibilidad"] == {"rampa": True}
    assert a["fuente_url"] == FUENTE and a["estado"] == "fuente_publica" and a["verificado_en"] is None
    assert len(g) == len(base())


def test_curado_con_contacto_y_pendiente():
    g = aplicar_curados(base(), [{"clave": "osm:node/14", "nombre": "Café",
                                  "contacto": {"telefono": "226543162", "direccion": "Manuel Montt 101"},
                                  "pendiente": "Ruido por confirmar.", "fuente_url": FUENTE,
                                  "estado": "fuente_publica", "verificado_en": None}])
    a = por_clave(g)["osm:node/14"]["atributos"]
    assert a["contacto"] == {"telefono": "226543162", "direccion": "Manuel Montt 101"}
    assert a["pendiente"] == "Ruido por confirmar."
    assert "protocolo" not in a


@pytest.mark.parametrize("cambio", [{"contacto": "226543162"}, {"pendiente": ""}, {"contacto": {"fax": "1"}}])
def test_contacto_o_pendiente_invalido(cambio):
    e = {"clave": "osm:node/14", "nombre": "Café", "fuente_url": FUENTE, "estado": "fuente_publica",
         "verificado_en": None, **cambio}
    with pytest.raises(ValueError):
        validar_curados([e])


def test_curado_sin_protocolo_no_es_safepoint():
    g = aplicar_curados(base(), [{"clave": "osm:node/14", "nombre": "Café", "protocolo": {"sala_calma": False},
                                  "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None}])
    assert not por_clave(g)["osm:node/14"]["es_safepoint"]


def test_curado_nuevo_con_coordenadas():
    b = base()
    g = aplicar_curados(b, [{"clave": "curado:casona", "nombre": "Casona", "lat": -34.5, "lon": -70.0,
                             "tipo": "municipal", "accesibilidad": {"bano_accesible": True},
                             "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None},
                            {"clave": "curado:sala", "nombre": "Sala", "lat": -34.5, "lon": -70.0,
                             "protocolo": {"sala_calma": True},
                             "fuente_url": FUENTE, "estado": "verificado", "verificado_en": "2026-12-06"}])
    c = por_clave(g)
    assert len(g) == len(b) + 2
    assert c["curado:casona"]["fuente"] == "curado" and c["curado:casona"]["tipo"] == "municipal"
    assert not c["curado:casona"]["es_safepoint"]
    assert c["curado:sala"]["tipo"] == "safepoint" and c["curado:sala"]["es_safepoint"]
    assert c["curado:sala"]["atributos"]["verificado_en"] == "2026-12-06"
    assert c["curado:sala"]["geom"].x == pytest.approx(-70.0) and c["curado:sala"]["geom_original"].y == pytest.approx(-34.5)
    assert list(g["id"]) == list(range(1, len(g) + 1))


def test_regla_brand_aplica_a_todos_los_locales():
    g = aplicar_curados(base(), [{"regla": "brand", "brand": "Unimarc", "protocolo": {"hora_silenciosa": HS},
                                  "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None}])
    c = por_clave(g)
    for k in ("osm:node/11", "osm:node/12", "osm:node/13"):
        assert c[k]["es_safepoint"] and c[k]["atributos"]["protocolo"] == {"hora_silenciosa": HS}
        assert c[k]["atributos"]["fuente_url"] == FUENTE and c[k]["atributos"]["brand"] == "Unimarc"
    assert not c["osm:node/14"]["es_safepoint"] and "protocolo" not in c["osm:node/14"]["atributos"]


def test_local_sobrescribe_regla():
    otra = "https://ejemplo.cl/local"
    g = aplicar_curados(base(), [
        {"clave": "osm:node/12", "nombre": "Unimarc B", "protocolo": {"sala_calma": True},
         "fuente_url": otra, "estado": "verificado", "verificado_en": "2026-12-01"},
        {"regla": "brand", "brand": "Unimarc", "protocolo": {"hora_silenciosa": HS},
         "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None}])
    c = por_clave(g)
    assert c["osm:node/12"]["atributos"]["protocolo"] == {"sala_calma": True}
    assert c["osm:node/12"]["atributos"]["fuente_url"] == otra and c["osm:node/12"]["atributos"]["estado"] == "verificado"
    assert c["osm:node/11"]["atributos"]["fuente_url"] == FUENTE


def test_regla_brand_sin_locales():
    b = base()
    g = aplicar_curados(b, [{"regla": "brand", "brand": "Sodimac", "protocolo": {"hora_silenciosa": HS},
                             "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None}])
    assert len(g) == len(b) and int(g["es_safepoint"].sum()) == int(b["es_safepoint"].sum())


def test_curado_clave_inexistente_se_omite():
    b = base()
    g = aplicar_curados(b, [{"clave": "osm:node/999", "nombre": "X", "protocolo": {"sala_calma": True},
                             "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None}])
    assert len(g) == len(b) and "osm:node/999" not in set(g["clave"])


@pytest.mark.parametrize("cambio", [
    {"estado": "verificado", "verificado_en": None},       # verificado sin fecha
    {"fuente_url": None},                                   # sin fuente
    {"estado": "rumor"},                                    # estado fuera de dominio
    {"verificado_en": "06-12-2026", "estado": "verificado"},  # fecha mal formada
    {"lat": None},                                          # curado nuevo sin coordenadas
])
def test_curado_invalido(cambio):
    e = {"clave": "curado:x", "nombre": "X", "lat": -34.5, "lon": -70.0, "protocolo": {"sala_calma": True},
         "fuente_url": FUENTE, "estado": "fuente_publica", "verificado_en": None, **cambio}
    with pytest.raises(ValueError, match="curado:x"):
        aplicar_curados(base(), [e])


def test_regla_invalida():
    with pytest.raises(ValueError, match="Sodimac"):
        validar_curados([{"regla": "brand", "brand": "Sodimac", "protocolo": {}, "estado": "fuente_publica",
                          "verificado_en": None}])


def test_archivo_curados_valido():
    curados = cargar_curados(DATA_DIR / "lugares_curados.json")
    validar_curados(curados)
    assert all(c["estado"] == "fuente_publica" and c["verificado_en"] is None for c in curados)
    assert {c.get("brand") for c in curados if c.get("regla")} == {"Unimarc", "Sodimac"}
    assert len({c["clave"] for c in curados if "clave" in c}) == sum("clave" in c for c in curados)
