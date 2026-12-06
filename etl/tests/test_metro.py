"""ruta_metro (spec §7.4.2): a pie → Metro → a pie, comparada con la ruta solo a pie.

Escenario sintético en ZONA_TEST: una calle recta de 3 km (nodos cada 100 m) y estaciones de prueba
junto a ella. Las estaciones reales están a ~100 km: nunca entran entre las 3 más cercanas.
"""
import pytest

from conftest import LAT0, LON0, M_LON, _pt, insertar_tramo


def en_x(x_m):
    return (LAT0, LON0 + x_m * M_LON)


@pytest.fixture
def calle(db):
    """Nodos -1000 … -1030 cada 100 m hacia el este, unidos por tramos 'si' de 100 m."""
    for i in range(31):
        db.execute("insert into nodos(id,geom) values (%s,%s)", (-1000 - i, _pt(en_x(100 * i))))
    for i in range(30):
        insertar_tramo(db, -1000 - i, -1000 - i, -1001 - i, en_x(100 * i), en_x(100 * (i + 1)), 100, {})
    return db


def anden(db, stop_id, estacion, linea, sentido, orden, offset_s, x_m, accesible=True):
    db.execute("insert into metro_andenes(stop_id,estacion,nombre,linea,sentido,orden,offset_s,accesible,geom) "
               "values (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
               (stop_id, estacion, f"Estación {estacion}", linea, sentido, orden, offset_s, accesible, _pt(en_x(x_m))))


def linea_directa(db, x_a=100, x_b=2900, viaje_s=120):
    """Línea LT con dos estaciones, TA (x_a) y TB (x_b), en los dos sentidos."""
    anden(db, "TA_LT_V1", "TA", "LT", "Este", 1, 0, x_a)
    anden(db, "TB_LT_V1", "TB", "LT", "Este", 2, viaje_s, x_b)
    anden(db, "TB_LT_V2", "TB", "LT", "Oeste", 1, 0, x_b)
    anden(db, "TA_LT_V2", "TA", "LT", "Oeste", 2, viaje_s, x_a)


def ruta_metro(db, o, d, perfil="normal"):
    return db.execute("select ruta_metro(%s,%s,%s,%s,%s)", (o[0], o[1], d[0], d[1], perfil)).fetchone()[0]


def test_metro_gana_a_una_caminata_larga(calle):
    linea_directa(calle)
    r = ruta_metro(calle, en_x(0), en_x(3000))
    assert r["recomendada"] == "metro"
    assert [s["tipo"] for s in r["segmentos"]] == ["a_pie", "metro", "a_pie"]
    assert r["estaciones"] == {"subida": "TA", "bajada": "TB"}
    metro = r["segmentos"][1]
    assert metro["tiempo_s"] == 120 and metro["lineas"] == ["LT"] and metro["combinaciones"] == 0
    assert metro["geojson"]["type"] == "LineString"
    assert r["segmentos"][0]["ruta"]["largo_m"] == pytest.approx(100, rel=0.05)
    assert r["segmentos"][2]["ruta"]["largo_m"] == pytest.approx(100, rel=0.05)
    # 100 m + 120 s × 1,2 m/s + 100 m, contra 3000 m a pie.
    assert r["costo"] == pytest.approx(344, rel=0.05)
    assert r["solo_a_pie"]["largo_m"] == pytest.approx(3000, rel=0.05)


def test_metro_pierde_con_una_caminata_corta(calle):
    # Estaciones a 100 m de cada extremo, pero el tren tarda 400 s: 100 + 480 + 100 > 600 a pie.
    linea_directa(calle, x_a=100, x_b=500, viaje_s=400)
    r = ruta_metro(calle, en_x(0), en_x(600))
    assert r["recomendada"] == "a_pie"
    assert r["costo"] == pytest.approx(680, rel=0.05)
    assert r["solo_a_pie"]["largo_m"] == pytest.approx(600, rel=0.05)


