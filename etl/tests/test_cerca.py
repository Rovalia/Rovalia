"""Lo que el front de Cerca pide al backend: la ficha de un lugar (`lugar`) y la ficha de apoyo (`fichas`)."""
import json

import psycopg
import pytest

from conftest import ZONA_TEST
from test_calificaciones import _como, _usuario

LAT0, LON0 = ZONA_TEST
PUNTO = f"SRID=4326;POINT({LON0} {LAT0})"

ATRIBUTOS = {
    "categoria": "library", "wheelchair": "yes", "toilets_wheelchair": "no",
    "protocolo": {"sala_calma": True}, "accesibilidad": {"detalle": "Salas de lectura."},
    "contacto": {"telefono": "226543162"}, "pendiente": "Ruido por confirmar.",
    "fuente_url": "https://ejemplo.cl", "estado": "fuente_publica", "verificado_en": None,
    "stop_id": "TB-TOB", "lineas": ["L1"], "interno": "no se expone",
}


@pytest.fixture
def lugar_test(db):
    db.execute("insert into lugares(id,clave,tipo,nombre,geom,fuente,es_safepoint,atributos) values "
               "(-301,'test:biblio','biblioteca','Biblioteca test',%s,'test',true,%s)",
               (PUNTO, json.dumps(ATRIBUTOS)))
    return db


def _lugar(db, clave):
    return db.execute("select lugar(%s)", (clave,)).fetchone()[0]


def test_lugar_devuelve_la_ficha(lugar_test):
    db = lugar_test
    _como(db, None)
    r = _lugar(db, "test:biblio")
    assert r["clave"] == "test:biblio" and r["nombre"] == "Biblioteca test" and r["tipo"] == "biblioteca"
    assert r["es_safepoint"] is True
    assert r["lat"] == pytest.approx(LAT0) and r["lon"] == pytest.approx(LON0)
    assert r["protocolo"] == {"sala_calma": True}
    assert r["accesibilidad"] == {"detalle": "Salas de lectura."}
    assert r["contacto"] == {"telefono": "226543162"} and r["pendiente"] == "Ruido por confirmar."
    assert r["fuente_url"] == "https://ejemplo.cl" and r["estado"] == "fuente_publica"
    assert r["wheelchair"] == "yes" and r["toilets_wheelchair"] == "no" and r["categoria"] == "library"
    assert r["estacion"] == "TB-TOB" and r["lineas"] == ["L1"]
    assert "interno" not in r and "atributos" not in r


def test_lugar_desconocido(db):
    _como(db, None)
    assert _lugar(db, "test:no-existe") == {"error": "sin_lugar"}


def _guardar(db, **campos):
    datos = {"alias": "Alex", "necesidades": "Dame espacio.", **campos}
    cols = ", ".join(datos)
    marcas = ", ".join(["%s"] * len(datos))
    db.execute(f"insert into fichas ({cols}) values ({marcas}) "
               f"on conflict (usuario_id) do update set ({cols}) = ({marcas})",
               list(datos.values()) * 2)


def test_ficha_propia(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    _guardar(db, condicion="Soy autista", permiso_tutor=True, nombre_tutor="Sam")
    _guardar(db, condicion="Soy autista", necesidades="Háblame por escrito.")
    fila = db.execute("select usuario_id::text, alias, necesidades, nombre_tutor from fichas").fetchall()
    assert fila == [(u1, "Alex", "Háblame por escrito.", "Sam")]
    _como(db, u2)
    assert db.execute("select count(*) from fichas").fetchone()[0] == 0   # no ve la de u1
    assert db.execute("update fichas set alias = 'X'").rowcount == 0
    assert db.execute("delete from fichas").rowcount == 0
    _como(db, u1)
    assert db.execute("delete from fichas").rowcount == 1


def test_ficha_no_para_anon(db):
    _como(db, None)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("select * from fichas")


def test_ficha_no_suplanta(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into fichas (usuario_id, alias, necesidades) values (%s, 'A', 'B')", (u2,))


@pytest.mark.parametrize("campos", [
    {"alias": " "}, {"alias": "x" * 51}, {"necesidades": ""}, {"necesidades": "x" * 301},
    {"condicion": "x" * 101}, {"evitar": "x" * 201}, {"permiso_tutor": True},       # permiso sin tutor
])
def test_ficha_invalida(db, campos):
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.CheckViolation):
        _guardar(db, **campos)
