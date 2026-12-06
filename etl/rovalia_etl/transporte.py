"""Transporte público para `ruta_transporte`: Metro y micros desde el GTFS de DTPM (Red Movilidad).

python -m rovalia_etl.transporte [--zip RUTA]

Modelo por frecuencias (no por horario): cada línea y sentido es un *patrón* (su secuencia de paradas en el
área), con el tiempo entre paradas de un viaje típico de día hábil y la espera media (mitad del intervalo
entre 7:00 y 21:00). El grafo se suma al peatonal:

    nodo de calle ──acceso── parada ──subir (espera)──► parada del patrón ──viaje──► … ──bajar──► parada

Los nodos y aristas del transporte tienen ids negativos (los de la calle son ids de OSM, positivos).
"""
from __future__ import annotations

import argparse
import io
import logging
import os
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd
import psycopg
import requests
from dotenv import load_dotenv
from shapely.geometry import LineString, Point
from shapely.ops import substring

from .config import BBOX, CACHE_DIR

log = logging.getLogger(__name__)

URL_GTFS = "https://www.dtpm.cl/descargas/gtfs/GTFS_20261114_v2.zip"
# Subidas promedio por parada o estación y media hora (validaciones Bip!, abril 2026), de dtpm.cl.
URL_SUBIDAS = "https://www.dtpm.cl/descargas/modelos_y_matrices/Subidas_Paradero_Estacion_2026.04_v3.xlsx"
TIPOS_DIA = {"laboral": "monday", "sabado": "saturday", "domingo": "sunday"}
# El índice se normaliza contra este percentil de cada modo (laboral): ese nivel y más es "colapsada" (1).
PERCENTIL_LLENO = 0.95
USER_AGENT = "Mozilla/5.0 (compatible; RovaliaBot/0.1)"
# Ventana del día hábil para el intervalo típico entre buses o trenes.
DESDE_S, HASTA_S = 7 * 3600, 21 * 3600
# Margen alrededor del área: una micro que sale del área un par de cuadras sigue siendo la misma.
MARGEN = 0.01
MODOS = {"1": "metro", "3": "bus", "0": "tren", "2": "tren"}

BASE_PARADA = 1_000_000
BASE_PATRON = 10_000_000
POR_PATRON = 1_000


def segundos(hora: str) -> int:
    """'25:03:10' → 90190 (GTFS permite horas sobre 24)."""
    h, m, s = (int(x) for x in str(hora).strip().split(":"))
    return h * 3600 + m * 60 + s


def en_area(lat: float, lon: float, margen: float = MARGEN) -> bool:
    min_lat, min_lon, max_lat, max_lon = BBOX
    return min_lat - margen <= lat <= max_lat + margen and min_lon - margen <= lon <= max_lon + margen


def corridas(seq: list, dentro) -> list[list]:
    """Partes consecutivas de `seq` que cumplen `dentro`, de al menos 2 elementos."""
    salida, actual = [], []
    for x in seq:
        if dentro(x):
            actual.append(x)
        else:
            if len(actual) >= 2:
                salida.append(actual)
            actual = []
    if len(actual) >= 2:
        salida.append(actual)
    return salida


def intervalo_frecuencias(filas: pd.DataFrame) -> float | None:
    """Intervalo medio (s) ponderado por el tiempo de cada franja dentro de la ventana de día hábil."""
    total = peso = 0.0
    for f in filas.itertuples():
        a, b = max(segundos(f.start_time), DESDE_S), min(segundos(f.end_time), HASTA_S)
        if b > a:
            total += (b - a) * float(f.headway_secs)
            peso += b - a
    return total / peso if peso else None


def intervalo_salidas(salidas: list[int]) -> float | None:
    """Intervalo medio (s) a partir de las salidas de los viajes con horario fijo (Metro)."""
    dentro = sorted(s for s in salidas if DESDE_S <= s < HASTA_S)
    if len(dentro) < 2:
        return None
    return (HASTA_S - DESDE_S) / len(dentro)


