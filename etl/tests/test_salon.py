"""Generador del seed del salón (sin base de datos)."""
import pytest

from rovalia_etl.salon import BALIZAS, CATALOGO, RESERVADOS, Medidas, asignar_lugares, construir, etiqueta, sql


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


def test_lugares_al_azar_espaciados_y_siempre_iguales():
    s = construir(Medidas())
    con_local = [p for p in s["puestos"] if p["nombre"]]
    nombres = [p["nombre"] for p in con_local]
    assert len(nombres) == 19 and len(set(nombres)) == len(nombres)
    assert len(nombres) <= sum(len(n) for _, n, _ in CATALOGO) / 2 + 1  # a lo más la mitad del catálogo
    assert not {p["codigo"] for p in con_local} & RESERVADOS
    # Ningún par de locales pegados en la fila ni frente a frente cruzando un pasillo.
    for i, a in enumerate(con_local):
        for b in con_local[i + 1:]:
            (ax0, ay0, ax1, ay1), (bx0, by0, bx1, by1) = a["rect"], b["rect"]
            dx, dy = max(bx0 - ax1, ax0 - bx1, 0), max(by0 - ay1, ay0 - by1, 0)
            assert (dx > 0 and dy > 0) or max(dx, dy) >= 1.5, (a["codigo"], b["codigo"])
    pelu = next(p for p in s["puestos"] if p["nombre"] == "Peluquería Calma")
    assert pelu["codigo"] == "A5" and pelu["protocolo"] == "si"
    # Misma semilla, mismo reparto; otra semilla, otro.
    assert asignar_lugares(s["puestos"]) == asignar_lugares(s["puestos"])
    assert asignar_lugares(s["puestos"], semilla=1) != asignar_lugares(s["puestos"])


def test_cada_local_con_protocolo_o_ruidoso_es_una_zona_de_su_puesto():
    s = construir(Medidas())
    zonas = {z["codigo"]: z for z in s["zonas"]}
    for p in s["puestos"]:
        if p["protocolo"] == "si":
            z = zonas[f"protocolo-{p['codigo'].lower()}"]
            assert (z["tipo"], z["rect"]) == ("lugar_con_protocolo", p["rect"]) and p["nombre"] in z["mensaje"]
        elif p["protocolo"] == "ruido":
            z = zonas[f"ruido-{p['codigo'].lower()}"]
            assert (z["tipo"], z["rect"]) == ("ruido", p["rect"])
    dinamicas = {z["codigo"] for z in s["zonas"] if z["dinamica"]}
    assert dinamicas == {"congestion-a2", "accidente-a28", "congestion-a31"}
    assert "'A5', 'Peluquería Calma', 'Peluquería', 'POLYGON(" in sql(s)


def test_georreferencia_opcional():
    s = construir(Medidas())
    assert "'auditorio-demo', 'Auditorio de la hackathon', 31.0, 13.8, 0.7, " in sql(s)
    assert ", null, 0.0);" in sql(s)
    assert "'SRID=4326;POINT(-70.6 -33.42)', 90.0);" in sql(s, (-33.42, -70.6), 90.0)
