import psycopg
import pytest


def _etiqueta(db, clave, etiqueta, fuente, confianza):
    db.execute("insert into etiquetas_lugar(clave,etiqueta,valor,evidencia,fuente,confianza,modelo) "
               "values (%s,%s,'si','frase citada',%s,%s,'test')", (clave, etiqueta, fuente, confianza))


def test_etiquetas_umbral(db):
    _etiqueta(db, "test:et-1", "rampa", "calificacion", 0.5)
    _etiqueta(db, "test:et-1", "bano_accesible", "osm", 0.8)
    db.execute("set local role anon")
    r = db.execute("select etiquetas_de_lugar('test:et-1')").fetchone()[0]
    assert [e["etiqueta"] for e in r] == ["bano_accesible"]
    assert r[0]["evidencia"] == "frase citada" and r[0]["fuente"] == "osm"
    assert db.execute("select etiquetas_de_lugar('test:no-existe')").fetchone()[0] == []


def test_etiqueta_fuera_de_vocabulario_rechazada(db):
    with pytest.raises(psycopg.errors.CheckViolation):
        _etiqueta(db, "test:et-1", "wifi", "osm", 0.8)


def test_anon_no_escribe_etiquetas(db):
    db.execute("set local role anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        _etiqueta(db, "test:et-1", "rampa", "osm", 0.8)


def test_clasificador_estado_no_es_publico(db):
    db.execute("set local role authenticated")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("select * from clasificador_estado")