@dataclass
class Patron:
    id: int
    linea: str
    sentido: int
    destino: str
    espera_s: float
    accesible: bool
    paradas: list[str] = field(default_factory=list)
    tiempos: list[float] = field(default_factory=list)  # segundos de cada parada a la siguiente
    geoms: list[LineString] = field(default_factory=list)


def nombre_parada(nombre: str, stop_id: str = "") -> str:
    """
    Nombre de una parada de micro para decirlo: 'PC155-Parada 1 / (M) Tobalaba' → 'Metro Tobalaba, parada 1';
    'Parada / Omnium' → 'Omnium'; 'Avenida Tobalaba / esq. Carmen Sylva' → 'Avenida Tobalaba esquina Carmen Sylva'.
    """
    n = nombre.strip()
    if stop_id and n.startswith(stop_id + "-"):
        n = n[len(stop_id) + 1:]
    n = re.sub(r"\(M\)\s*", "Metro ", n)
    m = re.match(r"^Parada\s*(\d+)?\s*/\s*(.+)$", n, re.I)
    if m:
        n = m.group(2).strip() + (f", parada {m.group(1)}" if m.group(1) else "")
    n = re.sub(r"\s*/\s*esq\.\s*", " esquina ", n, flags=re.I)
    n = re.sub(r"\s*/\s*", " y ", n)
    return re.sub(r"\s+", " ", n).strip()


def normalizar(nombre: str) -> str:
    """'Los Domínicos' → 'LOS DOMINICOS' (para cruzar estaciones de Metro por nombre)."""
    sin_tildes = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]+", " ", sin_tildes.upper()).strip()


