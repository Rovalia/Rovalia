"""Escritura en Supabase en una sola transacción: si algo falla, queda la carga anterior."""
from __future__ import annotations

import json
import math

import psycopg
from psycopg import sql

COLUMNAS = {
    "nodos": ["id", "geom", "kerb", "semaforo_sonoro", "tactil"],
    "tramos": ["id", "source", "target", "geom", "largo_m", "pendiente_pct", "ruido", "ruido_fuente",
               "aglomeracion", "accesible_silla", "motivo_no_accesible", "banca_cerca", "osm_id"],
    "lugares": ["id", "clave", "tipo", "nombre", "geom", "es_safepoint", "atributos", "fuente", "google_place_id"],
    "relaciones": ["origen_id", "destino_tipo", "destino_id", "tipo", "atributos"],
}
ENTEROS = {"id", "source", "target", "osm_id", "origen_id", "destino_id"}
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


def cargar(conn: psycopg.Connection, nodos, tramos, lugares, relaciones, esquema: str = "public") -> dict[str, int]:
    tablas = {"nodos": nodos, "tramos": tramos, "lugares": lugares, "relaciones": relaciones}
    esq = sql.Identifier(esquema)
    try:
        with conn.cursor() as cur:
            # delete y no truncate: truncate toma ACCESS EXCLUSIVE y la API quedaría esperando el lock
            # (y cortando por statement_timeout) durante toda la recarga. Con delete, los lectores
            # siguen viendo la carga anterior hasta el commit.
            for t in ("relaciones", "tramos", "lugares", "nodos"):
                cur.execute(sql.SQL("delete from {}.{}").format(esq, sql.Identifier(t)))
            for t in ORDEN_CARGA:
                cols = COLUMNAS[t]
                q = sql.SQL("copy {}.{} ({}) from stdin").format(
                    esq, sql.Identifier(t), sql.SQL(", ").join(map(sql.Identifier, cols)))
                with cur.copy(q) as cp:
                    for fila in _filas(tablas[t], cols):
                        cp.write_row(fila)
            # Las marcas del relevamiento en terreno (y los caminos grabados) se vuelven a aplicar
            # sobre los tramos recién cargados, en la misma transacción.
            if esquema == "public":
                cur.execute("select to_regprocedure('privado.reaplicar_relevamiento()') is not null")
                if cur.fetchone()[0]:
                    cur.execute("select privado.reaplicar_relevamiento()")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return {t: len(tablas[t]) for t in ORDEN_CARGA}