def test_el_tiempo_en_metro_se_pasa_a_metros_segun_el_perfil(calle):
    linea_directa(calle)
    # silla camina a 0,8 m/s: 120 s del tren valen 96 m.
    assert ruta_metro(calle, en_x(0), en_x(3000), "silla")["costo"] == pytest.approx(100 + 96 + 100, rel=0.05)
    assert ruta_metro(calle, en_x(0), en_x(3000), "mayor")["costo"] == pytest.approx((100 + 108 + 100), rel=0.15)


def test_combinacion_suma_cinco_minutos(calle):
    # LA: TA (x=100) → TX (x=1500); LB: TX → TB (x=2900). 100 s + 300 s + 90 s.
    anden(calle, "TA_LA_V1", "TA", "LA", "Este", 1, 0, 100)
    anden(calle, "TX_LA_V1", "TX", "LA", "Este", 2, 100, 1500)
    anden(calle, "TX_LB_V1", "TX", "LB", "Norte", 1, 0, 1500)
    anden(calle, "TB_LB_V1", "TB", "LB", "Norte", 2, 90, 2900)
    r = ruta_metro(calle, en_x(0), en_x(3000))
    metro = r["segmentos"][1]
    assert metro["tiempo_s"] == 490 and metro["lineas"] == ["LA", "LB"] and metro["combinaciones"] == 1
    assert metro["combinacion"] == "TX"


def test_solo_sirve_el_sentido_del_viaje(calle):
    # La línea solo corre hacia el oeste: no sirve para ir de TA a TB.
    anden(calle, "TB_LT_V2", "TB", "LT", "Oeste", 1, 0, 2900)
    anden(calle, "TA_LT_V2", "TA", "LT", "Oeste", 2, 120, 100)
    assert ruta_metro(calle, en_x(0), en_x(3000)) == {"error": "sin_ruta_metro"}


def test_sin_estaciones_cerca(calle):
    assert ruta_metro(calle, en_x(0), en_x(3000)) == {"error": "sin_estaciones"}


def test_perfil_invalido(calle):
    import psycopg
    with pytest.raises(psycopg.errors.RaiseException, match="perfil_invalido"):
        ruta_metro(calle, en_x(0), en_x(3000), "auto")


def test_anon_puede_llamar_ruta_metro(calle):
    linea_directa(calle)
    calle.execute("set local role anon")
    assert ruta_metro(calle, en_x(0), en_x(3000))["recomendada"] == "metro"


# --- ETL: andenes desde el archivo versionado de Croma ----------------------------
def test_andenes_croma_tobalaba_a_salvador():
    from rovalia_etl.config import DATA_DIR
    from rovalia_etl.metro import andenes_croma

    a = andenes_croma(DATA_DIR / "metro_andenes.json").set_index("stop_id")
    assert a.loc["SA_L1_V2", "offset_s"] - a.loc["TB_L1_V2", "offset_s"] == 340   # dato verificado en Croma
    assert a.loc["TB_L1_V2", "estacion"] == "TB-TOB" and a.loc["TB_L1_V2", "linea"] == "L1"
    assert not a.loc["SA_L1_V1", "accesible"] and a.loc["SA_L1_V2", "accesible"]
    assert a.crs.to_epsg() == 4326 and a.geometry.name == "geom"


def test_carga_escribe_los_andenes(db):
    from rovalia_etl.carga import cargar_andenes
    from rovalia_etl.config import DATA_DIR
    from rovalia_etl.metro import andenes_croma

    n = cargar_andenes(db, andenes_croma(DATA_DIR / "metro_andenes.json"), esquema="rovalia_test")
    assert n == db.execute("select count(*) from rovalia_test.metro_andenes").fetchone()[0] > 50


