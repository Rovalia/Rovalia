"""Transporte público: ruta_transporte (caminata + Metro y micros), afluencia por hora y ascensores; y el ETL del GTFS."""
import json

import pandas as pd
import psycopg
import pytest
from shapely.geometry import LineString

from conftest import M_LAT, M_LON, ZONA_TEST, _ln, _pt, insertar_tramo
from rovalia_etl import transporte as tp

LAT0, LON0 = ZONA_TEST
# Calle recta de 3 km al este, con nodos cada 500 m (ids de test, lejos de los reales).
N = [(LAT0, LON0 + i * 500 * M_LON) for i in range(7)]
NODO = [990_000_000 + i for i in range(7)]
MARTES_11 = "2026-12-08 11:00-03"   # martes (laboral; el feriado no se distingue)
MARTES_18 = "2026-12-08 18:00-03"


def _grafo(db, modo="metro"):
    for i, p in enumerate(N):
        db.execute("insert into nodos(id, geom) values (%s, %s)", (NODO[i], _pt(p)))
    for i in range(6):
        insertar_tramo(db, 990_000_100 + i, NODO[i], NODO[i + 1], N[i], N[i + 1], 500, {})
    # Una línea con dos estaciones: junto al nodo 0 y junto al nodo 6, 4 minutos de viaje y 1 de espera.
    db.execute("insert into transporte_lineas values ('TX', 'LX', 'Línea de prueba', %s, '#123456')", (modo,))
    for pid, gid, i in (("TXA", -990_001, 0), ("TXB", -990_002, 6)):
        db.execute("insert into transporte_paradas (id, nombre, geom, modo, accesible, grafo_id, nodo_id, acceso_m) "
                   "values (%s, %s, %s, %s, 'si', %s, %s, 10)", (pid, "Estación " + pid, _pt(N[i]), modo, gid, NODO[i]))
    db.execute("insert into transporte_patrones values (990001, 'TX', 0, 'Final', 60, true, '{TXA,TXB}')")
    aristas = [
        (-990_010, NODO[0], -990_001, "acceso", 0, 10, None, "TXA", _ln(N[0], N[0])),
        (-990_011, NODO[6], -990_002, "acceso", 0, 10, None, "TXB", _ln(N[6], N[6])),
        (-990_012, -990_001, -990_100, "subir", 60, 0, 990001, "TXA", None),
        (-990_013, -990_100, -990_101, "viaje", 240, 0, 990001, "TXB", _ln(N[0], N[6])),
        (-990_014, -990_101, -990_002, "bajar", 0, 0, 990001, "TXB", None),
    ]
    for a in aristas:
        db.execute("insert into transporte_aristas (id, source, target, tipo, segundos, largo_m, patron_id, parada_id, geom) "
                   "values (%s, %s, %s, %s, %s, %s, %s, %s, %s)", a)


def _afluencia(db, indice):
    for k in range(48):
        db.execute("insert into transporte_afluencia values ('TX', 0, 'laboral', %s, %s, 100, 10)", (k, indice))


def _ruta(db, perfil="normal", salida=MARTES_11, desde=0, hasta=6):
    return db.execute("select ruta_transporte(%s, %s, %s, %s, %s, %s::timestamptz)",
                      (*N[desde], *N[hasta], perfil, salida)).fetchone()[0]


def _modos(r):
    return [e["modo"] for e in r["etapas"]]


def test_combina_caminata_y_metro(db):
    _grafo(db)
    _afluencia(db, 0.3)
    r = _ruta(db)
    assert _modos(r) == ["a_pie", "metro", "a_pie"]
    metro = r["etapas"][1]
    assert metro["linea"] == "LX" and metro["direccion"] == "Final" and metro["paradas"] == 1
    assert metro["desde"]["nombre"] == "Estación TXA" and metro["hasta"]["nombre"] == "Estación TXB"
    assert (metro["espera_min"], metro["viaje_min"]) == (1, 4)
    assert metro["afluencia"] == {"indice": 0.3, "nivel": "baja"}
    assert r["minutos"] == 5 and r["largo_pie_m"] == 20
    modos = {f["properties"]["modo"] for f in r["geojson"]["features"]}
    assert modos == {"a_pie", "metro"}


def test_trayecto_corto_es_a_pie(db):
    _grafo(db)
    r = _ruta(db, hasta=1)                            # 500 m: subir al metro no conviene
    assert _modos(r) == ["a_pie"] and r["largo_m"] == 500


def test_neuro_evita_la_linea_colapsada(db):
    _grafo(db)
    _afluencia(db, 0.9)
    assert "metro" in _modos(_ruta(db, "normal"))
    assert _modos(_ruta(db, "neuro")) == ["a_pie"]


