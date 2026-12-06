"""ruta_recinto sobre el salón de la demo, con el seed generado (medidas por defecto).

Corre en una transacción que se revierte. Si la migración del recinto aún no está aplicada en la base
de DATABASE_URL, la aplica dentro de la misma transacción.

Medidas por defecto: R1 (escenario) → R6 (fondo) en línea recta son 28,2 m por el pasillo central.
"""
from pathlib import Path

import psycopg
import pytest

from rovalia_etl.salon import Medidas, construir, sql

RAIZ = Path(__file__).parents[2]
MIGRACION = RAIZ / "supabase" / "migrations" / "20261206000001_recinto.sql"


@pytest.fixture
def salon(db):
    if db.execute("select to_regprocedure('public.ruta_recinto(text,text,text,text)')").fetchone()[0] is None:
        db.execute(MIGRACION.read_text(encoding="utf-8"))
    seed = "\n".join(l for l in sql(construir(Medidas())).splitlines() if l not in ("begin;", "commit;"))
    db.execute(seed)
    return db


def ruta(db, origen, destino, perfil):
    return db.execute("select ruta_recinto('auditorio-demo', %s, %s, %s)", (origen, destino, perfil)).fetchone()[0]


def activar(db, codigo, activa):
    db.execute("update recinto_zonas set activa = %s where recinto_id = 'auditorio-demo' and codigo = %s", (activa, codigo))


def codigos(lista):
    return [x["codigo"] for x in lista]


def test_sin_accidente_normal_va_derecho_y_neuro_esquiva_la_congestion(salon):
    activar(salon, "accidente-a10", False)
    n = ruta(salon, "R1", "R6", "normal")
    assert n["balizas"] == ["R1", "R2", "R4", "R5", "R6"]
    assert n["largo_m"] == pytest.approx(28.2)
    assert "congestion-a31" in codigos(n["avisos"])

    q = ruta(salon, "R1", "R6", "neuro")
    assert q["largo_m"] == pytest.approx(32.4)
    assert "congestion-a31" in codigos(q["evitadas"])
    assert q["costo"] < 28.2 * (1 + 0.6 * 4)


def test_el_accidente_corta_el_pasillo_central_para_todos(salon):
    for perfil in ("normal", "neuro", "silla", "mayor", "ciego"):
        r = ruta(salon, "R1", "R6", perfil)
        assert "error" not in r, perfil
        assert "accidente-a10" in codigos(r["evitadas"]), perfil
        assert r["largo_m"] > 28.2, perfil
    # normal rodea por abajo y cruza la congestión de A31 (32,4 m); neuro rodea por arriba (40,8 m).
    normal = ruta(salon, "R1", "R6", "normal")
    assert normal["largo_m"] == pytest.approx(32.4)
    assert "congestion-a31" in codigos(normal["avisos"])
    n = ruta(salon, "R1", "R6", "neuro")
    assert n["largo_m"] == pytest.approx(40.8)
    assert "R8" in n["balizas"]
    refugios = [a["codigo"] for a in n["avisos"] if a["refugio"]]
    assert "peluqueria" in refugios


def test_avisos_en_orden_de_distancia(salon):
    r = ruta(salon, "R13", "R6", "normal")
    distancias = [a["a_m"] for a in r["avisos"]]
    assert distancias == sorted(distancias)
    assert r["avisos"][0]["codigo"] == "silenciosa-escenario"


def test_destino_por_puesto_y_errores(salon):
    assert "error" not in ruta(salon, "R1", "A47", "neuro")
    assert "error" not in ruta(salon, "r1", " a13 ", "silla")
    assert ruta(salon, "R1", "Z99", "normal") == {"error": "punto_desconocido", "codigo": "Z99"}
    assert ruta(salon, "R1", "R1", "normal")["largo_m"] == 0
    assert ruta(salon, "R1", "R6", "normal") != ruta(salon, "R6", "R1", "normal")  # puntos al revés
    with pytest.raises(psycopg.errors.RaiseException, match="perfil_invalido"):
        ruta(salon, "R1", "R6", "corredor")


def test_anon_puede_leer_el_plano_y_pedir_ruta(salon):
    salon.execute("set local role anon")
    plano = salon.execute("select plano_recinto('auditorio-demo')").fetchone()[0]
    assert (len(plano["nodos"]), len(plano["tramos"]), len(plano["puestos"]), len(plano["zonas"])) == (56, 97, 63, 7)
    assert ruta(salon, "R1", "R6", "neuro")["balizas"][0] == "R1"
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        activar(salon, "accidente-a10", False)


def test_sin_salida_da_sin_ruta(salon):
    salon.execute("update recinto_zonas set geom = 'POLYGON((0 0,31 0,31 13.8,0 13.8,0 0))' "
                  "where recinto_id = 'auditorio-demo' and codigo = 'accidente-a10'")
    assert ruta(salon, "R1", "R6", "normal") == {"error": "sin_ruta"}