# --- Ticket 04: ruta_metro accesible ---------------------------------------------
def acceso(db, id_, estacion, x_m, ref, wheelchair=None, elevator=None):
    import json
    atrib = {"estacion": estacion, "ref": ref, "wheelchair": wheelchair, "elevator": elevator}
    db.execute("insert into lugares(id,tipo,nombre,geom,es_safepoint,atributos,fuente) values "
               "(%s,'acceso_metro',%s,%s,false,%s,'test')", (id_, f"Acceso {ref}", _pt(en_x(x_m)), json.dumps(atrib)))


def test_silla_descarta_el_anden_no_accesible_en_su_sentido(calle):
    # TA (x=100) es la más cercana al origen, pero su andén hacia el este no es accesible; TC (x=300) sí.
    anden(calle, "TA_LT_V1", "TA", "LT", "Este", 1, 0, 100, accesible=False)
    anden(calle, "TC_LT_V1", "TC", "LT", "Este", 2, 30, 300)
    anden(calle, "TB_LT_V1", "TB", "LT", "Este", 3, 150, 2900)
    anden(calle, "TA_LT_V2", "TA", "LT", "Oeste", 3, 150, 100)   # el otro sentido sí es accesible
    assert ruta_metro(calle, en_x(0), en_x(3000), "silla")["estaciones"] == {"subida": "TC", "bajada": "TB"}
    assert ruta_metro(calle, en_x(0), en_x(3000), "normal")["estaciones"] == {"subida": "TA", "bajada": "TB"}


def test_silla_termina_en_el_acceso_con_ascensor(calle):
    linea_directa(calle, x_a=500, x_b=2900)
    acceso(calle, -901, "TA", 400, "A", wheelchair="no")                    # el más cercano al origen
    acceso(calle, -902, "TA", 600, "B", wheelchair="yes")
    acceso(calle, -903, "TA", 700, "C", wheelchair="yes", elevator="yes")
    silla = ruta_metro(calle, en_x(0), en_x(3000), "silla")
    assert silla["segmentos"][1]["acceso_subida"]["ref"] == "C"
    assert silla["segmentos"][0]["ruta"]["largo_m"] == pytest.approx(700, rel=0.05)
    normal = ruta_metro(calle, en_x(0), en_x(3000), "normal")
    assert normal["segmentos"][1]["acceso_subida"]["ref"] == "A"
    assert normal["segmentos"][0]["ruta"]["largo_m"] == pytest.approx(400, rel=0.05)


def test_estacion_sin_accesos_usa_su_centro_y_lo_marca(calle):
    linea_directa(calle)
    acceso(calle, -904, "TA", 200, "A", wheelchair="yes")
    r = ruta_metro(calle, en_x(0), en_x(3000), "silla")
    metro = r["segmentos"][1]
    assert metro["acceso_subida"]["ref"] == "A" and metro["acceso_bajada"] is None
    assert r["sin_acceso_etiquetado"] == ["TB"]
    assert metro["anden_subida"] == "TA_LT_V1" and metro["anden_bajada"] == "TB_LT_V1"


# --- ETL: accesos de Metro desde OSM --------------------------------------------
def _estaciones_croma():
    import geopandas as gpd
    from shapely.geometry import Point
    from conftest import a_lonlat
    g = gpd.GeoDataFrame({"tipo": ["parada", "parada", "parada"], "nombre": ["Tobalaba", "Salvador", "Bus"],
                          "atributos": [{"stop_id": "TB-TOB", "sistemas": ["metro"]},
                                        {"stop_id": "SA", "sistemas": ["metro"]},
                                        {"stop_id": "PC1", "sistemas": ["bus"]}]},
                         geometry=[Point(a_lonlat(0, 0)), Point(a_lonlat(2000, 0)), Point(a_lonlat(1000, 0))],
                         crs="EPSG:4326").rename_geometry("geom")
    return g


