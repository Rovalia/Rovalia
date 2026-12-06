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
