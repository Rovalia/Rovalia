"""Índice de desvío (spec §7.5): celdas de ~300 m con la razón silla/normal, el % sin ruta silla y el % desconocido.

Grafos sintéticos en ZONA_TEST; el cálculo se limita a un recuadro de una sola celda alrededor del origen.
"""
import psycopg
import pytest

from conftest import LAT0, LON0, M_LAT, M_LON, _pt, insertar_tramo
from rovalia_etl.desvio import calcular_desvio


def en(x_m, y_m):
    return (LAT0 + y_m * M_LAT, LON0 + x_m * M_LON)


# Una sola celda: 290 m × 290 m desde la esquina (0, 0).
UNA_CELDA = (LAT0, LON0, LAT0 + 290 * M_LAT, LON0 + 290 * M_LON)


@pytest.fixture
def reticula_desconocida(db):
    """Nodos cada 100 m en 0…1000 × 0…1000 m, unidos por tramos 'desconocido'."""
    def nid(i, j):
        return -2000 - i * 11 - j
    for i in range(11):
        for j in range(11):
            db.execute("insert into nodos(id,geom) values (%s,%s)", (nid(i, j), _pt(en(100 * i, 100 * j))))
    k = -2000
    for i in range(11):
        for j in range(11):
            for di, dj in ((1, 0), (0, 1)):
                if i + di <= 10 and j + dj <= 10:
                    insertar_tramo(db, k, nid(i, j), nid(i + di, j + dj), en(100 * i, 100 * j),
                                   en(100 * (i + di), 100 * (j + dj)), 100, {"accesible_silla": "desconocido"})
                    k -= 1
    return db


def test_todo_desconocido_razon_uno_y_cien_por_ciento(reticula_desconocida):
    r = calcular_desvio(reticula_desconocida, bbox=UNA_CELDA, semilla=7)
    assert r["rutas"] == 20 and len(r["celdas"]) == 1
    c = r["celdas"][0]
    assert c["n_pares"] == 10
    assert c["razon_mediana"] == pytest.approx(1.0, abs=0.05)
    assert c["pct_desconocido"] == pytest.approx(100.0)
    assert c["pct_sin_ruta"] == 0


@pytest.fixture
def escalera_aisla_un_destino(db):
    # Origen en la celda: A (50,50) y B (150,50). D1 (550,50) por una vereda 'si';
    # D2 (50,550) solo por una escalera desde A.
    pts = {-3001: en(50, 50), -3002: en(150, 50), -3003: en(550, 50), -3004: en(50, 550)}
    for i, p in pts.items():
        db.execute("insert into nodos(id,geom) values (%s,%s)", (i, _pt(p)))
    insertar_tramo(db, -3001, -3001, -3002, pts[-3001], pts[-3002], 100, {})
    insertar_tramo(db, -3002, -3002, -3003, pts[-3002], pts[-3003], 400, {})
    insertar_tramo(db, -3003, -3001, -3004, pts[-3001], pts[-3004], 500,
                   {"accesible_silla": "no", "motivo_no_accesible": "escalera"})
    return db


def test_escalera_que_aisla_un_destino_cuenta_como_sin_ruta(escalera_aisla_un_destino):
    r = calcular_desvio(escalera_aisla_un_destino, bbox=UNA_CELDA, semilla=7)
    c = r["celdas"][0]
    a_d2 = [p for p in r["pares"] if p["destino"] == -3004]
    assert 0 < len(a_d2) < 10
    assert c["pct_sin_ruta"] == pytest.approx(100 * len(a_d2) / 10)
    assert c["razon_mediana"] == pytest.approx(1.0, abs=0.05)   # los pares a D1 van igual en silla
    assert c["pct_desconocido"] == 0


def test_misma_semilla_mismas_celdas(escalera_aisla_un_destino):
    a = calcular_desvio(escalera_aisla_un_destino, bbox=UNA_CELDA, semilla=11)
    b = calcular_desvio(escalera_aisla_un_destino, bbox=UNA_CELDA, semilla=11)
    assert a["pares"] == b["pares"] and a["celdas"] == b["celdas"]


def test_desvio_bbox_devuelve_las_celdas_del_recuadro(reticula_desconocida):
    calcular_desvio(reticula_desconocida, bbox=UNA_CELDA, semilla=7)
    fc = reticula_desconocida.execute("select desvio(%s,%s,%s,%s)",
                                      (LAT0 - 0.005, LON0 - 0.005, LAT0 + 0.005, LON0 + 0.005)).fetchone()[0]
    assert fc["type"] == "FeatureCollection" and len(fc["features"]) == 1
    f = fc["features"][0]
    assert f["geometry"]["type"] == "Polygon"
    assert set(f["properties"]) == {"id", "comuna", "razon_mediana", "pct_sin_ruta", "pct_desconocido", "n_pares"}
    assert f["properties"]["pct_desconocido"] == pytest.approx(100.0)
    lejos = reticula_desconocida.execute("select desvio(%s,%s,%s,%s)",
                                         (LAT0 + 0.05, LON0 + 0.05, LAT0 + 0.06, LON0 + 0.06)).fetchone()[0]
    assert lejos["features"] == []


def test_desvio_rechaza_recuadros_grandes(db):
    with pytest.raises(psycopg.errors.RaiseException, match="bbox_muy_grande"):
        db.execute("select desvio(-33.5,-70.7,-33.3,-70.5)")


def test_anon_puede_leer_desvio(reticula_desconocida):
    calcular_desvio(reticula_desconocida, bbox=UNA_CELDA, semilla=7)
    reticula_desconocida.execute("set local role anon")
    fc = reticula_desconocida.execute("select desvio(%s,%s,%s,%s)",
                                      (LAT0 - 0.005, LON0 - 0.005, LAT0 + 0.005, LON0 + 0.005)).fetchone()[0]
    assert len(fc["features"]) == 1