def test_accesos_metro_toman_la_estacion_mas_cercana():
    import geopandas as gpd
    from shapely.geometry import Point
    from conftest import a_lonlat
    from rovalia_etl.metro import accesos_metro

    f = gpd.GeoDataFrame({"railway": ["subway_entrance"] * 4, "ref": ["B", "A", "C", "Z"],
                          "wheelchair": ["yes", None, "yes", None], "elevator": ["yes", None, "yes", None],
                          "name": ["Tobalaba B", None, None, None]},
                         geometry=[Point(a_lonlat(60, 20)), Point(a_lonlat(-80, 0)),
                                   Point(a_lonlat(2050, 10)), Point(a_lonlat(1000, 10))],   # Z: solo junto a un bus
                         crs="EPSG:4326")
    a = accesos_metro(f, _estaciones_croma())
    assert list(a["tipo"]) == ["acceso_metro"] * 3
    por_ref = {x["ref"]: x for x in a["atributos"]}
    assert set(por_ref) == {"A", "B", "C"}
    assert por_ref["B"] == {"estacion": "TB-TOB", "ref": "B", "wheelchair": "yes", "elevator": "yes"}
    assert por_ref["A"]["estacion"] == "TB-TOB" and por_ref["A"]["wheelchair"] is None
    assert por_ref["C"]["estacion"] == "SA"
    assert set(a["fuente"]) == {"osm"} and not a["es_safepoint"].any()


def test_acceso_de_relaciona_el_acceso_con_su_estacion():
    import pandas as pd
    from rovalia_etl.relaciones import acceso_de

    lugares = pd.DataFrame({"id": [1, 2, 3], "tipo": ["parada", "acceso_metro", "acceso_metro"],
                            "atributos": [{"stop_id": "TB-TOB"}, {"estacion": "TB-TOB", "ref": "B"},
                                          {"estacion": "XX", "ref": "A"}]})
    r = acceso_de(lugares)
    assert r.to_dict("records") == [{"origen_id": 2, "destino_tipo": "lugar", "destino_id": 1,
                                     "tipo": "acceso_de", "atributos": {}}]


# --- Ticket 05: andenes no accesibles en puntos_falla ------------------------------
CAJA = (LAT0 - 0.005, LON0 - 0.005, LAT0 + 0.005, LON0 + 0.005)


def test_puntos_falla_muestra_andenes_no_accesibles(db):
    anden(db, "TS_L1_V1", "TS", "L1", "Los Dominicos", 5, 300, 100, accesible=False)
    anden(db, "TS_L1_V2", "TS", "L1", "Pajaritos", 9, 600, 100, accesible=True)
    anden(db, "LEJOS_V1", "LJ", "L1", "Los Dominicos", 6, 400, 2000, accesible=False)   # fuera del recuadro
    fc = db.execute("select puntos_falla(%s,%s,%s,%s)", CAJA).fetchone()[0]
    andenes = [f for f in fc["features"] if f["properties"]["capa"] == "anden"]
    assert [f["properties"] for f in andenes] == [{
        "capa": "anden", "stop_id": "TS_L1_V1", "estacion": "TS", "nombre": "Estación TS",
        "linea": "L1", "sentido": "Los Dominicos"}]
    assert andenes[0]["geometry"]["type"] == "Point"


def test_puntos_falla_sigue_limitando_el_recuadro(db):
    import psycopg
    with pytest.raises(psycopg.errors.RaiseException, match="bbox_muy_grande"):
        db.execute("select puntos_falla(-33.5,-70.7,-33.3,-70.5)")


def test_capas_trae_los_datos_de_los_accesos(db):
    acceso(db, -905, "TA", 100, "C", wheelchair="yes", elevator="yes")
    fc = db.execute("select capas(%s,%s,%s,%s)", CAJA).fetchone()[0]
    p = [f["properties"] for f in fc["features"] if f["properties"]["id"] == -905][0]
    assert p["tipo"] == "acceso_metro"
    assert (p["estacion"], p["ref"], p["wheelchair"], p["elevator"]) == ("TA", "C", "yes", "yes")
