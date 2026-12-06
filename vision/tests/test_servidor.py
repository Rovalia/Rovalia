import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from servidor import crear_app


class DetectorFalso:
    pesos = "falso.pt"

    def detectar(self, imagen):
        return [{"clase": "ascensor", "conf": 0.9, "caja": [0.6, 0.2, 0.9, 0.8]}]


def jpeg_de_prueba() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (120, 120, 120)).save(buf, format="JPEG")
    return buf.getvalue()


def test_salud():
    assert TestClient(crear_app(DetectorFalso())).get("/salud").json()["ok"] is True


def test_ws_devuelve_id_y_detecciones():
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_bytes((7).to_bytes(4, "big") + jpeg_de_prueba())
        r = ws.receive_json()
        assert r["id"] == 7 and r["detecciones"][0]["clase"] == "ascensor"
        assert all(0 <= v <= 1 for v in r["detecciones"][0]["caja"])
        assert isinstance(r["ms"], int)


def test_jpeg_corrupto_no_corta_la_conexion():
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_bytes((1).to_bytes(4, "big") + b"basura")
        assert ws.receive_json() == {"id": 1, "error": "imagen_invalida"}
        ws.send_bytes((2).to_bytes(4, "big") + jpeg_de_prueba())
        assert ws.receive_json()["id"] == 2


def test_mensaje_de_texto_se_ignora_y_la_conexion_sigue():
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_text("hola")
        ws.send_bytes((3).to_bytes(4, "big") + jpeg_de_prueba())
        assert ws.receive_json()["id"] == 3


def test_bomba_de_descompresion_es_imagen_invalida(monkeypatch):
    # Con un límite de 100 píxeles, la imagen de prueba (64×48) cuenta como bomba.
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    with TestClient(crear_app(DetectorFalso())).websocket_connect("/ws") as ws:
        ws.send_bytes((4).to_bytes(4, "big") + jpeg_de_prueba())
        assert ws.receive_json() == {"id": 4, "error": "imagen_invalida"}
        monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 10_000_000)
        ws.send_bytes((5).to_bytes(4, "big") + jpeg_de_prueba())
        assert ws.receive_json()["id"] == 5


@pytest.mark.modelo  # lento: descarga pesos; se corre con -m modelo
def test_detector_real_ve_una_persona():
    from ultralytics.utils import ASSETS

    from detector import Detector

    BUS_JPG = ASSETS / "bus.jpg"
    assert any(d["clase"] == "persona" for d in Detector().detectar(Image.open(BUS_JPG)))
