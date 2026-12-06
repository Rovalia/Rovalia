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
from conftest import A, B, ZONA_TEST as ZONA  # noqa: E402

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


# --- Task 7: capas, puntos de falla, safepoint más cercano -------------------
from conftest import LAT0, LON0, M_LAT, M_LON, _ln, _pt, insertar_tramo  # noqa: E402

CAJA = (LAT0 - 0.005, LON0 - 0.005, LAT0 + 0.005, LON0 + 0.005)


def rpc(db, fn, *args):
    marcas = ",".join(["%s"] * len(args))
    return db.execute(f"select {fn}({marcas})", args).fetchone()[0]


def test_ruta_devuelve_costo(db, grafo_dos_caminos):
    assert ruta(db, "silla")["costo"] == pytest.approx(100, rel=0.05)


def test_capas_filtra_por_bbox(db):
    db.execute("insert into lugares(id,tipo,nombre,geom,es_safepoint,atributos,fuente) values "
               "(-201,'parada','Dentro',%s,false,'{\"wheelchair_boarding\":\"accessible\"}','test'),"
               "(-202,'banca','Fuera',%s,false,'{}','test')",
               (_pt((LAT0, LON0)), _pt((LAT0 + 0.02, LON0))))
    fc = rpc(db, "capas", *CAJA)
    assert fc["type"] == "FeatureCollection"
    props = [f["properties"] for f in fc["features"]]
    assert [p["nombre"] for p in props] == ["Dentro"]
    assert props[0]["wheelchair_boarding"] == "accessible" and props[0]["id"] == -201


def test_puntos_falla_excluye_si(db):
    pts = {-301: (LAT0, LON0), -302: (LAT0, LON0 + 50 * M_LON), -303: (LAT0, LON0 + 100 * M_LON), -304: (LAT0, LON0 + 150 * M_LON)}
    for i, p in pts.items():
        db.execute("insert into nodos(id,geom,kerb) values (%s,%s,%s)", (i, _pt(p), "raised" if i == -304 else None))
    for i, (s, t), acc in [(-301, (-301, -302), "si"), (-302, (-302, -303), "no"), (-303, (-303, -304), "desconocido")]:
        insertar_tramo(db, i, s, t, pts[s], pts[t], 50, {"accesible_silla": acc})
    fc = rpc(db, "puntos_falla", *CAJA)
    tramos = [f["properties"] for f in fc["features"] if f["properties"]["capa"] == "tramo"]
    nodos = [f["properties"] for f in fc["features"] if f["properties"]["capa"] == "nodo"]
    assert sorted(t["accesible_silla"] for t in tramos) == ["desconocido", "no"]
    assert nodos == [{"capa": "nodo", "id": -304, "motivo": "sin_rebaje"}]


def test_bbox_muy_grande(db):
    for fn in ("capas", "puntos_falla"):
        with pytest.raises(psycopg.errors.RaiseException, match="bbox_muy_grande"):
            rpc(db, fn, -33.5, -70.7, -33.3, -70.5)
        db.rollback()


def test_safepoint_cercano_elige_por_ruta(db):
    # O en el centro. Al este, a 100 m, N1 por un tramo ruidoso; junto a N1 un parque.
    # Al oeste, a 200 m, N2 por una calle tranquila; junto a N2 una biblioteca.
    O, N1, N2 = (LAT0, LON0), (LAT0, LON0 + 100 * M_LON), (LAT0, LON0 - 200 * M_LON)
    db.execute("insert into nodos(id,geom) values (-401,%s),(-402,%s),(-403,%s)", (_pt(O), _pt(N1), _pt(N2)))
    insertar_tramo(db, -401, -401, -402, O, N1, 100, {"ruido": 1.0, "aglomeracion": 1.0})
    insertar_tramo(db, -402, -401, -403, O, N2, 200, {"ruido": 0.0})
    db.execute("insert into lugares(id,tipo,nombre,geom,es_safepoint,fuente) values "
               "(-401,'parque','Ruidoso',%s,true,'test'),(-402,'biblioteca','Tranquila',%s,true,'test')",
               (_pt((N1[0] + 20 * M_LAT, N1[1])), _pt((N2[0] + 20 * M_LAT, N2[1]))))
    r = rpc(db, "safepoint_cercano", *O)
    assert r["safepoint"]["nombre"] == "Tranquila" and r["safepoint"]["tipo"] == "biblioteca"
    assert set(r["safepoint"]) == {"id", "nombre", "tipo", "lat", "lon"}
    assert r["ruta"]["largo_m"] == pytest.approx(200, rel=0.05)


def test_safepoint_lejano(db):
    assert rpc(db, "safepoint_cercano", *ZONA) == {"error": "sin_safepoint"}


def test_authenticated_puede_llamar(db, grafo_dos_caminos):
    db.execute("set local role authenticated")
    assert "error" not in rpc(db, "safepoint_cercano", *A)
    assert rpc(db, "capas", *CAJA)["type"] == "FeatureCollection"


# --- Auditoría (Task 8): límites y permisos ----------------------------------
def test_ruta_muy_lejos(db):
    lejos = (LAT0, LON0 + 12_000 * M_LON)   # 12 km al este
    db.execute("insert into nodos(id,geom) values (-501,%s),(-502,%s)", (_pt((LAT0, LON0)), _pt(lejos)))
    assert ruta_entre(db, (LAT0, LON0), lejos, "normal") == {"error": "muy_lejos"}


