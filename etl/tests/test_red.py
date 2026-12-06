import geopandas as gpd
import networkx as nx
import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import Point

from conftest import a_lonlat
from rovalia_etl.red import agregar_pendiente, calcular_atributos, red_a_gdfs

VACIO = gpd.GeoDataFrame(geometry=[], crs="EPSG:4326")


def por_id(tramos, i):
    return tramos.set_index("id").loc[i]


def test_ruido_de_vereda_toma_la_via_cercana(mini_red):
    nodos, tramos = mini_red
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert por_id(t, 2)["ruido"] == pytest.approx(0.85)   # a 10 m de la primary
    assert por_id(t, 4)["ruido"] == pytest.approx(0.2)    # a 50 m de toda vía
    assert por_id(t, 1)["ruido"] == pytest.approx(0.85)
    assert set(t["ruido_fuente"]) == {"estimado_tipo_via"}


def test_escalera_y_sin_nulos(mini_red):
    nodos, tramos = mini_red
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert tuple(por_id(t, 6)[["accesible_silla", "motivo_no_accesible"]]) == ("no", "escalera")
    for c in ("ruido", "aglomeracion", "accesible_silla"):
        assert t[c].notna().all(), c
    assert len(t) == len(tramos)


def test_rebaje_alto_en_la_esquina_solo_bloquea_el_cruce(mini_red):
    nodos, tramos = mini_red
    nodos.loc[nodos.id == 3, "kerb"] = "raised"   # nodo 3: une la vereda 2 con el cruce 3
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert tuple(por_id(t, 3)[["accesible_silla", "motivo_no_accesible"]]) == ("no", "sin_rebaje")
    assert por_id(t, 2)["accesible_silla"] == "probable"


def test_eje_con_nodo_de_cruce(mini_red):
    nodos, tramos = mini_red
    nodos["cruce"] = nodos["id"] == 1
    nodos.loc[nodos.id == 1, "kerb"] = "raised"
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert tuple(por_id(t, 1)[["accesible_silla", "motivo_no_accesible"]]) == ("no", "sin_rebaje")


def test_eje_con_vereda_aparte(mini_red):
    nodos, tramos = mini_red
    tramos["sidewalk:both"] = [None] * len(tramos)
    tramos.loc[tramos.id == 1, "sidewalk:both"] = "separate"
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert bool(por_id(t, 1)["eje_con_vereda_aparte"]) is True
    assert not t.set_index("id").drop(index=1)["eje_con_vereda_aparte"].any()


def test_aglomeracion(mini_red):
    nodos, tramos = mini_red
    pois = gpd.GeoDataFrame(geometry=[Point(a_lonlat(100 + i, -20)) for i in range(20)], crs="EPSG:4326")
    metro = gpd.GeoDataFrame(geometry=[Point(a_lonlat(100, -100))], crs="EPSG:4326")
    t = calcular_atributos(nodos, tramos, pois, metro)
    assert por_id(t, 1)["aglomeracion"] == pytest.approx(1.0)   # 20 POIs a 20 m + metro a 100 m
    assert por_id(t, 7)["aglomeracion"] == pytest.approx(0.0)   # lejos de todo
    assert t["aglomeracion"].between(0, 1).all()


def grafo(aristas, nodos_extra=None):
    g = nx.MultiDiGraph(crs="EPSG:4326")
    for n, (x, y, attrs) in (nodos_extra or {}).items():
        g.add_node(n, x=x, y=y, **attrs)
    for u, v, attrs in aristas:
        g.add_edge(u, v, key=0, **attrs)
    return g


def test_red_a_gdfs_colapsa_ida_y_vuelta():
    x1, y1 = a_lonlat(0, 0)
    x2, y2 = a_lonlat(100, 0)
    g = grafo([(10, 20, dict(length=100.0, osmid=[555, 556], highway="footway")),
               (20, 10, dict(length=100.0, osmid=[555, 556], highway="footway"))],
              {10: (x1, y1, {"kerb": "lowered", "traffic_signals:sound": "yes"}),
               20: (x2, y2, {"tactile_paving": "yes"})})
    nodos, tramos = red_a_gdfs(g)
    assert len(tramos) == 1
    t = tramos.iloc[0]
    assert t["id"] == 1 and {t["source"], t["target"]} == {10, 20} and t["osm_id"] == 555
    assert t["largo_m"] == pytest.approx(100.0)
    n = nodos.set_index("id")
    assert n.loc[10, "kerb"] == "lowered" and bool(n.loc[10, "semaforo_sonoro"]) and not bool(n.loc[10, "tactil"])
    assert bool(n.loc[20, "tactil"]) and not bool(n.loc[20, "semaforo_sonoro"])


