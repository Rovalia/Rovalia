"""Migración 20: la persona escribe peligros, calificaciones y encuestas solo por las RPC.

Todo corre en la transacción del fixture `db`, que se revierte: la migración se aplica dentro del test
(si la base aún no la tiene) y nunca queda en la base de DATABASE_URL.
"""
import psycopg
import pytest

from conftest import ZONA_TEST
from test_calificaciones import _calificar, _como, _usuario
from test_panel import _avisar, _valorar

pytestmark = pytest.mark.usefixtures("escritura_solo_por_rpc")

LAT0, LON0 = ZONA_TEST
PUNTO = f"SRID=4326;POINT({LON0} {LAT0})"


@pytest.fixture
def lugar(db):
    db.execute("insert into lugares(id,clave,tipo,nombre,geom,fuente) values "
               "(-301,'test:cafe','comercio','Café test',%s,'test')", (PUNTO,))
    return db


def _directo_prohibido(db, sql, params=()):
    """El INSERT/UPDATE directo (lo que haría un POST/PATCH a /rest/v1) falla por permisos."""
    with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():  # savepoint
        db.execute(sql, params)


def test_peligros_sin_insert_directo(db):
    uid = _usuario(db)
    _como(db, uid)
    _directo_prohibido(db, "insert into peligros(tipo, geom, vence_en) values ('obra', %s, '2099-01-01')", (PUNTO,))
    _directo_prohibido(db, "insert into peligros(tipo, geom) values ('obra', %s)", (PUNTO,))
    pid = _avisar(db)["id"]
    _directo_prohibido(db, "update peligros set vence_en = '2099-01-01' where id = %s", (pid,))


def test_calificaciones_sin_insert_ni_update_directo(lugar):
    db = lugar
    _como(db, _usuario(db))
    # Sin pasar por calificar: una clave que no existe se habría colado.
    _directo_prohibido(db, "insert into calificaciones(clave, entrada_silla) values ('test:no-existe', 'si')")
    _calificar(db, entrada="si")
    _directo_prohibido(db, "update calificaciones set clave = 'test:no-existe'")
    _directo_prohibido(db, "update calificaciones set entrada_silla = 'no'")


def test_encuestas_sin_insert_directo(db):
    _como(db, _usuario(db))
    _directo_prohibido(db, "insert into encuestas_trayecto(perfil, origen, destino, llego, valoracion) "
                           "values ('silla', 'SRID=4326;POINT(500 500)', 'SRID=4326;POINT(500 500)', 'si', 5)")


def test_rpcs_escriben_a_nombre_de_quien_llama(lugar):
    db = lugar
    uid = _usuario(db)
    _como(db, uid)
    pid = _avisar(db)["id"]
    cid = _calificar(db, comentario="ok")["id"]
    eid = _valorar(db)["id"]
    db.execute("reset role")
    assert db.execute("select usuario_id::text from peligros where id = %s", (pid,)).fetchone()[0] == uid
    assert db.execute("select usuario_id::text from calificaciones where id = %s", (cid,)).fetchone()[0] == uid
    assert db.execute("select usuario_id::text from encuestas_trayecto where id = %s", (eid,)).fetchone()[0] == uid


def test_calificar_no_pisa_la_ajena(lugar):
    db = lugar
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    _calificar(db, entrada="si", comentario="mía")
    _como(db, u2)
    _calificar(db, entrada="no", comentario="tuya")
    db.execute("reset role")
    filas = db.execute("select usuario_id::text, entrada_silla, comentario from calificaciones "
                       "where clave = 'test:cafe' order by comentario").fetchall()
    assert filas == [(u1, "si", "mía"), (u2, "no", "tuya")]


def test_calificar_sigue_validando_clave(lugar):
    db = lugar
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.RaiseException, match="clave_desconocida"):
        _calificar(db, clave="test:no-existe")


def test_valorar_sigue_validando_coordenadas(db):
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.RaiseException, match="coordenadas_invalidas"):
        db.execute("select valorar_trayecto('silla', 500, 500, 0, 0, null, null, 'si', 5::smallint, null, null, null)")


def test_limite_de_avisos_es_por_persona(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    for _ in range(20):
        _avisar(db)
    with pytest.raises(psycopg.errors.RaiseException, match="demasiados_avisos"), db.transaction():
        _avisar(db)
    _como(db, u2)                      # security definer: el conteo sigue siendo solo de quien llama
    assert _avisar(db)["id"]


def test_rpcs_piden_sesion(lugar):
    db = lugar
    _como(db, None)
    for sql in ("select avisar_peligro(-34.5, -70, 'obra', null)",
                "select calificar('test:cafe', 'si', null, null, null::smallint, null)",
                "select valorar_trayecto('silla', -34.5, -70, -34.5, -70, null, null, 'si', 5::smallint, null, null, null)"):
        with pytest.raises(psycopg.errors.RaiseException, match="no_autenticado"), db.transaction():
            db.execute(sql)


def test_vence_en_con_tope(db):
    _como(db, _usuario(db))
    pid = _avisar(db, tipo="obra")["id"]
    db.execute("reset role")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("update peligros set vence_en = creado_en + interval '1 year' where id = %s", (pid,))


def test_rpcs_security_definer_y_sin_execute_publico(db):
    filas = db.execute("""
        select p.proname, p.prosecdef, p.proconfig,
               exists (select 1 from aclexplode(p.proacl) a              -- grantee 0 = PUBLIC
                       where a.grantee = 0 and a.privilege_type = 'EXECUTE'),
               has_function_privilege('anon', p.oid, 'execute'),
               has_function_privilege('authenticated', p.oid, 'execute')
        from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('avisar_peligro', 'calificar', 'valorar_trayecto')""").fetchall()
    assert len(filas) == 3
    for nombre, definer, config, publico, anon, auth in filas:
        assert definer, nombre
        assert "search_path=public, extensions, pg_temp" in config, nombre
        assert (publico, anon, auth) == (False, True, True), nombre
