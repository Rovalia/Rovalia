import os
from pathlib import Path

import psycopg
import pytest
from dotenv import load_dotenv

load_dotenv(Path(__file__).parents[1] / ".env")

# Zona sin datos reales: los grafos sintéticos van aquí para que el nodo
# más cercano a un punto de test nunca sea un nodo real.
ZONA_TEST = (-34.50, -70.00)  # lat, lon


def _url():
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL no está en etl/.env")
    # Los tests escriben y bloquean tablas (aunque reviertan): por defecto solo
    # corren contra una base local. Contra otra base hay que pedirlo explícito.
    host = psycopg.conninfo.conninfo_to_dict(url).get("host") or "localhost"
    if host not in ("localhost", "127.0.0.1", "::1") and os.environ.get("ROVALIA_TESTS_EN_PRODUCCION") != "1":
        pytest.skip(f"DATABASE_URL apunta a {host}, no a una base local: se omiten los tests con base. "
                    "Usa una base local (ver supabase/README.md) o ROVALIA_TESTS_EN_PRODUCCION=1.")
    return url


@pytest.fixture
def db():
    conn = psycopg.connect(_url(), autocommit=False)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()


MIGRACIONES = Path(__file__).parents[2] / "supabase" / "migrations"


@pytest.fixture
def escritura_solo_por_rpc(db):
    """Aplica la migración 20 (escrituras solo por RPC) dentro de la transacción del test si la base
    aún no la tiene. El rollback del fixture `db` la deshace: nunca queda aplicada."""
    definer = db.execute("select prosecdef from pg_proc "
                         "where oid = 'public.avisar_peligro(float8,float8,text,text)'::regprocedure").fetchone()[0]
    if not definer:
        db.execute((MIGRACIONES / "20261206000020_escritura_solo_por_rpc.sql").read_text(encoding="utf-8"))
    return db


# --- Grafo sintético para ruta ---------------------------------------------
# A —(corto, 100 m)— B, y A —80 m— C —80 m— B (largo, 160 m). Parque junto a C.
LAT0, LON0 = ZONA_TEST
M_LON = 1 / 91_750   # grados de longitud por metro a -34.5°
M_LAT = 1 / 110_950  # grados de latitud por metro
A = (LAT0, LON0)
B = (LAT0, LON0 + 100 * M_LON)
C = (LAT0 + 62.45 * M_LAT, LON0 + 50 * M_LON)

BASE_TRAMO = dict(accesible_silla="si", ruido=0.0, aglomeracion=0.0, pendiente_pct=0.0, banca_cerca=True)


def _pt(p):
    return f"SRID=4326;POINT({p[1]} {p[0]})"


def _ln(p, q):
    return f"SRID=4326;LINESTRING({p[1]} {p[0]},{q[1]} {q[0]})"


def insertar_tramo(db, id_, s, t, ps, pt, largo_m, attrs):
    a = {**BASE_TRAMO, **attrs}
    db.execute(
        "insert into tramos(id,source,target,geom,largo_m,pendiente_pct,ruido,ruido_fuente,aglomeracion,"
        "accesible_silla,motivo_no_accesible,banca_cerca) values (%s,%s,%s,%s,%s,%s,%s,'estimado_tipo_via',%s,%s,%s,%s)",
        (id_, s, t, _ln(ps, pt), largo_m, a["pendiente_pct"], a["ruido"], a["aglomeracion"],
         a["accesible_silla"], a.get("motivo_no_accesible"), a["banca_cerca"]),
    )


@pytest.fixture
def grafo_dos_caminos(db, request):
    p = getattr(request, "param", {}) or {}
    corto, largo = dict(p.get("corto", {})), dict(p.get("largo", {}))
    largo_m = largo.pop("largo_m", 160)
    db.execute("insert into nodos(id,geom) values (-101,%s),(-102,%s),(-103,%s)", (_pt(A), _pt(B), _pt(C)))
    insertar_tramo(db, -101, -101, -102, A, B, 100, corto)
    insertar_tramo(db, -102, -101, -103, A, C, largo_m / 2, largo)
    insertar_tramo(db, -103, -103, -102, C, B, largo_m / 2, largo)
    db.execute("insert into lugares(id,clave,tipo,nombre,geom,es_safepoint,fuente) values (-101,'test:-101','parque','Parque test',%s,true,'test')",
               (_pt((C[0] + 30 * M_LAT, C[1])),))
    db.execute("insert into relaciones(origen_id,destino_tipo,destino_id,tipo,atributos) values (-101,'nodo',-103,'cerca_de','{\"distancia_m\":30}')")
    return db


# --- mini_red: nodos y tramos sintéticos como los que produce red_a_gdfs ---------
def a_lonlat(x_m, y_m):
    """Metros (este, norte) desde ZONA_TEST → (lon, lat)."""
    return (LON0 + x_m * M_LON, LAT0 + y_m * M_LAT)


@pytest.fixture
def mini_red():
    import geopandas as gpd
    from shapely.geometry import LineString, Point

    pos = {1: (0, 0), 2: (200, 0),      # primary
           3: (0, 10), 4: (200, 10),    # vereda a 10 m
           5: (0, 50), 6: (200, 50),    # vereda a 50 m de toda vía
           7: (500, 500), 8: (520, 500)}  # isla
    nodos = gpd.GeoDataFrame(
        {"id": list(pos), "kerb": [None] * 8, "semaforo_sonoro": [False] * 8, "tactil": [False] * 8},
        geometry=[Point(a_lonlat(*p)) for p in pos.values()], crs="EPSG:4326")
    filas = [  # id, s, t, highway, footway
        (1, 1, 2, "primary", None),
        (2, 3, 4, "footway", "sidewalk"),
        (3, 3, 1, "footway", "crossing"),
        (4, 5, 6, "footway", "sidewalk"),
        (5, 3, 5, "footway", None),          # enlace: la vereda lejana queda conectada
        (6, 4, 6, "steps", None),
        (7, 7, 8, "footway", None),          # tramo suelto
    ]
    tramos = gpd.GeoDataFrame(
        {"id": [f[0] for f in filas], "source": [f[1] for f in filas], "target": [f[2] for f in filas],
         "highway": [f[3] for f in filas], "footway": [f[4] for f in filas],
         "wheelchair": [None] * len(filas), "incline": [None] * len(filas),
         "osm_id": [100 + f[0] for f in filas], "pendiente_pct": [None] * len(filas)},
        geometry=[LineString([a_lonlat(*pos[f[1]]), a_lonlat(*pos[f[2]])]) for f in filas], crs="EPSG:4326")
    tramos["largo_m"] = tramos.to_crs("EPSG:32719").length
    nodos = nodos.rename_geometry("geom")
    tramos = tramos.rename_geometry("geom")
    return nodos, tramos
