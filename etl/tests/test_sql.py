import psycopg
import pytest


def test_extensiones_y_tablas(db):
    ext = {r[0] for r in db.execute("select extname from pg_extension")}
    assert {"postgis", "pgrouting"} <= ext
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select to_regclass(%s)", (f"public.{t}",)).fetchone()[0]


def test_accesible_silla_rechaza_valor_invalido(db):
    db.execute("insert into nodos(id,geom) values (-1,'SRID=4326;POINT(-70.00 -34.50)'),(-2,'SRID=4326;POINT(-70.001 -34.50)')")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("insert into tramos(id,source,target,geom,largo_m,accesible_silla) values (-1,-1,-2,'SRID=4326;LINESTRING(-70.00 -34.50,-70.001 -34.50)',10,'quizas')")


def test_anon_puede_leer_pero_no_escribir(db):
    db.execute("set local role anon")
    db.execute("select count(*) from tramos")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into lugares(id,tipo,geom,fuente) values (-1,'banca','SRID=4326;POINT(-70.00 -34.50)','test')")


def test_esquema_de_test_existe(db):
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select to_regclass(%s)", (f"rovalia_test.{t}",)).fetchone()[0]


# --- Task 6: ruta por perfil -------------------------------------------------
from conftest import A, B  # noqa: E402

par = lambda **kw: pytest.mark.parametrize("grafo_dos_caminos", [kw], indirect=True)  # noqa: E731


def ruta_entre(db, o, d, perfil):
    return db.execute("select ruta(%s,%s,%s,%s,%s)", (o[0], o[1], d[0], d[1], perfil)).fetchone()[0]


def ruta(db, perfil):
    return ruta_entre(db, A, B, perfil)


@par(corto={"accesible_silla": "no", "motivo_no_accesible": "escalera"})
def test_silla_evita_escalera(db, grafo_dos_caminos):
    r = ruta(db, "silla")
    assert r["largo_m"] == pytest.approx(160, rel=0.05)
    assert [s["tipo"] for s in r["safepoints"]] == ["parque"]


@par(corto={"accesible_silla": "no"})
def test_normal_toma_el_corto(db, grafo_dos_caminos):
    r = ruta(db, "normal")
    assert r["largo_m"] == pytest.approx(100, rel=0.05)
    assert r["geojson"]["type"] == "FeatureCollection" and len(r["geojson"]["features"]) == 1


@par(corto={"ruido": 1.0, "aglomeracion": 1.0})
def test_neuro_evita_ruido(db, grafo_dos_caminos):
    r = ruta(db, "neuro")
    assert r["largo_m"] == pytest.approx(160, rel=0.05)
    assert r["ruido_medio"] == pytest.approx(0.0)


@par(corto={"pendiente_pct": 12.0, "banca_cerca": False})
def test_mayor_evita_pendiente(db, grafo_dos_caminos):
    assert ruta(db, "mayor")["largo_m"] == pytest.approx(160, rel=0.05)


@par(corto={"accesible_silla": "desconocido"}, largo={"largo_m": 400})
def test_desconocido_penaliza_no_excluye(db, grafo_dos_caminos):
    r = ruta(db, "silla")
    assert r["largo_m"] == pytest.approx(100, rel=0.05) and r["tramos_desconocidos"] >= 1


@par(corto={"accesible_silla": "no"}, largo={"accesible_silla": "no"})
def test_sin_ruta_para_silla(db, grafo_dos_caminos):
    assert ruta(db, "silla") == {"error": "sin_ruta"}


def test_fuera_de_area(db):
    assert db.execute("select ruta(-33.0,-71.5,-33.42,-70.61,'normal')").fetchone()[0] == {"error": "fuera_de_area"}


@par(corto={"pendiente_pct": None, "ruido": None, "aglomeracion": None})
def test_nulos_no_rompen_costo(db, grafo_dos_caminos):
    for perfil in ("mayor", "neuro"):
        r = ruta(db, perfil)
        assert "error" not in r and r["largo_m"] == pytest.approx(100, rel=0.05)


def test_mismo_nodo(db, grafo_dos_caminos):
    r = ruta_entre(db, A, A, "normal")
    assert r["largo_m"] == 0 and r["geojson"]["features"] == []


def test_perfil_invalido(db, grafo_dos_caminos):
    with pytest.raises(psycopg.errors.RaiseException, match="perfil_invalido"):
        ruta(db, "auto")


def test_anon_puede_llamar_ruta(db, grafo_dos_caminos):
    db.execute("set local role anon")
    assert ruta(db, "normal")["largo_m"] == pytest.approx(100, rel=0.05)
