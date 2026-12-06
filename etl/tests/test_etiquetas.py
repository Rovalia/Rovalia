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
    # Tabla de sistema: fuera del esquema que expone PostgREST.
    assert db.execute("select to_regclass('public.clasificador_estado')").fetchone()[0] is None
    db.execute("set local role authenticated")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute("select * from privado.clasificador_estado")


# --- Task C2: funciones del job (solo service role) ---------------------------
USUARIO = "00000000-0000-4000-8000-0000000000c1"


def _lugar(db, id_, clave, atributos="{}"):
    db.execute("insert into lugares(id,clave,tipo,nombre,geom,es_safepoint,atributos,fuente) values "
               "(%s,%s,'parque','Lugar test','SRID=4326;POINT(-70.00 -34.50)',false,%s,'test')", (id_, clave, atributos))


def _textos(db, completo):
    db.execute("set local role service_role")
    r = db.execute("select textos_a_clasificar(%s)", (completo,)).fetchone()[0]
    db.execute("reset role")
    return {x["clave"]: x for x in r}


def test_textos_trae_nombre_y_detalle_del_curado(db):
    _lugar(db, -204, "test:c-204", '{"fuente_url":"https://example.org/lista","accesibilidad":{"detalle":"Casona, baño accesible."}}')
    r = _textos(db, True)["test:c-204"]
    assert r["detalle"] == "Casona, baño accesible."
    assert r["nombre"] == "Lugar test"


def test_textos_incluye_curado_con_solo_detalle(db):
    _lugar(db, -205, "test:c-205", '{"accesibilidad":{"detalle":"Acceso por rampa."}}')
    assert _textos(db, True)["test:c-205"]["detalle"] == "Acceso por rampa."


def test_textos_completo_incluye_osm_y_curado(db):
    _lugar(db, -201, "test:c-201", '{"description":"Tiene rampa","wheelchair:description":"Baño amplio"}')
    _lugar(db, -202, "test:c-202", '{"fuente_url":"https://example.org/protocolo"}')
    _lugar(db, -203, "test:c-203")
    r = _textos(db, True)
    assert r["test:c-201"]["textos"] == [{"fuente": "osm", "texto": "Tiene rampa"}, {"fuente": "osm", "texto": "Baño amplio"}]
    assert r["test:c-202"]["fuente_url"] == "https://example.org/protocolo"
    assert "test:c-203" not in r


def test_textos_incremental_solo_comentarios_nuevos(db):
    if not db.execute("select to_regclass('public.calificaciones')").fetchone()[0]:
        pytest.skip("calificaciones (línea B) no existe")
    db.execute("insert into auth.users(id, email) values (%s, 'c1@test.invalid')", (USUARIO,))
    _lugar(db, -211, "test:c-211", '{"description":"Tiene rampa"}')
    _lugar(db, -212, "test:c-212", '{"description":"Sin comentarios nuevos"}')
    db.execute("update privado.clasificador_estado set ultima_pasada = now() - interval '1 hour'")
    db.execute("insert into calificaciones(clave,usuario_id,comentario,creado_en) values ('test:c-211',%s,'Muy ruidoso a mediodía',now())", (USUARIO,))
    r = _textos(db, False)
    assert "test:c-212" not in r
    assert {"fuente": "calificacion", "texto": "Muy ruidoso a mediodía"} in r["test:c-211"]["textos"]
    db.execute("update calificaciones set oculta = true where clave = 'test:c-211'")
    assert "test:c-211" not in _textos(db, False)


def test_guardar_etiquetas_reemplaza_por_fuente(db):
    _etiqueta(db, "test:c-221", "rampa", "osm", 0.9)
    _etiqueta(db, "test:c-221", "ruidoso", "calificacion", 0.9)
    db.execute("set local role service_role")
    db.execute("select guardar_etiquetas('test:c-221', array['osm'], %s, 'm')",
               ('[{"etiqueta":"ascensor","valor":"no","evidencia":"no hay ascensor","confianza":0.7,"fuente":"osm"}]',))
    filas = db.execute("select etiqueta, fuente from etiquetas_lugar where clave = 'test:c-221' order by 1").fetchall()
    assert filas == [("ascensor", "osm"), ("ruidoso", "calificacion")]
    db.execute("select clasificador_marcar_pasada('2026-12-06T10:00:00Z')")
    db.execute("reset role")
    assert db.execute("select ultima_pasada = '2026-12-06T10:00:00Z' from privado.clasificador_estado").fetchone()[0]


@pytest.mark.parametrize("sql", [
    "select textos_a_clasificar(true)",
    "select guardar_etiquetas('x', array['osm'], '[]', 'm')",
    "select clasificador_marcar_pasada(now())",
    "select programar_job('x', '* * * * *', 'x', '{}'::jsonb)",
])
def test_funciones_del_job_no_son_publicas(db, sql):
    db.execute("set local role authenticated")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.execute(sql)


def test_programar_job_con_cuerpo_valida_funcion(db):
    db.execute("set local role service_role")
    with pytest.raises(psycopg.errors.RaiseException, match="funcion_invalida"):
        db.execute("select programar_job('x', '* * * * *', 'clasificar?completo=1', '{}'::jsonb)")
