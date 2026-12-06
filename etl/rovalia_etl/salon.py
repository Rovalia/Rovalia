"""Seed del salón de la demo: el auditorio de la hackathon como recinto interior.

python -m rovalia_etl.salon [--puesto-ancho M] [--puesto-fondo M] [--pasillo-v M] [--pasillo-h M]
                            [--escenario M] [--origen LAT LON] [--giro GRADOS] [--salida ARCHIVO]

Escribe un SQL que borra y vuelve a crear el recinto `auditorio-demo` (nodos, tramos, puestos,
zonas). Por defecto lo deja en supabase/seeds/salon_auditorio.sql.

Plano (spec de la demo): el escenario es una franja a la izquierda; a su derecha hay 6 filas de
11 puestos. En cada fila, los 3 primeros y los 3 últimos van pegados; los 5 del medio están
separados por pasillos. Los puestos se numeran en zigzag: fila 1 A1–A8 (los 3 primeros son la
mesa de staff), fila 2 A9–A19 de derecha a izquierda, fila 3 A20–A30, y así hasta A63.

Coordenadas en metros, origen en la esquina de arriba del escenario: x hacia el fondo, y hacia
abajo. Los cruces de pasillos son los nodos del grafo (8 pasillos verticales × 7 horizontales).
Con las medidas reales del salón, vuelve a correrlo con los argumentos.

Lugares: cada puesto lleva un local de nombre inventado (CATALOGO), repartido al azar con una semilla
fija; los que sobran quedan libres. Los locales con protocolo y los ruidosos son zonas de un puesto.

Georreferencia (opcional): --origen es la lat/lon de la esquina de arriba del escenario (el punto 0, 0)
y --giro el rumbo, desde el norte y en sentido horario, de la línea que va del escenario al fondo.
"""
from __future__ import annotations

import argparse
import random
from dataclasses import dataclass
from pathlib import Path

RECINTO = "auditorio-demo"
NOMBRE = "Auditorio de la hackathon"
FILAS, COLUMNAS = 6, 11
# Columnas seguidas de un pasillo vertical (los grupos de 3 de cada punta van pegados).
PASILLO_DESPUES_DE = {2, 3, 4, 5, 6, 7}

# Balizas (QR) en cruces de pasillos: (pasillo vertical, pasillo horizontal).
# Pasillos verticales: 0 = junto al escenario, 1..6 entre columnas, 7 = pared del fondo.
# Pasillos horizontales: 0 = arriba de la fila 1, k = entre la fila k y la k+1, 6 = abajo de la fila 6.
# R2–R5 son los cuatro puntos verdes del boceto; el resto marca los desvíos. R14 y R15 van en el
# pasillo de abajo del central, por donde rodea la ruta normal cuando hay accidente.
BALIZAS = {
    "R1": (0, 3), "R2": (1, 3), "R3": (2, 2), "R4": (4, 3), "R5": (6, 3), "R6": (7, 3),
    "R7": (5, 0), "R8": (7, 0), "R9": (6, 5), "R10": (3, 5), "R11": (5, 1),
    "R12": (0, 1), "R13": (0, 5), "R14": (3, 4), "R15": (6, 4),
}

