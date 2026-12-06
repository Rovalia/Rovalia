"""Escritura en Supabase en una sola transacción: si algo falla, queda la carga anterior."""
from __future__ import annotations

import json
import math

import psycopg
from psycopg import sql

COLUMNAS = {
    "nodos": ["id", "geom", "kerb", "semaforo_sonoro", "tactil"],
    "tramos": ["id", "source", "target", "geom", "largo_m", "pendiente_pct", "ruido", "ruido_fuente",
               "aglomeracion", "accesible_silla", "motivo_no_accesible", "banca_cerca", "osm_id",
               "eje_con_vereda_aparte", "cruce_ciego", "escalera_sin_pasamanos"],
    "lugares": ["id", "tipo", "nombre", "geom", "es_safepoint", "atributos", "fuente", "google_place_id"],
    "relaciones": ["origen_id", "destino_tipo", "destino_id", "tipo", "atributos"],
    "metro_andenes": ["stop_id", "estacion", "nombre", "linea", "sentido", "orden", "offset_s", "accesible", "geom"],
}
ENTEROS = {"id", "source", "target", "osm_id", "origen_id", "destino_id", "orden", "offset_s"}
ORDEN_CARGA = ["nodos", "tramos", "lugares", "relaciones"]


def _valor(col: str, v):
    if v is None:
        return None
    if isinstance(v, float) and math.isnan(v):
        return None
    if col == "geom":
        return f"SRID=4326;{v.wkt}"
    if col == "atributos":
        return json.dumps(v if isinstance(v, dict) else {}, ensure_ascii=False)
    if col in ENTEROS:
        return int(v)
    if hasattr(v, "item"):  # escalares de numpy
        return v.item()
    return v


def _filas(df, cols):
    datos = df.reset_index(drop=True)
    for i in range(len(datos)):
        fila = datos.iloc[i]
        yield [_valor(c, fila[c] if c in datos.columns else None) for c in cols]


def _copiar(cur, esq, tabla: str, df) -> None:
    cols = COLUMNAS[tabla]
    q = sql.SQL("copy {}.{} ({}) from stdin").format(
        esq, sql.Identifier(tabla), sql.SQL(", ").join(map(sql.Identifier, cols)))
    with cur.copy(q) as cp:
        for fila in _filas(df, cols):
            cp.write_row(fila)


def cargar_andenes(conn: psycopg.Connection, andenes, esquema: str = "public") -> int:
    """Reemplaza metro_andenes dentro de la transacción en curso (no hace commit)."""
    esq = sql.Identifier(esquema)
    with conn.cursor() as cur:
        cur.execute(sql.SQL("delete from {}.metro_andenes").format(esq))
        _copiar(cur, esq, "metro_andenes", andenes)
    return len(andenes)


def cargar(conn: psycopg.Connection, nodos, tramos, lugares, relaciones, esquema: str = "public",
           andenes=None) -> dict[str, int]:
    tablas = {"nodos": nodos, "tramos": tramos, "lugares": lugares, "relaciones": relaciones}
    esq = sql.Identifier(esquema)
    try:
        if andenes is not None:
            cargar_andenes(conn, andenes, esquema)
        with conn.cursor() as cur:
            # delete y no truncate: truncate toma ACCESS EXCLUSIVE y la API quedaría esperando el lock
            # (y cortando por statement_timeout) durante toda la recarga. Con delete, los lectores
            # siguen viendo la carga anterior hasta el commit.
            for t in ("relaciones", "tramos", "lugares", "nodos"):
                cur.execute(sql.SQL("delete from {}.{}").format(esq, sql.Identifier(t)))
            for t in ORDEN_CARGA:
                _copiar(cur, esq, t, tablas[t])
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    n = {t: len(tablas[t]) for t in ORDEN_CARGA}
    if andenes is not None:
        n["metro_andenes"] = len(andenes)
    return n