def test_la_afluencia_depende_de_la_hora(db):
    _grafo(db)
    for k in range(48):
        db.execute("insert into transporte_afluencia values ('TX', 0, 'laboral', %s, %s, 100, 10)",
                   (k, 0.95 if k in (35, 36, 37) else 0.2))      # 17:30-19:00 colapsada
    assert "metro" in _modos(_ruta(db, "neuro", MARTES_11))
    assert _modos(_ruta(db, "neuro", MARTES_18)) == ["a_pie"]
    sabado = db.execute("select * from privado.momento('2026-12-12 18:10-03')").fetchone()
    assert sabado == ("sabado", 36)


def test_silla_necesita_todos_los_ascensores(db):
    _grafo(db)
    _afluencia(db, 0.3)
    db.execute("insert into estado_metro (estacion, abierta, ascensores, actualizado_en) values "
               "('TXA', true, %s, now()), ('TXB', true, %s, now())",
               (json.dumps([{"disponible": True}]), json.dumps([{"disponible": True}, {"disponible": True}])))
    assert "metro" in _modos(_ruta(db, "silla"))
    db.execute("update estado_metro set ascensores = %s where estacion = 'TXB'",
               (json.dumps([{"disponible": True}, {"disponible": False}]),))
    assert _modos(_ruta(db, "silla")) == ["a_pie"]
    assert "metro" in _modos(_ruta(db, "normal"))     # sin silla, la estación sirve igual


def test_estacion_cerrada_no_se_usa(db):
    _grafo(db)
    db.execute("insert into estado_metro (estacion, abierta, ascensores, actualizado_en) values ('TXA', false, '[]', now())")
    assert _modos(_ruta(db, "normal")) == ["a_pie"]


def test_perfil_invalido(db):
    with pytest.raises(psycopg.errors.RaiseException, match="perfil_invalido"):
        db.execute("select ruta_transporte(%s, %s, %s, %s, 'auto')", (*N[0], *N[6]))


def test_anon_puede_calcular(db):
    _grafo(db)
    db.execute("set local role anon")
    assert "etapas" in _ruta(db)


def test_niveles_de_afluencia(db):
    niveles = db.execute("select nivel_afluencia(0.1), nivel_afluencia(0.5), nivel_afluencia(0.7), "
                         "nivel_afluencia(0.85), nivel_afluencia(null)").fetchone()
    assert niveles == ("baja", "media", "alta", "muy alta", None)


# --- ETL -------------------------------------------------------------------

def test_segundos_y_corridas():
    assert tp.segundos("25:03:10") == 90190 and tp.segundos("0:00:00") == 0
    assert tp.corridas([1, 2, 9, 3, 4, 5, 9, 6], lambda x: x != 9) == [[1, 2], [3, 4, 5]]


def test_intervalos():
    f = pd.DataFrame([{"start_time": "06:00:00", "end_time": "09:00:00", "headway_secs": "300"},
                      {"start_time": "09:00:00", "end_time": "23:00:00", "headway_secs": "600"}])
    # 7-9: 2 h a 300 s; 9-21: 12 h a 600 s → (2·300 + 12·600) / 14
    assert tp.intervalo_frecuencias(f) == pytest.approx((2 * 300 + 12 * 600) / 14)
    assert tp.intervalo_salidas([tp.DESDE_S + i * 600 for i in range(84)]) == pytest.approx(600)
    assert tp.intervalo_salidas([3600]) is None


def test_vehiculos_por_media_hora():
    frec = pd.DataFrame([{"trip_id": "a", "start_time": "07:00:00", "end_time": "08:00:00", "headway_secs": "600"}]).groupby("trip_id")
    v = tp.vehiculos_por_media_hora(["a", "b", "c"], frec, {"b": 7 * 3600 + 60, "c": 25 * 3600})
    assert v[14] == pytest.approx(3 + 1) and v[15] == pytest.approx(3) and v[2] == 1


def test_normalizar_estaciones():
    assert tp.normalizar("Los Domínicos") == "LOS DOMINICOS"
    assert tp.normalizar("Ñuñoa") == "NUNOA"
    assert tp.normalizar("Chile-España") == "CHILE ESPANA"


def test_tramo_de_la_forma():
    forma = LineString([(0, 0), (0.001, 0), (0.001, 0.001)])
    trozo = tp._tramo_forma(forma, (0, 0.0005), (0.0005, 0.001))       # (lat, lon)
    assert list(trozo.coords) == [(0.0005, 0.0), (0.001, 0.0), (0.001, 0.0005)]
    assert len(tp._tramo_forma(None, (0, 0), (1, 1)).coords) == 2


def test_nombre_de_parada_para_decirlo():
    assert tp.nombre_parada("PC155-Parada 1 / (M) Tobalaba", "PC155") == "Metro Tobalaba, parada 1"
    assert tp.nombre_parada("Parada / Omnium") == "Omnium"
    assert tp.nombre_parada("PC392-Avenida Tobalaba / esq. Carmen Sylva", "PC392") == "Avenida Tobalaba esquina Carmen Sylva"
    assert tp.nombre_parada("Parada 5 / (M) Los Dominicos") == "Metro Los Dominicos, parada 5"