# Locales de la demo (nombres inventados): (categoría, nombres, protocolo). "si" = con protocolo para personas
# neurodivergentes (zona lugar_con_protocolo, la ruta lo ofrece como refugio); "ruido" = ruidoso y sin
# protocolo (zona de ruido, el perfil neuro lo esquiva); None = sin zona. Se reparten al azar con SEMILLA,
# así el seed sale igual cada vez; los puestos que sobran quedan libres.
CATALOGO = [
    ("Cafetería", ["Café Aromo", "Café del Puerto", "Café Tostado"], None),
    ("Panadería", ["Panadería La Espiga", "Pan de Masa Madre"], None),
    ("Heladería", ["Heladería Glaciar", "Helados Nieve Alta"], None),
    ("Farmacia", ["Farmacia Alerce", "Farmacia del Barrio"], "si"),
    ("Óptica", ["Óptica Mirada", "Óptica Lente Claro"], None),
    ("Librería", ["Librería Página Viva", "Libros del Sur"], "si"),
    ("Papelería", ["Papelería Lápiz Azul"], None),
    ("Juguetería", ["Juguetería Trompo", "Juguetes Volantín"], "ruido"),
    ("Música", ["Discos Vinilo Sur", "Tienda Guitarra Roja"], "ruido"),
    ("Electrónica", ["Electro Chispa", "Mundo Pixel"], "ruido"),
    ("Videojuegos", ["Arcade Ficha", "Gamer Zona"], "ruido"),
    ("Ropa", ["Tienda Telar", "Ropa Lana Fina", "Moda Algodón"], None),
    ("Zapatería", ["Zapatería Paso Firme"], None),
    ("Florería", ["Florería Copihue", "Flores Añañuca"], "si"),
    ("Joyería", ["Joyería Cuarzo"], None),
    ("Perfumería", ["Perfumería Brisa"], None),
    ("Mascotas", ["Mascotas Huella", "Tienda Patitas"], None),
    ("Artesanía", ["Artesanía Greda", "Tejidos Mapu"], "si"),
    ("Barbería", ["Barbería Navaja"], "ruido"),
    ("Comida", ["Sushi Ola", "Completos El Andén", "Empanadas La Fonda", "Pizzería Horno Vivo"], "ruido"),
    ("Jugos", ["Jugos Maqui", "Jugos Frutilla"], None),
    ("Servicios", ["Cajero automático", "Punto de información", "Punto de carga de celulares"], None),
    ("Salud", ["Enfermería", "Sala de lactancia"], "si"),
    ("Tecnología", ["Taller de Robótica", "Impresión 3D"], None),
]
# La peluquería con protocolo es la del boceto: va en uno de estos puestos, también al azar.
PELUQUERIA = ("Peluquería", "Peluquería Calma", "si")
PUESTOS_PELUQUERIA = ["A4", "A5", "A12", "A13"]
# Puestos que no llevan local: son zonas silenciosas.
RESERVADOS = {"A47", "A60"}
# Se usa la mitad del catálogo (de cada tipo de protocolo), para que el salón no quede lleno de nombres.
FRACCION_CATALOGO = 0.5
SEMILLA = 2026
SEVERIDAD_RUIDO = 0.5


def asignar_lugares(puestos: list[dict], semilla: int = SEMILLA) -> dict[str, tuple[str, str, str | None]]:
    """Código de puesto → (categoría, nombre, protocolo). Los puestos que no aparecen quedan libres.

    `puestos`: dicts con `codigo` y `rect`. Dos locales nunca quedan vecinos: ni pegados en la fila ni
    frente a frente cruzando un pasillo (sí en diagonal), así cada uno se distingue en el plano.
    """
    rnd = random.Random(semilla)
    pool = []
    for prot in ("si", "ruido", None):
        grupo = [(cat, n, p) for cat, nombres, p in CATALOGO if p == prot for n in nombres]
        rnd.shuffle(grupo)
        pool += grupo[:round(len(grupo) * FRACCION_CATALOGO)]
    rnd.shuffle(pool)

    rect = {p["codigo"]: p["rect"] for p in puestos}

    def vecinos(a: str, b: str) -> bool:
        (ax0, ay0, ax1, ay1), (bx0, by0, bx1, by1) = rect[a], rect[b]
        dx, dy = max(bx0 - ax1, ax0 - bx1, 0), max(by0 - ay1, ay0 - by1, 0)
        return (dx == 0 or dy == 0) and max(dx, dy) < 1.5  # pegados o frente a frente, no en diagonal

    pelu = rnd.choice(PUESTOS_PELUQUERIA)
    lugares = {pelu: PELUQUERIA}
    candidatos = [p["codigo"] for p in puestos if p["codigo"] != pelu and p["codigo"] not in RESERVADOS]
    rnd.shuffle(candidatos)
    for cod in candidatos:
        if not pool:
            break
        if not any(vecinos(cod, otro) for otro in lugares):
            lugares[cod] = pool.pop()
    return lugares


