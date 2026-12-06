"""Panel principal de Cerca: peligros en el camino, encuesta del trayecto y contactos de emergencia en la ficha."""
import json

import psycopg
import pytest

from conftest import ZONA_TEST
from test_calificaciones import _como, _usuario

# Las escrituras directas quedan cerradas (migración 20): los tests corren con ella aplicada.
pytestmark = pytest.mark.usefixtures("escritura_solo_por_rpc")

LAT0, LON0 = ZONA_TEST
CAJA = (LAT0 - .01, LON0 - .01, LAT0 + .01, LON0 + .01)


def _avisar(db, tipo="obra", descripcion="Vereda cerrada", lat=LAT0, lon=LON0):
    return db.execute("select avisar_peligro(%s, %s, %s, %s)", (lat, lon, tipo, descripcion)).fetchone()[0]


def _peligros(db):
    return db.execute("select peligros(%s, %s, %s, %s)", CAJA).fetchone()[0]["features"]


def test_avisar_y_ver_peligros(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    r = _avisar(db)
    assert r["tipo"] == "obra" and r["descripcion"] == "Vereda cerrada"
    _como(db, u2)
    _avisar(db, tipo="vereda_rota", descripcion="  ")
    _como(db, None)                                   # anon ve los avisos, sin saber de quién son
    feats = _peligros(db)
    assert sorted(f["properties"]["tipo"] for f in feats) == ["obra", "vereda_rota"]
    assert all("usuario_id" not in f["properties"] and f["properties"]["propio"] is not True for f in feats)
    assert [f["properties"]["descripcion"] for f in feats if f["properties"]["tipo"] == "vereda_rota"] == [None]
    _como(db, u1)
    propios = [f["properties"]["tipo"] for f in _peligros(db) if f["properties"]["propio"]]
    assert propios == ["obra"]


def test_obra_dura_mas_que_otros(db):
    _como(db, _usuario(db))
    obra, charco = _avisar(db, tipo="obra"), _avisar(db, tipo="agua")
    dias = db.execute("select extract(day from %s::timestamptz - %s::timestamptz), "
                      "extract(day from %s::timestamptz - %s::timestamptz)",
                      (obra["vence_en"], obra["creado_en"], charco["vence_en"], charco["creado_en"])).fetchone()
    assert dias == (30, 7)


def test_peligros_vencidos_no_se_muestran(db):
    _como(db, _usuario(db))
    pid = _avisar(db)["id"]
    db.execute("reset role")
    db.execute("update peligros set vence_en = now() - interval '1 minute' where id = %s", (pid,))
    _como(db, None)
    assert _peligros(db) == []


def test_avisar_peligro_valida(db):
    uid = _usuario(db)
    _como(db, None)
    # Savepoints (no rollback): así la migración aplicada por el fixture sigue en pie.
    with pytest.raises(psycopg.errors.RaiseException, match="no_autenticado"), db.transaction():
        _avisar(db)
    _como(db, uid)
    with pytest.raises(psycopg.errors.RaiseException, match="peligro_invalido"), db.transaction():
        _avisar(db, tipo="dragon")
    with pytest.raises(psycopg.errors.RaiseException, match="coordenadas_invalidas"):
        _avisar(db, lat=200)


def test_limite_de_avisos_por_dia(db):
    _como(db, _usuario(db))
    for _ in range(20):
        _avisar(db)
    with pytest.raises(psycopg.errors.RaiseException, match="demasiados_avisos"):
        _avisar(db)


def test_quitar_solo_los_propios(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    pid = _avisar(db)["id"]
    _como(db, u2)
    assert db.execute("select quitar_peligro(%s)", (pid,)).fetchone()[0] is False
    _como(db, u1)
    assert db.execute("select quitar_peligro(%s)", (pid,)).fetchone()[0] is True
    assert _peligros(db) == []


def test_anon_no_escribe_peligros_directo(db):
    _como(db, None)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("insert into peligros(tipo, geom) values ('obra', 'SRID=4326;POINT(-70 -34.5)')")


def _valorar(db, llego="si", valoracion=4, perfil="silla", comentario=" Rampa rota en la esquina "):
    return db.execute(
        "select valorar_trayecto(%s, %s, %s, %s, %s, %s, %s, %s, %s::smallint, %s, %s::smallint, %s)",
        (perfil, LAT0, LON0, LAT0 + .001, LON0 + .001, "test:biblio", 180.5, llego, valoracion, "en_parte", 2,
         comentario)).fetchone()[0]


def test_valorar_trayecto_propio(db):
    u1, u2 = _usuario(db), _usuario(db)
    _como(db, u1)
    assert _valorar(db)["id"]
    fila = db.execute("select perfil, llego, valoracion, accesible, ruido, comentario, destino_clave "
                      "from encuestas_trayecto").fetchall()
    assert fila == [("silla", "si", 4, "en_parte", 2, "Rampa rota en la esquina", "test:biblio")]
    _como(db, u2)
    assert db.execute("select count(*) from encuestas_trayecto").fetchone()[0] == 0


@pytest.mark.parametrize("campos", [{"valoracion": 6}, {"llego": "quizas"}, {"perfil": "ciego"}])
def test_valorar_trayecto_valida(db, campos):
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.RaiseException, match="encuesta_invalida"):
        _valorar(db, **campos)


def test_valorar_trayecto_pide_sesion(db):
    _como(db, None)
    with pytest.raises(psycopg.errors.RaiseException, match="no_autenticado"):
        _valorar(db)


def _guardar_ficha(db, contactos, perfil_ruta="silla"):
    db.execute("insert into fichas (alias, necesidades, contactos, perfil_ruta) values ('Alex', 'Espacio.', %s, %s)",
               (json.dumps(contactos), perfil_ruta))


def test_ficha_guarda_contactos_y_perfil(db):
    _como(db, _usuario(db))
    contactos = [{"nombre": "Ana", "telefono": "+56 9 1234 5678", "relacion": "Hermana"},
                 {"nombre": "Sam", "telefono": "226543162"}]
    _guardar_ficha(db, contactos)
    assert db.execute("select contactos, perfil_ruta from fichas").fetchone() == (contactos, "silla")


@pytest.mark.parametrize("contactos", [
    [{"nombre": "Ana", "telefono": "llámame"}],
    [{"nombre": "", "telefono": "123456"}],
    [{"nombre": "Ana", "telefono": "123456", "correo": "x@y.cl"}],
    [{"nombre": "Ana", "telefono": "123456"}] * 6,
    {"nombre": "Ana"},
])
def test_ficha_rechaza_contactos_invalidos(db, contactos):
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.CheckViolation):
        _guardar_ficha(db, contactos)


def test_ficha_rechaza_perfil_desconocido(db):
    _como(db, _usuario(db))
    with pytest.raises(psycopg.errors.CheckViolation):
        _guardar_ficha(db, [], perfil_ruta="ciego")
