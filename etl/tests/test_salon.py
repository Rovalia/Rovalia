"""Generador del seed del salón (sin base de datos)."""
import pytest

from rovalia_etl.salon import BALIZAS, Medidas, construir, etiqueta, sql


def test_numeracion_en_zigzag_como_el_plano():
    assert [etiqueta(0, c) for c in range(11)] == [None, None, None] + [f"A{i}" for i in range(1, 9)]
    assert etiqueta(1, 10) == "A9" and etiqueta(1, 0) == "A19"
    assert etiqueta(2, 0) == "A20" and etiqueta(2, 10) == "A30"
    assert etiqueta(3, 10) == "A31" and etiqueta(3, 0) == "A41"
    assert etiqueta(5, 10) == "A53" and etiqueta(5, 0) == "A63"


def test_grafo_completo_de_pasillos():
    s = construir(Medidas())
    assert len(s["nodos"]) == 8 * 7
    assert len(s["tramos"]) == 7 * 7 + 8 * 6
    codigos = [p["codigo"] for p in s["puestos"]]
    assert sorted(codigos, key=lambda c: int(c[1:])) == [f"A{i}" for i in range(1, 64)]
    assert {n["baliza"] for n in s["nodos"] if n["baliza"]} == set(BALIZAS)


def test_ningun_tramo_atraviesa_un_puesto():
    s = construir(Medidas())
    for t in s["tramos"]:
        (x0, y0), (x1, y1) = s["pos"][t["source"]], s["pos"][t["target"]]
        for p in s["puestos"]:
            px0, py0, px1, py1 = p["rect"]
            cruza_x = min(x0, x1) < px1 and max(x0, x1) > px0
            cruza_y = min(y0, y1) < py1 and max(y0, y1) > py0
            assert not (cruza_x and cruza_y), (t, p["codigo"])


def test_medidas_cambian_el_tamano():
    chico, grande = construir(Medidas()), construir(Medidas(pasillo_v=2.0))
    assert grande["largo"] - chico["largo"] == pytest.approx(8 * 0.8)
    assert grande["margen"] == 1.1


def test_sql_es_una_transaccion():
    texto = sql(construir(Medidas()))
    assert texto.splitlines()[1] == "begin;" and texto.rstrip().endswith("commit;")
    assert "'auditorio-demo'" in texto


def test_georreferencia_opcional():
    s = construir(Medidas())
    assert "'auditorio-demo', 'Auditorio de la hackathon', 31.0, 13.8, 0.7, " in sql(s)
    assert ", null, 0.0);" in sql(s)
    assert "'SRID=4326;POINT(-70.6 -33.42)', 90.0);" in sql(s, (-33.42, -70.6), 90.0)
