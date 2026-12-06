"""ruta_recinto sobre el salón de la demo, con el seed generado (medidas por defecto).

Corre en una transacción que se revierte. Si las migraciones del recinto aún no están aplicadas en la base
de DATABASE_URL, las aplica dentro de la misma transacción.

Medidas por defecto: R1 (escenario) → R6 (fondo) en línea recta son 28,2 m por el pasillo central.
"""
from pathlib import Path

import psycopg
import pytest

from rovalia_etl.salon import Medidas, construir, sql

RAIZ = Path(__file__).parents[2]
MIGRACIONES = RAIZ / "supabase" / "migrations"


@pytest.fixture
def salon(db):
    for funcion, archivo in (("public.ruta_recinto(text,text,text,text)", "20261206000016_recinto.sql"),
                             ("public.capa_recinto(text)", "20261206000017_recinto_georef.sql")):
        if db.execute("select to_regprocedure(%s)", (funcion,)).fetchone()[0] is None:
            db.execute((MIGRACIONES / archivo).read_text(encoding="utf-8"))
    if not db.execute("select prosrc like '%%baliza_previa%%' from pg_proc where proname = 'ruta_recinto'").fetchone()[0]:
        db.execute((MIGRACIONES / "20261206000018_recinto_avisos_por_puesto.sql").read_text(encoding="utf-8"))
    if db.execute("select to_regprocedure('public.normalizar_recinto(text)')").fetchone()[0] is None:
        db.execute((MIGRACIONES / "20261206000021_recinto_lugares.sql").read_text(encoding="utf-8"))
    seed = "\n".join(l for l in sql(construir(Medidas())).splitlines() if l not in ("begin;", "commit;"))
    db.execute(seed)
    return db


def ruta(db, origen, destino, perfil):
    return db.execute("select ruta_recinto('auditorio-demo', %s, %s, %s)", (origen, destino, perfil)).fetchone()[0]


def activar(db, codigo, activa):
    db.execute("update recinto_zonas set activa = %s where recinto_id = 'auditorio-demo' and codigo = %s", (activa, codigo))


def codigos(lista):
    return [x["codigo"] for x in lista]


def aviso(r, codigo):
    return next(a for a in r["avisos"] if a["codigo"] == codigo)


def test_sin_accidente_normal_va_derecho_y_neuro_esquiva_el_ruido(salon):
    activar(salon, "accidente-a28", False)
    n = ruta(salon, "R1", "R6", "normal")
    assert n["balizas"] == ["R1", "R2", "R4", "R5", "R6"]
    assert n["largo_m"] == pytest.approx(28.2)
    # La congestión cubre A31 y A32: el aviso se da en A32 (libre), el primero que se ve, después de R5.
    a = aviso(n, "congestion-a31")
    assert (a["puesto"], a["lugar"], a["baliza_previa"]) == ("A32", None, "R5")
    e = aviso(n, "ruido-a34")
    assert (e["puesto"], e["lugar"], e["baliza_previa"]) == ("A34", "Electro Chispa", "R4")

    # neuro baja un pasillo para no pasar junto a Empanadas La Fonda (A24) ni Electro Chispa (A34).
    q = ruta(salon, "R1", "R6", "neuro")
    assert q["largo_m"] == pytest.approx(36.6)
    assert q["balizas"] == ["R1", "R14", "R4", "R6"]
    assert {"congestion-a31", "ruido-a24", "ruido-a34"} <= set(codigos(q["evitadas"]))
    refugio = aviso(q, "protocolo-a36")
    assert refugio["refugio"] and (refugio["puesto"], refugio["lugar"], refugio["baliza_previa"]) == ("A36", "Enfermería", "R14")


def test_el_accidente_corta_el_pasillo_central_para_todos(salon):
    for perfil in ("normal", "neuro", "silla", "mayor", "ciego"):
        r = ruta(salon, "R1", "R6", perfil)
        assert "error" not in r, perfil
        assert "accidente-a28" in codigos(r["evitadas"]), perfil
        assert r["largo_m"] > 28.2, perfil
    # normal rodea por el pasillo de abajo del central (R14, R15) y cruza la congestión de A31.
    n = ruta(salon, "R1", "R6", "normal")
    assert n["largo_m"] == pytest.approx(32.4)
    assert n["balizas"] == ["R1", "R14", "R15", "R6"]
    assert aviso(n, "congestion-a31")["baliza_previa"] == "R15"
    a = aviso(n, "protocolo-a36")
    assert (a["puesto"], a["lugar"]) == ("A36", "Enfermería")
    # neuro rodea por el pasillo de más abajo, lejos de Electro Chispa (A34).
    q = ruta(salon, "R1", "R6", "neuro")
    assert q["largo_m"] == pytest.approx(36.6)
    assert q["balizas"] == ["R1", "R10", "R9", "R6"]
    assert "ruido-a34" in codigos(q["evitadas"])


