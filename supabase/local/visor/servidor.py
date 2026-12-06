"""Visor local de Rovalia: mapa de prueba + guía compilada + API de solo lectura sobre la base local.

Uso (desde la raíz del repo):
    etl/.venv/Scripts/python supabase/local/visor/servidor.py [--puerto 8787]
Variables: DATABASE_URL (por defecto postgresql://postgres@localhost:55432/rovalia).

La API solo llama a las RPC públicas, con el rol `anon` (los mismos permisos que PostgREST con la clave
anon) y parámetros validados: sirve para exponerla por un túnel sin abrir la base.
    /api/ruta, /api/ruta_metro          ?o_lat&o_lon&d_lat&d_lon&perfil
    /api/capas, /api/puntos_falla, /api/desvio   ?min_lat&min_lon&max_lat&max_lon
La guía se sirve desde web/dist (npm run build en web/).
"""
from __future__ import annotations

import argparse
import json
import math
import mimetypes
import os
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import psycopg

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parents[2]
DIST = RAIZ / "web" / "dist"
URL = os.environ.get("DATABASE_URL", "postgresql://postgres@localhost:55432/rovalia")

PERFILES = {"silla", "ciego", "neuro", "mayor", "normal"}
RUTAS = {"ruta": ("o_lat", "o_lon", "d_lat", "d_lon"), "ruta_metro": ("o_lat", "o_lon", "d_lat", "d_lon")}
RECUADROS = {"capas", "puntos_falla", "desvio"}
CAJA = ("min_lat", "min_lon", "max_lat", "max_lon")

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/octet-stream", ".onnx")


class Invalido(ValueError):
    pass


def _numero(q: dict, clave: str) -> float:
    try:
        v = float(q[clave][0])
    except (KeyError, IndexError, ValueError):
        raise Invalido(f"falta o no es número: {clave}")
    if not math.isfinite(v):
        raise Invalido(f"no es número: {clave}")
    return v


def llamar(fn: str, q: dict):
    if fn in RUTAS:
        args = [_numero(q, c) for c in RUTAS[fn]]
        perfil = (q.get("perfil") or [""])[0]
        if perfil not in PERFILES:
            raise Invalido("perfil_invalido")
        args.append(perfil)
    elif fn in RECUADROS:
        args = [_numero(q, c) for c in CAJA]
    else:
        raise LookupError(fn)
    marcas = ",".join(["%s"] * len(args))
    with psycopg.connect(URL, autocommit=False) as conn:
        conn.execute("set local role anon")
        conn.execute("set local statement_timeout = '30s'")
        return conn.execute(f"select {fn}({marcas})", args).fetchone()[0]  # fn viene de la lista blanca


class Manejador(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(DIST), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, estado: int, cuerpo) -> None:
        datos = json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(estado)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)

    def do_GET(self):  # noqa: N802
        u = urlparse(self.path)
        if u.path.startswith("/api/"):
            try:
                self._json(200, llamar(u.path[5:], parse_qs(u.query)))
            except LookupError:
                self._json(404, {"error": "no_existe"})
            except Invalido as e:
                self._json(400, {"error": str(e)})
            except psycopg.errors.RaiseException as e:
                self._json(400, {"error": e.diag.message_primary})
            except psycopg.Error as e:
                self._json(500, {"error": "base", "detalle": str(e).splitlines()[0][:200]})
            return
        if u.path in ("/", "/index.html", "/visor.html"):
            datos = (AQUI / "visor.html").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(datos)))
            self.end_headers()
            self.wfile.write(datos)
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        # Solo las llamadas a la API y los errores; args[0] no siempre es texto (send_error pasa un HTTPStatus).
        if fmt.startswith("code ") or "/api/" in str(args[0] if args else ""):
            super().log_message(fmt, *args)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=8787)
    a = ap.parse_args()
    if not (DIST / "guia.html").exists():
        print("Aviso: falta web/dist/guia.html (corre `npm run build` en web/); el visor funciona igual.")
    print(f"Visor en http://localhost:{a.puerto}/  ·  guía en http://localhost:{a.puerto}/guia.html  ·  base {URL}")
    ThreadingHTTPServer(("127.0.0.1", a.puerto), Manejador).serve_forever()


if __name__ == "__main__":
    main()
