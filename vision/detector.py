"""Detector YOLOE-26 con el vocabulario fijo de la guía (sin entrenar)."""

from PIL import Image

from vocabulario import CLASES, CONF_MINIMA, CONF_POR_CLASE, DESCRIPCIONES, NOMBRES_EN


def embeddings_vocabulario(modelo):
    """Embeddings de texto del vocabulario, en el orden de `VOCABULARIO`.

    Las clases con `DESCRIPCIONES` usan el promedio normalizado de sus frases (ensamble).
    """
    import torch.nn.functional as F

    pe = modelo.get_text_pe(NOMBRES_EN).clone()
    for i, en in enumerate(NOMBRES_EN):
        frases = DESCRIPCIONES.get(en)
        if frases:
            e = F.normalize(modelo.get_text_pe(frases)[0].clone(), dim=-1).mean(0)
            pe[0, i] = F.normalize(e, dim=-1)
    return pe


def cargar_yoloe(pesos: str):
    """Carga YOLOE y fija el vocabulario por texto, en el orden de `VOCABULARIO`."""
    from ultralytics import YOLOE

    modelo = YOLOE(pesos)
    modelo.set_classes(NOMBRES_EN, embeddings_vocabulario(modelo))
    return modelo


class Detector:
    def __init__(self, pesos: str = "yoloe-26s-seg.pt", conf: float = CONF_MINIMA):
        self.pesos = pesos
        self.conf = conf
        self.modelo = cargar_yoloe(pesos)

    def umbral(self, clase: str) -> float:
        """Umbral de la clase (`CONF_POR_CLASE`); un `conf` general más bajo (p. ej. para depurar) manda."""
        return min(self.conf, CONF_POR_CLASE.get(clase, self.conf))

    def detectar(self, imagen: Image.Image) -> list[dict]:
        """Devuelve `{"clase", "conf", "caja"}` con la caja normalizada a 0..1."""
        # El modelo devuelve hasta el umbral más bajo; después se filtra por clase.
        conf_modelo = min([self.conf, *CONF_POR_CLASE.values()])
        resultado = self.modelo.predict(imagen.convert("RGB"), conf=conf_modelo, verbose=False)[0]
        cajas = resultado.boxes
        detecciones = []
        for xyxyn, conf, cls in zip(cajas.xyxyn.tolist(), cajas.conf.tolist(), cajas.cls.tolist()):
            clase = CLASES[int(cls)]
            if conf < self.umbral(clase):
                continue
            detecciones.append(
                {
                    "clase": clase,
                    "conf": round(float(conf), 3),
                    "caja": [round(min(1.0, max(0.0, float(v))), 4) for v in xyxyn],
                }
            )
        return detecciones
