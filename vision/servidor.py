"""Servidor de detección de la guía por cámara.

- GET /salud → {"ok": true, "modelo": <pesos>}
- WS /ws: mensaje binario = 4 bytes de id (uint32 big-endian) + JPEG.
  Respuesta JSON: {"id", "ms", "detecciones"} o {"id", "error": "imagen_invalida"}.

Privacidad: las imágenes se procesan en memoria y se descartan; nunca se
escriben a disco ni se registran en logs.

Arranque: `ROVALIA_MODELO=1 python -m uvicorn servidor:app --port 8000`
o `python servidor.py`.
"""

import asyncio
import io
import json
import os
import time

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError


def crear_app(detector) -> FastAPI:
    app = FastAPI(title="Rovalia: guía por cámara")
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    # El modelo no es seguro para hilos en paralelo: una inferencia a la vez.
    candado = asyncio.Lock()

    @app.get("/salud")
    def salud():
        return {"ok": True, "modelo": getattr(detector, "pesos", None)}

    @app.websocket("/ws")
    async def ws(socket: WebSocket):
        await socket.accept()
        try:
            while True:
                mensaje = await socket.receive()
                if mensaje["type"] == "websocket.disconnect":
                    break
                datos = mensaje.get("bytes")
                if not datos or len(datos) < 4:
                    continue  # mensajes de texto o vacíos: se ignoran
                id_ = int.from_bytes(datos[:4], "big")
                try:
                    imagen = Image.open(io.BytesIO(datos[4:]))
                    imagen.load()
                except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
                    await socket.send_text(json.dumps({"id": id_, "error": "imagen_invalida"}))
                    continue
                inicio = time.perf_counter()
                async with candado:
                    detecciones = await asyncio.to_thread(detector.detectar, imagen)
                ms = int((time.perf_counter() - inicio) * 1000)
                del imagen
                await socket.send_text(json.dumps({"id": id_, "ms": ms, "detecciones": detecciones}))
        except WebSocketDisconnect:
            pass

    return app


if os.environ.get("ROVALIA_MODELO") == "1":
    from detector import Detector

    app = crear_app(Detector(os.environ.get("ROVALIA_PESOS", "yoloe-26s-seg.pt")))


if __name__ == "__main__":
    import uvicorn

    from detector import Detector

    uvicorn.run(crear_app(Detector()), host="127.0.0.1", port=8000)