def vehiculos_por_media_hora(viajes: list[str], frecuencias, salidas: dict[str, int]) -> list[float]:
    """Trenes o micros que salen en cada media hora (48), con frecuencias o con la salida de cada viaje."""
    v = [0.0] * 48
    for t in viajes:
        if t in frecuencias.groups:
            for f in frecuencias.get_group(t).itertuples():
                a, b, h = segundos(f.start_time), segundos(f.end_time), float(f.headway_secs)
                for k in range(48):
                    ka, kb = k * 1800, (k + 1) * 1800
                    # Horas sobre 24 (servicio nocturno) se pliegan al día.
                    for desplazo in (0, 86400):
                        solape = min(b - desplazo, kb) - max(a - desplazo, ka)
                        if solape > 0:
                            v[k] += solape / h
        elif t in salidas:
            v[(salidas[t] // 1800) % 48] += 1
    return v


def afluencia(g: dict[str, pd.DataFrame], subidas: pd.DataFrame, lineas_area: set[str]) -> pd.DataFrame:
    """
    Índice de afluencia (0 a 1) por línea, sentido, tipo de día y media hora.

    Para cada línea y sentido: subidas de todas sus paradas en esa media hora (una parada que comparten varias
    líneas se reparte entre ellas), divididas por los vehículos que pasan y por el número de paradas (subidas por
    vehículo y parada). Se normaliza contra el percentil 95 de cada modo en día laboral. Es una estimación de la
    carga, no un conteo de pasajeros a bordo.
    """
    routes, trips, stops = g["routes"].set_index("route_id"), g["trips"], g["stops"].set_index("stop_id")
    cal = g["calendar"]
    st = g["stop_times"]
    primeras = st.sort_values(["trip_id", "stop_sequence"], key=lambda c: c.astype(int) if c.name == "stop_sequence" else c)
    salidas = {t: segundos(h) for t, h in primeras.groupby("trip_id", sort=False)["departure_time"].first().items()}
    frecuencias = g["frequencies"].groupby("trip_id")

    def clave(stop_id: str) -> str | None:
        if stop_id not in stops.index:
            return None
        padre = stops.at[stop_id, "parent_station"]
        if padre:  # andén de Metro → nombre de la estación
            return "M:" + normalizar(stops.at[padre, "stop_name"]) if padre in stops.index else None
        return "B:" + stop_id

    # Paradas (completas, no solo las del área) de cada línea y sentido, con su viaje típico de día hábil.
    habiles = set(cal.loc[cal["monday"] == "1", "service_id"])
    por_viaje = {k: list(v.sort_values("stop_sequence", key=lambda c: c.astype(int))["stop_id"])
                 for k, v in st[st["trip_id"].isin(set(trips.loc[trips["service_id"].isin(habiles), "trip_id"]))].groupby("trip_id")}
    lineas: dict[tuple[str, int], list[str]] = {}
    for (route_id, sentido), grupo in trips[trips["service_id"].isin(habiles)].groupby(["route_id", "direction_id"]):
        if route_id not in lineas_area:
            continue
        tipicos = [t for t in grupo["trip_id"] if t in por_viaje]
        if tipicos:
            claves = [clave(s) for s in max((por_viaje[t] for t in tipicos), key=len)]
            lineas[(route_id, int(sentido))] = list(dict.fromkeys(c for c in claves if c))

    # Subidas por clave, tipo de día y media hora; repartidas entre las líneas que pasan por la parada.
    sub = subidas.copy()
    sub["tipo_dia"] = sub["Tipo_dia"].map(lambda x: normalizar(str(x)).lower())
    es_metro = sub["Modo"].str.upper() == "METRO"
    sub["clave"] = ("B:" + sub["Paradero Usuario"].astype(str)).where(~es_metro, "M:" + sub["Paradero"].map(lambda x: normalizar(str(x))))
    sub["media_hora"] = sub["Media_hora"].map(lambda t: (t.hour * 2 + t.minute // 30) if hasattr(t, "hour") else int(segundos(str(t)) // 1800))
    tabla = sub.groupby(["clave", "tipo_dia", "media_hora"])["Subidas_Promedio"].sum()
    # Cuántas líneas (de todo el sistema que pasa por el área) comparten cada parada: en el área basta.
    comparten: dict[str, int] = {}
    for claves in lineas.values():
        for c in claves:
            comparten[c] = comparten.get(c, 0) + 1
    disponibles = set(tabla.index.get_level_values(0))
    filas = []
    for (route_id, sentido), claves in lineas.items():
        modo = MODOS.get(routes.at[route_id, "route_type"])
        con_dato = [c for c in claves if c in disponibles]
        for tipo, dia in TIPOS_DIA.items():
            servicios = set(cal.loc[cal[dia] == "1", "service_id"])
            viajes = list(trips.loc[(trips["route_id"] == route_id) & (trips["direction_id"] == str(sentido))
                                    & trips["service_id"].isin(servicios), "trip_id"])
            vehiculos = vehiculos_por_media_hora(viajes, frecuencias, salidas)
            for k in range(48):
                total = sum(float(tabla.get((c, tipo, k), 0.0)) / comparten[c] for c in con_dato)
                # Metro: los dos sentidos comparten las subidas de la estación; se reparten por mitades.
                if modo == "metro":
                    total /= 2
                x = total / vehiculos[k] / max(1, len(claves)) if vehiculos[k] >= 0.5 else None
                filas.append({"linea_id": route_id, "sentido": sentido, "tipo_dia": tipo, "media_hora": k,
                              "subidas": round(total, 1), "vehiculos": round(vehiculos[k], 1), "x": x, "modo": modo,
                              "paradas": len(claves), "con_dato": len(con_dato)})
    df = pd.DataFrame(filas)
    for modo, grupo in df.groupby("modo"):
        tope = grupo.loc[grupo["tipo_dia"] == "laboral", "x"].dropna().quantile(PERCENTIL_LLENO)
        df.loc[grupo.index, "indice"] = (grupo["x"] / tope).clip(upper=1.0).round(3) if tope else None
    return df


def leer_subidas(xlsx: Path) -> pd.DataFrame:
    cache = xlsx.with_suffix(".parquet")
    if cache.exists():
        return pd.read_parquet(cache)
    d = pd.read_excel(xlsx, sheet_name=None, dtype={"Paradero": str, "Paradero Usuario": str})
    hoja = next(v for k, v in d.items() if k.upper().startswith("SUBIDAS"))
    hoja.to_parquet(cache)
    return hoja


def leer(zip_path: Path) -> dict[str, pd.DataFrame]:
    with zipfile.ZipFile(zip_path) as z:
        def t(nombre: str, **kw) -> pd.DataFrame:
            return pd.read_csv(io.BytesIO(z.read(nombre)), dtype=str, keep_default_na=False, **kw)
        return {
            "routes": t("routes.txt"),
            "trips": t("trips.txt"),
            "stops": t("stops.txt"),
            "frequencies": t("frequencies.txt"),
            "calendar": t("calendar.txt"),
            "shapes": t("shapes.txt"),
            "stop_times": t("stop_times.txt", usecols=["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"]),
        }


def construir(g: dict[str, pd.DataFrame]):
    routes, trips, stops = g["routes"], g["trips"], g["stops"]
    habiles = set(g["calendar"].loc[g["calendar"]["monday"] == "1", "service_id"])
    trips = trips[trips["service_id"].isin(habiles)]

    stops = stops.set_index("stop_id")
    # Andenes de Metro → su estación (parent_station): se sube y se combina en la estación.
    def parada_de(stop_id: str) -> str:
        padre = stops.at[stop_id, "parent_station"] if stop_id in stops.index else ""
        return padre or stop_id

    st = g["stop_times"][g["stop_times"]["trip_id"].isin(set(trips["trip_id"]))].copy()
    st["orden"] = st["stop_sequence"].astype(int)
    st = st.sort_values(["trip_id", "orden"])
    por_viaje = {k: v for k, v in st.groupby("trip_id", sort=False)}

    shapes = g["shapes"].copy()
    shapes["orden"] = shapes["shape_pt_sequence"].astype(int)
    formas = {
        k: LineString(list(zip(v.sort_values("orden")["shape_pt_lon"].astype(float), v.sort_values("orden")["shape_pt_lat"].astype(float))))
        for k, v in shapes.groupby("shape_id")
    }
    frecuencias = g["frequencies"].groupby("trip_id")

    def coord(stop_id: str) -> tuple[float, float]:
        s = stops.loc[stop_id]
        return float(s["stop_lat"]), float(s["stop_lon"])

    lineas, patrones, usadas = [], [], set()
    rutas = routes.set_index("route_id")
    for (route_id, sentido), grupo in trips.groupby(["route_id", "direction_id"]):
        modo = MODOS.get(rutas.at[route_id, "route_type"])
        if not modo or modo == "tren":
            continue
        # Viaje típico: el de la forma más común, con más paradas.
        forma = grupo["shape_id"].mode().iloc[0]
        candidatos = grupo[grupo["shape_id"] == forma]["trip_id"]
        tipico = max(candidatos, key=lambda t: len(por_viaje.get(t, ())))
        filas = por_viaje.get(tipico)
        if filas is None or len(filas) < 2:
            continue
        # Espera: con frecuencias (micros) o con las salidas de cada viaje (Metro).
        intervalo = None
        con_frec = [t for t in grupo["trip_id"] if t in frecuencias.groups]
        if con_frec:
            intervalo = intervalo_frecuencias(pd.concat([frecuencias.get_group(t) for t in con_frec]))
        if intervalo is None:
            salidas = [segundos(por_viaje[t]["departure_time"].iloc[0]) for t in grupo["trip_id"] if t in por_viaje]
            intervalo = intervalo_salidas(salidas)
        if intervalo is None:
            continue  # no pasa en día hábil entre 7 y 21

        ids = list(filas["stop_id"])
        horas = [segundos(h) for h in filas["departure_time"]]
        llegadas = [segundos(h) for h in filas["arrival_time"]]
        indices = list(range(len(ids)))
        tramos = corridas(indices, lambda i: ids[i] in stops.index and en_area(*coord(ids[i])))
        linea_forma = formas.get(forma)
        destino = (grupo["trip_headsign"].mode().iloc[0] or "").strip()
        accesible = (grupo["wheelchair_accessible"] == "1").mean() >= 0.5 or modo == "metro"
        for corrida in tramos:
            p = Patron(len(patrones) + 1, route_id, int(sentido), destino, intervalo / 2, bool(accesible))
            for i in corrida:
                p.paradas.append(parada_de(ids[i]))
            for a, b in zip(corrida, corrida[1:]):
                p.tiempos.append(max(20.0, float(llegadas[b] - horas[a])))
                p.geoms.append(_tramo_forma(linea_forma, coord(ids[a]), coord(ids[b])))
            # Dos andenes seguidos de la misma estación (no pasa, pero por si acaso) no son un viaje.
            if len(set(p.paradas)) < 2:
                continue
            patrones.append(p)
            usadas.update(p.paradas)
        if any(p.linea == route_id for p in patrones) and route_id not in {l["id"] for l in lineas}:
            r = rutas.loc[route_id]
            lineas.append({
                "id": route_id, "nombre": r["route_short_name"] or route_id, "descripcion": r["route_long_name"],
                "modo": modo, "color": "#" + (r["route_color"] or "666666"),
            })

    paradas = []
    for i, sid in enumerate(sorted(usadas)):
        s = stops.loc[sid]
        wb = s["wheelchair_boarding"]
        es_metro = s["location_type"] == "1"
        nombre = s["stop_name"] if es_metro else nombre_parada(s["stop_name"], sid)
        paradas.append({
            "id": sid, "nombre": nombre.strip(), "lat": float(s["stop_lat"]), "lon": float(s["stop_lon"]),
            "modo": "metro" if es_metro else "bus",
            "accesible": "si" if wb == "1" else "no" if wb == "2" else "desconocido",
            "grafo_id": -(BASE_PARADA + i),
        })
    return lineas, patrones, paradas


def _tramo_forma(forma: LineString | None, a: tuple[float, float], b: tuple[float, float]) -> LineString:
    """El trozo de la forma de la línea entre dos paradas (lat, lon); si no calza, la recta."""
    pa, pb = Point(a[1], a[0]), Point(b[1], b[0])
    recta = LineString([pa, pb])
    if forma is None:
        return recta
    da, db = forma.project(pa), forma.project(pb)
    if db <= da or forma.distance(pa) > 0.002 or forma.distance(pb) > 0.002:
        return recta
    trozo = substring(forma, da, db)
    return trozo if isinstance(trozo, LineString) and len(trozo.coords) >= 2 else recta


def aristas(patrones: list[Patron], paradas: list[dict]):
    """Aristas del transporte: subir, viaje y bajar (el acceso desde la calle se calcula en SQL)."""
    grafo = {p["id"]: p["grafo_id"] for p in paradas}
    salida = []
    n = 0
    for p in patrones:
        nodo = lambda k: -(BASE_PATRON + p.id * POR_PATRON + k)  # noqa: E731
        for k, parada in enumerate(p.paradas):
            if k < len(p.paradas) - 1:
                n += 1
                salida.append((-n, grafo[parada], nodo(k), "subir", p.espera_s, p.id, parada, None))
            if k > 0:
                n += 1
                salida.append((-n, nodo(k), grafo[parada], "bajar", 0.0, p.id, parada, None))
        for k, (t, geom) in enumerate(zip(p.tiempos, p.geoms)):
            n += 1
            salida.append((-n, nodo(k), nodo(k + 1), "viaje", t, p.id, p.paradas[k + 1], geom.wkt))
    return salida


def cargar(conn: psycopg.Connection, lineas, patrones, paradas, filas_aristas, origen: str, af: pd.DataFrame | None = None):
    with conn.cursor() as cur:
        cur.execute("truncate transporte_afluencia, transporte_aristas, transporte_patrones, transporte_paradas, transporte_lineas cascade")
        cur.executemany(
            "insert into transporte_lineas (id, nombre, descripcion, modo, color) values (%s, %s, %s, %s, %s)",
            [(l["id"], l["nombre"], l["descripcion"], l["modo"], l["color"]) for l in lineas])
        cur.executemany(
            """insert into transporte_paradas (id, nombre, geom, modo, accesible, grafo_id)
               values (%s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s)""",
            [(p["id"], p["nombre"], p["lon"], p["lat"], p["modo"], p["accesible"], p["grafo_id"]) for p in paradas])
        cur.executemany(
            """insert into transporte_patrones (id, linea_id, sentido, destino, espera_s, accesible, paradas)
               values (%s, %s, %s, %s, %s, %s, %s)""",
            [(p.id, p.linea, p.sentido, p.destino, p.espera_s, p.accesible, p.paradas) for p in patrones])
        cur.executemany(
            """insert into transporte_aristas (id, source, target, tipo, segundos, patron_id, parada_id, geom)
               values (%s, %s, %s, %s, %s, %s, %s, ST_GeomFromText(%s, 4326))""",
            filas_aristas)
        if af is not None:
            filas = af.dropna(subset=["indice"])
            cur.executemany(
                """insert into transporte_afluencia (linea_id, sentido, tipo_dia, media_hora, indice, subidas, vehiculos)
                   values (%s, %s, %s, %s, %s, %s, %s)""",
                [(r.linea_id, r.sentido, r.tipo_dia, r.media_hora, float(r.indice), float(r.subidas), float(r.vehiculos))
                 for r in filas.itertuples()])
        # Cada parada se une al nodo de calle más cercano (hasta 150 m) con dos aristas de acceso.
        cur.execute("select privado.unir_paradas_a_calles()")
        cur.execute("insert into transporte_fuente (id, origen, cargado_en) values (1, %s, now()) "
                    "on conflict (id) do update set origen = excluded.origen, cargado_en = excluded.cargado_en", (origen,))
    conn.commit()


def descargar(destino: Path, url: str = URL_GTFS) -> Path:
    if destino.exists():
        return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=300)
    r.raise_for_status()
    destino.write_bytes(r.content)
    return destino


def main(argv: list[str] | None = None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--zip", type=Path, default=CACHE_DIR / "gtfs" / Path(URL_GTFS).name)
    ap.add_argument("--subidas", type=Path, default=CACHE_DIR / "afluencia" / Path(URL_SUBIDAS).name)
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO)
    load_dotenv(Path(__file__).parents[1] / ".env")
    zip_path = descargar(a.zip)
    g = leer(zip_path)
    lineas, patrones, paradas = construir(g)
    filas = aristas(patrones, paradas)
    print(f"GTFS {zip_path.name}: {len(lineas)} líneas, {len(patrones)} patrones, {len(paradas)} paradas, {len(filas)} aristas")
    af = afluencia(g, leer_subidas(descargar(a.subidas, URL_SUBIDAS)), {l["id"] for l in lineas})
    cobertura = af.drop_duplicates(["linea_id", "sentido"])
    print(f"Afluencia: {len(cobertura)} líneas y sentidos; paradas con dato de subidas: "
          f"{cobertura['con_dato'].sum()} de {cobertura['paradas'].sum()}")
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        cargar(conn, lineas, patrones, paradas, filas, zip_path.name, af)
        with conn.cursor() as cur:
            cur.execute("select count(*) filter (where nodo_id is not null), count(*) from transporte_paradas")
            unidas, total = cur.fetchone()
    print(f"Paradas unidas a la red peatonal: {unidas} de {total}")


if __name__ == "__main__":
    main()