@pytest.mark.parametrize("rol", ["anon", "authenticated"])
@pytest.mark.parametrize("priv", ["TRUNCATE", "REFERENCES", "TRIGGER", "INSERT", "UPDATE", "DELETE"])
def test_roles_api_solo_leen(db, rol, priv):
    for t in ("nodos", "tramos", "lugares", "relaciones"):
        assert db.execute("select has_table_privilege(%s, %s, %s)", (rol, f"public.{t}", priv)).fetchone()[0] is False


# --- Menores de la revisión final ---------------------------------------------
def test_nodo_cercano_mide_en_metros(db):
    # A -34.5° un grado de longitud mide menos que uno de latitud. N_norte está más cerca en grados
    # (0,00140° ≈ 155 m) que N_este (0,00150° ≈ 138 m), pero en metros es al revés.
    P = (LAT0, LON0)
    n_norte = (LAT0 + 0.00140, LON0)
    n_este = (LAT0, LON0 + 0.00150)
    db.execute("insert into nodos(id,geom) values (-601,%s),(-602,%s)", (_pt(n_norte), _pt(n_este)))
    assert rpc(db, "nodo_cercano", *P) == -602


def test_fuera_de_area_gana_a_muy_lejos(db):
    # Un extremo fuera del área y el otro a > 10 km: al usuario le sirve más "fuera del área".
    db.execute("insert into nodos(id,geom) values (-701,%s)", (_pt((LAT0, LON0)),))
    assert ruta_entre(db, (LAT0, LON0), (LAT0, LON0 + 20_000 * M_LON), "normal") == {"error": "fuera_de_area"}


# --- Ticket 01: la ruta silla va por las veredas -------------------------------
# Eje corto (100 m) 'desconocido' con la vereda dibujada aparte; vereda 'probable' de 400 m.
# Sin el castigo ×5, silla tomaría el eje (300 < 480); con él, la vereda (480 < 1500).
@par(corto={"accesible_silla": "desconocido", "eje_con_vereda_aparte": True},
     largo={"accesible_silla": "probable", "largo_m": 400})
def test_silla_toma_la_vereda_y_normal_el_eje(db, grafo_dos_caminos):
    silla, normal = ruta(db, "silla"), ruta(db, "normal")
    assert silla["largo_m"] == pytest.approx(400, rel=0.05)
    assert silla["tramos_probables"] == 2 and silla["tramos_desconocidos"] == 0
    assert normal["largo_m"] == pytest.approx(100, rel=0.05)
    assert normal["tramos_probables"] == 0 and normal["tramos_desconocidos"] == 1


def test_rebaje_alto_en_la_esquina_no_corta_la_vereda(db):
    # Vereda O—E—F (probable) que pasa por la esquina E con rebaje raised; el cruce E—X es 'no'.
    O, E, F, X = (LAT0, LON0), (LAT0, LON0 + 60 * M_LON), (LAT0, LON0 + 120 * M_LON), (LAT0 - 15 * M_LAT, LON0 + 60 * M_LON)
    db.execute("insert into nodos(id,geom,kerb) values (-801,%s,null),(-802,%s,'raised'),(-803,%s,null),(-804,%s,'raised')",
               (_pt(O), _pt(E), _pt(F), _pt(X)))
    insertar_tramo(db, -801, -801, -802, O, E, 60, {"accesible_silla": "probable"})
    insertar_tramo(db, -802, -802, -803, E, F, 60, {"accesible_silla": "probable"})
    insertar_tramo(db, -803, -802, -804, E, X, 15, {"accesible_silla": "no", "motivo_no_accesible": "sin_rebaje"})
    r = ruta_entre(db, O, F, "silla")
    assert r["largo_m"] == pytest.approx(120, rel=0.05) and r["tramos_probables"] == 2
    assert ruta_entre(db, O, X, "silla") == {"error": "sin_ruta"}


# --- Ticket 02: perfil ciego -------------------------------------------------------
@par(corto={"cruce_ciego": "sin_semaforo"}, largo={"cruce_ciego": "sonoro"})
def test_ciego_prefiere_el_cruce_sonoro(db, grafo_dos_caminos):
    ciego = ruta(db, "ciego")
    assert ciego["largo_m"] == pytest.approx(160, rel=0.05)
    # Los dos tramos del camino largo forman un solo cruce sonoro.
    assert ciego["cruces"] == {"sonoro": 1, "semaforo_sin_sonido": 0, "sin_semaforo": 0, "desconocido": 0}
    normal = ruta(db, "normal")
    assert normal["largo_m"] == pytest.approx(100, rel=0.05)
    assert normal["cruces"]["sin_semaforo"] == 1 and normal["cruces"]["sonoro"] == 0


@par(corto={"accesible_silla": "no", "motivo_no_accesible": "escalera", "escalera_sin_pasamanos": True})
def test_ciego_evita_escalera_sin_pasamanos(db, grafo_dos_caminos):
    assert ruta(db, "ciego")["largo_m"] == pytest.approx(160, rel=0.05)


@par(corto={"accesible_silla": "no", "motivo_no_accesible": "escalera", "escalera_sin_pasamanos": False})
def test_ciego_usa_escalera_con_pasamanos(db, grafo_dos_caminos):
    assert ruta(db, "ciego")["largo_m"] == pytest.approx(100, rel=0.05)


def test_cruce_ciego_rechaza_valor_invalido(db):
    db.execute("insert into nodos(id,geom) values (-1,'SRID=4326;POINT(-70.00 -34.50)'),(-2,'SRID=4326;POINT(-70.001 -34.50)')")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("insert into tramos(id,source,target,geom,largo_m,accesible_silla,cruce_ciego) values "
                   "(-1,-1,-2,'SRID=4326;LINESTRING(-70.00 -34.50,-70.001 -34.50)',10,'si','quizas')")
