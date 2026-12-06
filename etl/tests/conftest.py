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
    return url


@pytest.fixture
def db():
    conn = psycopg.connect(_url(), autocommit=False)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()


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
    db.execute("insert into lugares(id,tipo,nombre,geom,es_safepoint,fuente) values (-101,'parque','Parque test',%s,true,'test')",
               (_pt((C[0] + 30 * M_LAT, C[1])),))
    db.execute("insert into relaciones(origen_id,destino_tipo,destino_id,tipo,atributos) values (-101,'nodo',-103,'cerca_de','{\"distancia_m\":30}')")
    return db