def test_pendiente_sin_dem_usa_incline():
    x1, y1 = a_lonlat(0, 0)
    x2, y2 = a_lonlat(100, 0)
    g = grafo([(1, 2, dict(length=100.0, incline="8%")), (2, 1, dict(length=100.0, incline="8%"))],
              {1: (x1, y1, {}), 2: (x2, y2, {})})
    g = agregar_pendiente(g, None)
    assert all(d["pendiente_pct"] == 8.0 for _, _, d in g.edges(data=True))


def test_pendiente_con_dem_solo_en_tramos_largos_y_con_tope(tmp_path):
    # DEM 3x3, celdas de 0,002°, que sube 100 m por columna hacia el este.
    lon0, lat0 = -70.003, -34.497
    arr = np.array([[0, 100, 200]] * 3, dtype="float32")
    ruta = tmp_path / "dem.tif"
    with rasterio.open(ruta, "w", driver="GTiff", height=3, width=3, count=1, dtype="float32",
                       crs="EPSG:4326", transform=from_origin(lon0, lat0, 0.002, 0.002)) as d:
        d.write(arr, 1)
    a, b = (-70.002, -34.500), (-70.000, -34.500)    # centros de columnas 0 y 1: ~183 m, +100 m
    c = (-70.002 + 10 / 91_750, -34.500)              # 10 m al este de a, misma celda
    g = grafo([(1, 2, dict(length=183.5)), (1, 3, dict(length=10.0, incline="5%"))],
              {1: (*a, {}), 2: (*b, {}), 3: (*c, {})})
    g = agregar_pendiente(g, ruta)
    assert g.edges[1, 2, 0]["pendiente_pct"] == 25          # 54 % real → tope 25
    assert g.edges[1, 3, 0]["pendiente_pct"] == 5.0         # corto: incline, no el DEM


def test_red_a_gdfs_conserva_sidewalk_y_cruce():
    x1, y1 = a_lonlat(0, 0)
    x2, y2 = a_lonlat(100, 0)
    g = grafo([(10, 20, dict(length=100.0, osmid=1, highway="residential", **{"sidewalk:left": "separate"}))],
              {10: (x1, y1, {"highway": "crossing"}), 20: (x2, y2, {"crossing": "uncontrolled"})})
    nodos, tramos = red_a_gdfs(g)
    n = nodos.set_index("id")
    assert bool(n.loc[10, "cruce"]) and bool(n.loc[20, "cruce"])
    assert tramos.iloc[0]["sidewalk:left"] == "separate"
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert bool(t.iloc[0]["eje_con_vereda_aparte"])


# --- Ticket 02: cruce_ciego y escalera_sin_pasamanos por tramo -------------------
@pytest.mark.parametrize("tipo_nodo, esperado", [
    ("sonoro", "sonoro"), ("semaforo_sin_sonido", "semaforo_sin_sonido"),
    ("sin_semaforo", "sin_semaforo"), (None, "desconocido")])
def test_cruce_ciego_desde_los_nodos(mini_red, tipo_nodo, esperado):
    nodos, tramos = mini_red
    nodos["tipo_cruce"] = None
    nodos.loc[nodos.id == 1, "tipo_cruce"] = tipo_nodo   # el cruce 3 va de 3 a 1
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert por_id(t, 3)["cruce_ciego"] == esperado
    assert por_id(t, 2)["cruce_ciego"] is None            # la vereda no es cruce
    assert por_id(t, 4)["cruce_ciego"] is None


def test_escalera_sin_pasamanos_por_tramo(mini_red):
    nodos, tramos = mini_red
    t = calcular_atributos(nodos, tramos, VACIO, VACIO)
    assert bool(por_id(t, 6)["escalera_sin_pasamanos"]) and not bool(por_id(t, 2)["escalera_sin_pasamanos"])
    tramos["handrail"] = None
    tramos.loc[tramos.id == 6, "handrail"] = "yes"
    assert not bool(por_id(calcular_atributos(nodos, tramos, VACIO, VACIO), 6)["escalera_sin_pasamanos"])


def test_red_a_gdfs_tipo_de_cruce_y_pasamanos():
    x1, y1 = a_lonlat(0, 0)
    x2, y2 = a_lonlat(30, 0)
    g = grafo([(10, 20, dict(length=30.0, osmid=1, highway="steps", handrail="yes"))],
              {10: (x1, y1, {"highway": "traffic_signals", "traffic_signals:sound": "yes"}),
               20: (x2, y2, {"highway": "crossing", "crossing": "zebra"})})
    nodos, tramos = red_a_gdfs(g)
    n = nodos.set_index("id")
    assert n.loc[10, "tipo_cruce"] == "sonoro" and n.loc[20, "tipo_cruce"] == "sin_semaforo"
    assert tramos.iloc[0]["handrail"] == "yes"
