"""python -m rovalia_etl.main [--sin-red]

ingesta → transformación → componente principal → validación → carga → resumen de cobertura.
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
from pathlib import Path

import psycopg
from dotenv import load_dotenv

from .carga import cargar
from .config import CACHE_DIR, COMUNAS, DATA_DIR
from .curados import aplicar_curados, cargar_curados, resumen_curados
from .fuentes import SinCache, dem, features_osm, red_osm
from .lugares import TAGS_OSM, lugares_comercio, lugares_osm, marcar_banca_cerca, paradas_croma, unir_lugares
from .metro import ascensores_metro
from .red import agregar_pendiente, calcular_atributos, red_a_gdfs
from .relaciones import cerca_de
from .validar import componente_principal, recortar_a_bbox, recortar_lugares, validar

AMENITY_POIS = ["restaurant", "cafe", "fast_food", "bank", "pharmacy", "bar"]


def _col(gdf, c):
    return gdf[c] if c in gdf.columns else None


def construir(sin_red: bool):
    g = red_osm(COMUNAS, CACHE_DIR, sin_red=sin_red)
    dem_path = dem(CACHE_DIR, sin_red=sin_red)
    print(f"DEM: {dem_path or 'no disponible, pendiente desde incline'}")
    g = agregar_pendiente(g, dem_path)
    nodos, tramos = red_a_gdfs(g)

    pois = features_osm(COMUNAS, {"shop": True, "amenity": AMENITY_POIS}, "pois", CACHE_DIR, sin_red=sin_red)
    filtro = False
    if _col(pois, "shop") is not None:
        filtro = pois["shop"].notna()
    if _col(pois, "amenity") is not None:
        filtro = filtro | pois["amenity"].isin(AMENITY_POIS)
    pois = pois[filtro] if len(pois) else pois

    metro = features_osm(COMUNAS, {"railway": "station"}, "metro", CACHE_DIR, sin_red=sin_red)
    if len(metro) and _col(metro, "station") is not None:
        metro = metro[metro["station"] == "subway"]

    tramos = calcular_atributos(nodos, tramos, pois, metro)
    n_nodos = len(nodos)
    nodos, tramos = recortar_a_bbox(nodos, tramos)
    nodos, tramos = componente_principal(nodos, tramos)
    descartados = n_nodos - len(nodos)

    osm = recortar_lugares(lugares_osm(features_osm(COMUNAS, TAGS_OSM, "lugares", CACHE_DIR, sin_red=sin_red)))
    comercios = recortar_lugares(lugares_comercio(pois))
    # Un objeto OSM que ya es lugar (p. ej. un baño con shop=*) no se repite como comercio.
    comercios = comercios[~comercios["clave"].isin(set(osm["clave"]))] if len(comercios) else comercios
    paradas_metro = recortar_lugares(paradas_croma(DATA_DIR / "paradas_red_movilidad.json"))
    ascensores = recortar_lugares(ascensores_metro(paradas_metro, CACHE_DIR, sin_red=sin_red))
    lugares = unir_lugares(osm, comercios, paradas_metro, ascensores)
    lugares = recortar_lugares(aplicar_curados(lugares, cargar_curados(DATA_DIR / "lugares_curados.json")))
    tramos = marcar_banca_cerca(tramos, lugares)
    relaciones = cerca_de(lugares, nodos)
    return nodos, tramos, lugares, relaciones, descartados


def cobertura(nodos, tramos, lugares, relaciones, descartados) -> str:
    pct = tramos["accesible_silla"].value_counts(normalize=True).mul(100).round(1)
    paradas = lugares[lugares["tipo"] == "parada"]
    acc = sum(a.get("wheelchair_boarding") == "accessible" for a in paradas["atributos"])
    lineas = [
        f"nodos {len(nodos)} · tramos {len(tramos)} · lugares {len(lugares)} · relaciones {len(relaciones)}",
        "tramos accesible_silla: " + ", ".join(f"{k} {v}%" for k, v in pct.items()),
        "motivos 'no': " + ", ".join(f"{k} {v}" for k, v in tramos["motivo_no_accesible"].value_counts().items()),
        "lugares por tipo: " + ", ".join(f"{k} {v}" for k, v in lugares["tipo"].value_counts().items()),
        f"paradas {len(paradas)} · accesibles {acc} ({100 * acc / max(len(paradas), 1):.1f} %)",
        f"pendiente_pct p95 {tramos['pendiente_pct'].quantile(0.95):.1f} · con dato {tramos['pendiente_pct'].notna().mean() * 100:.1f} %",
        f"nodos descartados (fuera del área o en islas): {descartados}",
        "curados: {} (verificados {})".format(*resumen_curados(lugares)),
        f"safepoints {int(lugares['es_safepoint'].sum())}",
    ]
    return "\n".join(lineas)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="rovalia_etl.main")
    ap.add_argument("--sin-red", action="store_true", help="usar solo etl/cache/, sin descargar nada")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.WARNING)
    load_dotenv(Path(__file__).parents[1] / ".env")

    try:
        nodos, tramos, lugares, relaciones, descartados = construir(args.sin_red)
    except SinCache as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1

    problemas = validar(nodos, tramos, lugares, relaciones)
    if problemas:
        print("No se escribe nada. Problemas:", *problemas, sep="\n  - ", file=sys.stderr)
        return 1

    url = os.environ.get("DATABASE_URL")
    if not url:
        print("ERROR: falta DATABASE_URL en etl/.env", file=sys.stderr)
        return 1
    with psycopg.connect(url, autocommit=False) as conn:
        n = cargar(conn, nodos, tramos, lugares, relaciones)
    print("Cargado:", n)
    print(cobertura(nodos, tramos, lugares, relaciones, descartados))
    return 0


if __name__ == "__main__":
    sys.exit(main())