@dataclass(frozen=True)
class Medidas:
    puesto_ancho: float = 1.8   # a lo largo del salón (eje x)
    puesto_fondo: float = 0.9   # eje y
    pasillo_v: float = 1.2      # pasillos entre columnas y en las puntas
    pasillo_h: float = 1.2      # pasillos entre filas, arriba y abajo
    escenario: float = 1.6      # franja del escenario


def etiqueta(fila: int, col: int) -> str | None:
    """Código del puesto en (fila, columna), 0-indexado; None para la mesa de staff."""
    if fila == 0:
        return None if col < 3 else f"A{col - 2}"
    base = [None, 9, 20, 31, 42, 53][fila]
    return f"A{base + (COLUMNAS - 1 - col) if fila % 2 else base + col}"


def geometria(m: Medidas):
    """x de cada columna, x de cada pasillo vertical, y de cada fila e y de cada pasillo horizontal."""
    col_x, pas_x = [], [m.escenario + m.pasillo_v / 2]
    x = m.escenario + m.pasillo_v
    for c in range(COLUMNAS):
        col_x.append(x)
        x += m.puesto_ancho
        if c in PASILLO_DESPUES_DE:
            pas_x.append(x + m.pasillo_v / 2)
            x += m.pasillo_v
    pas_x.append(x + m.pasillo_v / 2)
    largo = x + m.pasillo_v

    fila_y, pas_y = [], [m.pasillo_h / 2]
    y = m.pasillo_h
    for _ in range(FILAS):
        fila_y.append(y)
        y += m.puesto_fondo
        pas_y.append(y + m.pasillo_h / 2)
        y += m.pasillo_h
    return col_x, pas_x, fila_y, pas_y, largo, y


