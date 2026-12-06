"""Detector YOLOE-26 con el vocabulario fijo de la guía (sin entrenar)."""

from PIL import Image

from vocabulario import CLASES, NOMBRES_EN

CONF_MINIMA = 0.35


def cargar_yoloe(pesos: str):
    """Carga YOLOE y fija el vocabulario por texto, en el orden de `VOCABULARIO`."""
    from ultralytics import YOLOE

    modelo = YOLOE(pesos)
    modelo.set_classes(NOMBRES_EN, modelo.get_text_pe(NOMBRES_EN))
    return modelo


class Detector:
    def __init__(self, pesos: str = "yoloe-26s-seg.pt", conf: float = CONF_MINIMA):
        self.pesos = pesos
        self.conf = conf
        self.modelo = cargar_yoloe(pesos)

    def detectar(self, imagen: Image.Image) -> list[dict]:
        """Devuelve `{"clase", "conf", "caja"}` con la caja normalizada a 0..1."""
        resultado = self.modelo.predict(imagen.convert("RGB"), conf=self.conf, verbose=False)[0]
        cajas = resultado.boxes
        detecciones = []
        for xyxyn, conf, cls in zip(cajas.xyxyn.tolist(), cajas.conf.tolist(), cajas.cls.tolist()):
            if conf < self.conf:
                continue
            detecciones.append(
                {
                    "clase": CLASES[int(cls)],
                    "conf": round(float(conf), 3),
                    "caja": [round(min(1.0, max(0.0, float(v))), 4) for v in xyxyn],
                }
            )
        return detecciones
