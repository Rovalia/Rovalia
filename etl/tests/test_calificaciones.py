"""Calificaciones de Rovalia (spec §6.3): RLS, una por persona y lugar, reportes y resumen público."""
import json
import uuid

import psycopg
import pytest

from conftest import ZONA_TEST

# Las escrituras directas quedan cerradas (migración 20): los tests corren con ella aplicada.
pytestmark = pytest.mark.usefixtures("escritura_solo_por_rpc")

LAT0, LON0 = ZONA_TEST
PUNTO = f"SRID=4326;POINT({LON0} {LAT0})"


def _usuario(db):
    uid = str(uuid.uuid4())
    db.execute("insert into auth.users(id, aud, role, email) values (%s, 'authenticated', 'authenticated', %s)",
               (uid, f"{uid}@test.rovalia"))
    return uid


def _como(db, uid):
    """Simula la sesión de PostgREST: rol y claims del JWT (uid None → anon)."""
    db.execute("reset role")
    rol = "authenticated" if uid else "anon"
    claims = {"sub": uid, "role": rol} if uid else {"role": rol}
    db.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    db.execute(f"set local role {rol}")


def _calificar(db, clave="test:cafe", entrada="si", bano="no", protocolo="no_se", ruido=2, comentario=None):
    return db.execute("select calificar(%s, %s, %s, %s, %s::smallint, %s)",
                      (clave, entrada, bano, protocolo, ruido, comentario)).fetchone()[0]


def _resumen(db, clave="test:cafe"):
    return db.execute("select resumen_calificaciones(%s)", (clave,)).fetchone()[0]


@pytest.fixture
def lugares_test(db):
    db.execute("insert into lugares(id,clave,tipo,nombre,geom,fuente) values "
               "(-201,'test:cafe','comercio','Café test',%s,'test'),"
               "(-202,'test:asc','ascensor','Ascensor test',%s,'test')", (PUNTO, PUNTO))
    return db


def test_calificar_y_resumen(lugares_test):
    db = lugares_test
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    _calificar(db, entrada="si", ruido=1, comentario="Rampa en la entrada")
    _como(db, u2)
    _calificar(db, entrada="no", ruido=3)
    _como(db, None)
    r = _resumen(db)
    assert r["n"] == 2
    assert r["entrada_silla"] == {"si": 1, "no": 1, "no_se": 0}
    assert r["bano_accesible"] == {"si": 0, "no": 2, "no_se": 0}
    assert r["ruido_medio"] == 2
    assert [c["texto"] for c in r["comentarios"]] == ["Rampa en la entrada"]


def test_una_por_persona_reemplaza(lugares_test):
    db = lugares_test
    _como(db, _usuario(db))
    _calificar(db, entrada="no", comentario="antes")
    _calificar(db, entrada="si", comentario="después")
    r = _resumen(db)
    assert r["n"] == 1
    assert r["entrada_silla"]["si"] == 1 and r["entrada_silla"]["no"] == 0
    assert [c["texto"] for c in r["comentarios"]] == ["después"]


def test_anon_no_califica(lugares_test):
    db = lugares_test
    _como(db, None)
    with pytest.raises(psycopg.errors.RaiseException, match="no_autenticado"):
        _calificar(db)


def test_no_edita_ajena(lugares_test):
    db = lugares_test
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    _calificar(db, entrada="si", comentario="mía")
    _como(db, u2)
    # RLS: la fila ajena no es visible para delete (0 filas afectadas); update directo no hay.
    assert db.execute("delete from calificaciones").rowcount == 0
    with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():  # savepoint
        db.execute("update calificaciones set entrada_silla = 'no'")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into calificaciones(clave, usuario_id, entrada_silla) values ('test:cafe', %s, 'no')", (u1,))


def test_no_cambia_reportes_ni_oculta(lugares_test):
    db = lugares_test
    _como(db, _usuario(db))
    _calificar(db, comentario="x")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("update calificaciones set oculta = false, reportes = 0")


def test_tipo_no_calificable(lugares_test):
    db = lugares_test
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.RaiseException, match="clave_desconocida"):
        _calificar(db, clave="test:asc")


def test_clave_inexistente(lugares_test):
    db = lugares_test
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.RaiseException, match="clave_desconocida"):
        _calificar(db, clave="test:no-existe")


def test_tres_reportes_ocultan(lugares_test):
    db = lugares_test
    autor, *otros = [_usuario(db) for _ in range(4)]
    _como(db, autor)
    _calificar(db, comentario="ofensivo")
    _como(db, None)
    cid = _resumen(db)["comentarios"][0]["id"]  # el front reporta con el id que da el resumen
    for i, u in enumerate(otros):
        _como(db, u)
        db.execute("select reportar_calificacion(%s)", (cid,))
        db.execute("select reportar_calificacion(%s)", (cid,))  # repetir no suma
        db.execute("reset role")
        reportes, oculta = db.execute("select reportes, oculta from calificaciones where id = %s", (cid,)).fetchone()
        assert reportes == i + 1
        assert oculta == (i + 1 >= 3)
    _como(db, None)
    r = _resumen(db)
    assert r["comentarios"] == []


def test_resumen_sin_usuario_id(lugares_test):
    db = lugares_test
    uid = _usuario(db)
    _como(db, uid)
    _calificar(db, comentario="hola")
    _como(db, None)
    texto = json.dumps(_resumen(db))
    assert uid not in texto and "usuario_id" not in texto
    # El id de la calificación (no de la persona) va para poder reportar desde la ficha.
    assert set(_resumen(db)["comentarios"][0]) == {"id", "texto", "creado_en"}


def test_anon_no_lee_tabla(lugares_test):
    db = lugares_test
    _como(db, None)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("select * from calificaciones")