def construir(m: Medidas) -> dict:
    col_x, pas_x, fila_y, pas_y, largo, ancho = geometria(m)
    nid = lambda i, j: 1 + i * len(pas_y) + j  # noqa: E731
    por_celda = {v: k for k, v in BALIZAS.items()}
    nodos = [dict(id=nid(i, j), x=x, y=y, baliza=por_celda.get((i, j)))
             for i, x in enumerate(pas_x) for j, y in enumerate(pas_y)]
    pos = {n["id"]: (n["x"], n["y"]) for n in nodos}

    tramos = []
    for j in range(len(pas_y)):
        for i in range(len(pas_x) - 1):
            tramos.append((nid(i, j), nid(i + 1, j)))
    for i in range(len(pas_x)):
        for j in range(len(pas_y) - 1):
            tramos.append((nid(i, j), nid(i, j + 1)))
    tramos = [dict(id=k + 1, source=s, target=t,
                   largo_m=abs(pos[s][0] - pos[t][0]) + abs(pos[s][1] - pos[t][1]))
              for k, (s, t) in enumerate(tramos)]

    def rect(f0, f1, c0, c1):
        return (col_x[c0], fila_y[f0], col_x[c1] + m.puesto_ancho, fila_y[f1] + m.puesto_fondo)

    puestos = []
    for f in range(FILAS):
        for c in range(COLUMNAS):
            cod = etiqueta(f, c)
            if cod is None:
                continue
            x0, y0, x1, y1 = rect(f, f, c, c)
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            # Se llega por el cruce más cercano; en empate, el del pasillo de arriba y el más cercano al escenario.
            acceso = min(nodos, key=lambda n: (round(abs(n["x"] - cx) + abs(n["y"] - cy), 6), n["y"], n["x"]))
            puestos.append(dict(codigo=cod, rect=(x0, y0, x1, y1), nodo_acceso=acceso["id"]))

    lugares = asignar_lugares(puestos)
    for p in puestos:
        p["categoria"], p["nombre"], p["protocolo"] = lugares.get(p["codigo"], (None, None, None))

    # Las zonas que se prenden y apagan en la demo, del tamaño de dos puestos en una fila: alcanzan los
    # pasillos de arriba, de abajo y de los costados, así que el accidente igual corta el pasillo central.
    zonas = [
        dict(codigo="congestion-a2", tipo="congestion", nombre="Zona de congestión (A2, A3)",
             rect=rect(0, 0, 4, 5), severidad=0.7, dinamica=True,
             mensaje="Más adelante hay mucha gente. La ruta te lleva por un pasillo más tranquilo."),
        dict(codigo="accidente-a28", tipo="accidente", nombre="Accidente (A28, A29)",
             rect=rect(2, 2, 8, 9), severidad=1, dinamica=True,
             mensaje="Hay un accidente en el pasillo. La ruta lo rodea."),
        dict(codigo="congestion-a31", tipo="congestion", nombre="Zona de congestión (A31, A32)",
             rect=rect(3, 3, 9, 10), severidad=0.6, dinamica=True,
             mensaje="Junto a A31 y A32 se juntó gente. Ve con calma o espera un momento."),
        dict(codigo="silenciosa-a47", tipo="zona_silenciosa", nombre="Zona silenciosa (A47)",
             rect=rect(4, 4, 5, 5), severidad=0, dinamica=False,
             mensaje="En A47 hay una zona silenciosa si necesitas una pausa."),
        dict(codigo="silenciosa-a60", tipo="zona_silenciosa", nombre="Zona silenciosa (A60)",
             rect=rect(5, 5, 3, 3), severidad=0, dinamica=False,
             mensaje="En A60 hay una zona silenciosa si necesitas una pausa."),
        dict(codigo="silenciosa-escenario", tipo="zona_silenciosa", nombre="Zona silenciosa del escenario",
             rect=(0, fila_y[4], m.escenario, ancho), severidad=0, dinamica=False,
             mensaje="Junto al escenario, abajo, hay una zona silenciosa."),
    ]
    # Cada local con protocolo o ruidoso es una zona del tamaño de su puesto.
    for p in puestos:
        cod, nombre = p["codigo"], p["nombre"]
        if p["protocolo"] == "si":
            zonas.append(dict(codigo=f"protocolo-{cod.lower()}", tipo="lugar_con_protocolo", nombre=f"{nombre} ({cod})",
                              rect=p["rect"], severidad=0, dinamica=False,
                              mensaje=f"En {cod} está {nombre}, con protocolo para personas neurodivergentes."))
        elif p["protocolo"] == "ruido":
            zonas.append(dict(codigo=f"ruido-{cod.lower()}", tipo="ruido", nombre=f"{nombre} ({cod}), sin protocolo",
                              rect=p["rect"], severidad=SEVERIDAD_RUIDO, dinamica=False,
                              mensaje=f"En {cod}, {nombre} no tiene protocolo: puede haber ruido."))
    # El margen alcanza el centro de los pasillos que rodean una zona dibujada sobre los puestos.
    margen = round(max(m.pasillo_v, m.pasillo_h) / 2 + 0.1, 2)
    return dict(largo=largo, ancho=ancho, margen=margen, medidas=m,
                nodos=nodos, pos=pos, tramos=tramos, puestos=puestos, zonas=zonas)