def test_avisos_en_orden_y_con_su_puesto(salon):
    r = ruta(salon, "R13", "R6", "normal")
    distancias = [a["a_m"] for a in r["avisos"]]
    assert distancias == sorted(distancias)
    assert all(a["puesto"] and a["baliza_previa"] for a in r["avisos"])
    # Un local que es zona se anuncia en su propio puesto, con su nombre.
    for a in r["avisos"]:
        if a["codigo"].startswith(("protocolo-", "ruido-")):
            assert a["puesto"] == a["codigo"].split("-")[1].upper() and a["lugar"], a


def test_destino_por_puesto_por_nombre_y_errores(salon):
    assert "error" not in ruta(salon, "R1", "A47", "neuro")
    assert "error" not in ruta(salon, "r1", " a13 ", "silla")
    # Por el nombre del local, sin importar mayúsculas ni tildes: llega al nodo de acceso de su puesto.
    x, y = salon.execute("select ST_X(n.geom), ST_Y(n.geom) from recinto_puestos p "
                         "join recinto_nodos n on n.id = p.nodo_acceso "
                         "where p.recinto_id = 'auditorio-demo' and p.codigo = 'A5'").fetchone()
    pelu = ruta(salon, "R1", "peluqueria calma", "neuro")
    assert (pelu["puntos"][-1]["x"], pelu["puntos"][-1]["y"]) == (pytest.approx(x), pytest.approx(y))
    llegada = aviso(pelu, "protocolo-a5")
    assert (llegada["puesto"], llegada["lugar"]) == ("A5", "Peluquería Calma")
    assert "error" not in ruta(salon, "CAFÉ AROMO", "R6", "normal")
    assert ruta(salon, "R1", "Z99", "normal") == {"error": "punto_desconocido", "codigo": "Z99"}
    assert ruta(salon, "R1", "Café Inexistente", "normal")["error"] == "punto_desconocido"
    assert ruta(salon, "R1", "R1", "normal")["largo_m"] == 0
    assert ruta(salon, "R1", "R6", "normal") != ruta(salon, "R6", "R1", "normal")  # puntos al revés
    with pytest.raises(psycopg.errors.RaiseException, match="perfil_invalido"):
        ruta(salon, "R1", "R6", "corredor")


def test_anon_puede_leer_el_plano_y_pedir_ruta(salon):
    salon.execute("set local role anon")
    plano = salon.execute("select plano_recinto('auditorio-demo')").fetchone()[0]
    assert (len(plano["nodos"]), len(plano["tramos"]), len(plano["puestos"]), len(plano["zonas"])) == (56, 97, 63, 14)
    a5 = next(p for p in plano["puestos"] if p["codigo"] == "A5")
    assert (a5["nombre"], a5["categoria"]) == ("Peluquería Calma", "Peluquería")
    assert ruta(salon, "R1", "R6", "neuro")["balizas"][0] == "R1"
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        activar(salon, "accidente-a28", False)


def test_sin_salida_da_sin_ruta(salon):
    salon.execute("update recinto_zonas set geom = 'POLYGON((0 0,31 0,31 13.8,0 13.8,0 0))' "
                  "where recinto_id = 'auditorio-demo' and codigo = 'accidente-a28'")
    assert ruta(salon, "R1", "R6", "normal") == {"error": "sin_ruta"}


def test_sin_georreferencia(salon):
    assert salon.execute("select capa_recinto('auditorio-demo')").fetchone()[0] == {"error": "sin_georreferencia"}
    assert ruta(salon, "R1", "R2", "normal")["puntos"][0]["lat"] is None


def test_georreferencia_rota_y_traslada(salon):
    # El fondo del salón hacia el este (giro 90): x crece al este y y ("hacia abajo") al sur.
    salon.execute("update recintos set origen = 'SRID=4326;POINT(-70.6 -33.42)', giro_grados = 90 "
                  "where id = 'auditorio-demo'")
    p = ruta(salon, "R1", "R2", "normal")["puntos"][0]  # R1 = (2,2 ; 6,9)
    assert p["lon"] > -70.6 and p["lat"] < -33.42
    este, sur, total = salon.execute(
        "select ST_Distance('SRID=4326;POINT(-70.6 -33.42)'::geography, ST_SetSRID(ST_MakePoint(%(lon)s, -33.42), 4326)::geography),"
        "       ST_Distance('SRID=4326;POINT(-70.6 -33.42)'::geography, ST_SetSRID(ST_MakePoint(-70.6, %(lat)s), 4326)::geography),"
        "       ST_Distance('SRID=4326;POINT(-70.6 -33.42)'::geography, ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326)::geography)",
        p).fetchone()
    assert este == pytest.approx(2.2, abs=0.05) and sur == pytest.approx(6.9, abs=0.05)
    assert total == pytest.approx((2.2**2 + 6.9**2) ** 0.5, abs=0.05)

    capa = salon.execute("select capa_recinto('auditorio-demo')").fetchone()[0]
    capas = [f["properties"]["capa"] for f in capa["features"]]
    assert (capas.count("puesto"), capas.count("zona"), capas.count("baliza")) == (63, 14, 15)
    assert any(f["properties"].get("categoria") == "Peluquería" for f in capa["features"])
