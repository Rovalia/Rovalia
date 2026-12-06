import os

import geopandas as gpd
import pandas as pd
import psycopg
import pytest
from shapely.geometry import LineString, Point

from conftest import _url, a_lonlat
from rovalia_etl.carga import cargar

TABLAS = ("relaciones", "tramos", "lugares", "nodos")


@pytest.fixture
def conn_test():
    conn = psycopg.connect(_url(), autocommit=False)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.execute("truncate " + ", ".join(f"rovalia_test.{t}" for t in TABLAS))
        conn.commit()
        conn.close()


def contar(conn, t):
    return conn.execute(f"select count(*) from rovalia_test.{t}").fetchone()[0]


@pytest.fixture
def datos_chicos():
    pos = {1: (0, 0), 2: (100, 0), 3: (100, 100), 4: (0, 100)}
    nodos = gpd.GeoDataFrame({"id": list(pos), "kerb": ["lowered", None, None, "raised"],
                              "semaforo_sonoro": [True, False, False, False], "tactil": [False] * 4},
                             geometry=[Point(a_lonlat(*p)) for p in pos.values()], crs="EPSG:4326").rename_geometry("geom")
    pares = [(1, 2), (2, 3), (3, 4)]
    tramos = gpd.GeoDataFrame({
        "id": [1, 2, 3], "source": [s for s, _ in pares], "target": [t for _, t in pares],
        "largo_m": [100.0, 100.0, 100.0], "pendiente_pct": [None, 3.5, None], "ruido": [0.2, 0.85, 0.25],
        "ruido_fuente": ["estimado_tipo_via"] * 3, "aglomeracion": [0.0, 0.5, 1.0],
        "accesible_silla": ["si", "desconocido", "no"], "motivo_no_accesible": [None, None, "escalera"],
        "banca_cerca": [True, False, False], "osm_id": [10, None, 12],
        "eje_con_vereda_aparte": [False, True, False],
        "cruce_ciego": [None, "sonoro", None], "escalera_sin_pasamanos": [False, False, True],
        "highway": ["footway", ["primary", "secondary"], "steps"],  # columnas extra: no se cargan
    }, geometry=[LineString([a_lonlat(*pos[s]), a_lonlat(*pos[t])]) for s, t in pares], crs="EPSG:4326").rename_geometry("geom")
    lugares = gpd.GeoDataFrame({
        "id": [1, 2], "tipo": ["parque", "banca"], "nombre": ["Parque 'O'Higgins'", None],
        "es_safepoint": [True, False], "atributos": [{}, {"x": [1, 2]}], "fuente": ["osm", "osm"],
        "google_place_id": [None, None],
    }, geometry=[Point(a_lonlat(50, 50)), Point(a_lonlat(0, 50))], crs="EPSG:4326").rename_geometry("geom")
    lugares["geom_original"] = lugares.geometry
    relaciones = pd.DataFrame([
        {"origen_id": 1, "destino_tipo": "nodo", "destino_id": 1, "tipo": "cerca_de", "atributos": {"distancia_m": 70}},
        {"origen_id": 2, "destino_tipo": "nodo", "destino_id": 4, "tipo": "cerca_de", "atributos": {"distancia_m": 50}},
    ])
    return nodos, tramos, lugares, relaciones


def romper_relaciones(datos):
    nodos, tramos, lugares, relaciones = datos
    malas = relaciones.copy()
    malas.loc[0, "origen_id"] = 999   # no existe en lugares → FK
    return nodos, tramos, lugares, malas


def test_cargar_escribe_y_cuenta(conn_test, datos_chicos):
    n = cargar(conn_test, *datos_chicos, esquema="rovalia_test")
    assert n == {"nodos": 4, "tramos": 3, "lugares": 2, "relaciones": 2}
    assert contar(conn_test, "tramos") == 3
    fila = conn_test.execute("select pendiente_pct, osm_id, ST_AsText(geom) from rovalia_test.tramos where id = 2").fetchone()
    assert fila[0] == 3.5 and fila[1] is None and fila[2].startswith("LINESTRING")
    assert conn_test.execute("select eje_con_vereda_aparte, cruce_ciego from rovalia_test.tramos where id = 2").fetchone() == (True, "sonoro")
    assert conn_test.execute("select escalera_sin_pasamanos from rovalia_test.tramos where id = 3").fetchone()[0] is True
    assert conn_test.execute("select atributos from rovalia_test.lugares where id = 2").fetchone()[0] == {"x": [1, 2]}


def test_falla_a_la_mitad_no_deja_tablas_vacias(conn_test, datos_chicos):
    cargar(conn_test, *datos_chicos, esquema="rovalia_test")   # "carga anterior", con commit real
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        cargar(conn_test, *romper_relaciones(datos_chicos), esquema="rovalia_test")
    assert contar(conn_test, "tramos") == 3 and contar(conn_test, "relaciones") == 2


def test_no_toca_public(conn_test, datos_chicos):
    antes = conn_test.execute("select count(*) from public.tramos").fetchone()[0]
    cargar(conn_test, *datos_chicos, esquema="rovalia_test")
    assert conn_test.execute("select count(*) from public.tramos").fetchone()[0] == antes


def test_lectores_no_se_bloquean_durante_la_recarga(conn_test, datos_chicos, monkeypatch):
    """Mientras la recarga escribe, la API sigue leyendo la carga anterior (sin esperar locks)."""
    from rovalia_etl import carga
    cargar(conn_test, *datos_chicos, esquema="rovalia_test")
    lector = psycopg.connect(_url(), autocommit=True)
    lector.execute("set lock_timeout = '2s'")
    vistos = []
    original = carga._filas

    def espiar(df, cols):
        if cols == carga.COLUMNAS["relaciones"]:   # a mitad de la recarga, antes del commit
            vistos.append(lector.execute("select count(*) from rovalia_test.tramos").fetchone()[0])
        yield from original(df, cols)

    monkeypatch.setattr(carga, "_filas", espiar)
    try:
        cargar(conn_test, *datos_chicos, esquema="rovalia_test")
    finally:
        lector.close()
    assert vistos == [3]