def _q(v) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(round(v, 3)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("'", "''") + "'"


def _poly(r) -> str:
    x0, y0, x1, y1 = (round(v, 3) for v in r)
    return f"'POLYGON(({x0} {y0},{x1} {y0},{x1} {y1},{x0} {y1},{x0} {y0}))'"


def sql(s: dict, origen: tuple[float, float] | None = None, giro: float = 0.0) -> str:
    m = s["medidas"]
    geo = f"'SRID=4326;POINT({origen[1]} {origen[0]})'" if origen else "null"
    attrs = ('{"medidas": {' + ", ".join(f'"{k}": {v}' for k, v in m.__dict__.items())
             + '}, "escala": "provisoria hasta medir el salón"}')
    out = [
        f"-- Generado por: python -m rovalia_etl.salon (medidas: {m}). No editar a mano.",
        "begin;",
        f"delete from public.recintos where id = {_q(RECINTO)};",
        "insert into public.recintos (id, nombre, largo_m, ancho_m, margen_zona_m, atributos, origen, giro_grados) values "
        f"({_q(RECINTO)}, {_q(NOMBRE)}, {_q(round(s['largo'], 2))}, {_q(round(s['ancho'], 2))}, "
        f"{_q(s['margen'])}, '{attrs}', {geo}, {_q(float(giro))});",
        "insert into public.recinto_nodos (id, recinto_id, geom, baliza) values",
        ",\n".join(f"  ({n['id']}, {_q(RECINTO)}, 'POINT({round(n['x'], 3)} {round(n['y'], 3)})', {_q(n['baliza'])})"
                   for n in s["nodos"]) + ";",
        "insert into public.recinto_tramos (id, recinto_id, source, target, geom, largo_m) values",
    ]
    lineas = []
    for t in s["tramos"]:
        (x0, y0), (x1, y1) = s["pos"][t["source"]], s["pos"][t["target"]]
        lineas.append(f"  ({t['id']}, {_q(RECINTO)}, {t['source']}, {t['target']}, "
                      f"'LINESTRING({round(x0, 3)} {round(y0, 3)},{round(x1, 3)} {round(y1, 3)})', {_q(t['largo_m'])})")
    out.append(",\n".join(lineas) + ";")
    out.append("insert into public.recinto_puestos (recinto_id, codigo, nombre, categoria, geom, nodo_acceso) values")
    out.append(",\n".join(f"  ({_q(RECINTO)}, {_q(p['codigo'])}, {_q(p['nombre'])}, {_q(p['categoria'])}, "
                          f"{_poly(p['rect'])}, {p['nodo_acceso']})"
                          for p in s["puestos"]) + ";")
    out.append("insert into public.recinto_zonas (recinto_id, codigo, tipo, nombre, geom, severidad, dinamica, activa, mensaje) values")
    out.append(",\n".join(f"  ({_q(RECINTO)}, {_q(z['codigo'])}, {_q(z['tipo'])}, {_q(z['nombre'])}, {_poly(z['rect'])}, "
                          f"{_q(float(z['severidad']))}, {_q(z['dinamica'])}, true, {_q(z['mensaje'])})"
                          for z in s["zonas"]) + ";")
    out.append("commit;")
    return "\n".join(out) + "\n"


def main(argv=None) -> None:
    d = Medidas()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--puesto-ancho", type=float, default=d.puesto_ancho)
    ap.add_argument("--puesto-fondo", type=float, default=d.puesto_fondo)
    ap.add_argument("--pasillo-v", type=float, default=d.pasillo_v)
    ap.add_argument("--pasillo-h", type=float, default=d.pasillo_h)
    ap.add_argument("--escenario", type=float, default=d.escenario)
    ap.add_argument("--origen", type=float, nargs=2, metavar=("LAT", "LON"),
                    help="lat/lon de la esquina de arriba del escenario")
    ap.add_argument("--giro", type=float, default=0.0,
                    help="rumbo del eje escenario→fondo, grados desde el norte en sentido horario")
    ap.add_argument("--salida", type=Path,
                    default=Path(__file__).parents[2] / "supabase" / "seeds" / "salon_auditorio.sql")
    a = ap.parse_args(argv)
    s = construir(Medidas(a.puesto_ancho, a.puesto_fondo, a.pasillo_v, a.pasillo_h, a.escenario))
    a.salida.parent.mkdir(parents=True, exist_ok=True)
    if not 0 <= a.giro < 360:
        ap.error("--giro va de 0 a menos de 360")
    a.salida.write_text(sql(s, tuple(a.origen) if a.origen else None, a.giro), encoding="utf-8")
    print(f"{a.salida}: {len(s['nodos'])} nodos, {len(s['tramos'])} tramos, {len(s['puestos'])} puestos, "
          f"{len(s['zonas'])} zonas; salón de {s['largo']:.1f} × {s['ancho']:.1f} m, margen de zona {s['margen']} m")


if __name__ == "__main__":
    main()
