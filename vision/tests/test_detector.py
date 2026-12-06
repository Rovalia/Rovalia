import torch
from PIL import Image

from detector import Detector, embeddings_vocabulario
from vocabulario import CLASES, DESCRIPCIONES, NOMBRES_EN


class _Cajas:
    def __init__(self, filas):
        self.xyxyn = torch.tensor([f[:4] for f in filas], dtype=torch.float32)
        self.conf = torch.tensor([f[4] for f in filas], dtype=torch.float32)
        self.cls = torch.tensor([f[5] for f in filas], dtype=torch.float32)


class _ModeloFalso:
    def __init__(self, filas):
        self.filas = filas
        self.conf_pedida = None

    def predict(self, imagen, conf, verbose):
        self.conf_pedida = conf
        return [type("R", (), {"boxes": _Cajas(self.filas)})()]


def _detector(filas, conf=0.35):
    d = Detector.__new__(Detector)
    d.pesos, d.conf, d.modelo = "falso", conf, _ModeloFalso(filas)
    return d


def test_umbral_por_clase():
    i_puerta, i_silla = CLASES.index("puerta"), CLASES.index("silla")
    d = _detector(
        [
            [0.1, 0.1, 0.3, 0.6, 0.20, i_puerta],  # puerta: pasa (umbral 0,15)
            [0.5, 0.5, 0.7, 0.9, 0.20, i_silla],  # silla: no pasa (umbral 0,35)
            [0.5, 0.5, 0.7, 0.9, 0.10, i_puerta],  # puerta bajo 0,15: no pasa
        ]
    )
    dets = d.detectar(Image.new("RGB", (64, 48)))
    assert [(x["clase"], x["conf"]) for x in dets] == [("puerta", 0.2)]
    assert d.modelo.conf_pedida == 0.15  # el modelo debe devolver hasta el umbral más bajo


def test_conf_explicita_mas_baja_manda():
    d = _detector([[0.5, 0.5, 0.7, 0.9, 0.06, CLASES.index("silla")]], conf=0.05)
    assert len(d.detectar(Image.new("RGB", (64, 48)))) == 1


class _ModeloTexto:
    """get_text_pe falso: cada frase → un vector unitario distinto según su largo."""

    def get_text_pe(self, frases):
        filas = []
        for f in frases:
            v = torch.zeros(4)
            v[len(f) % 4] = 1.0
            filas.append(v)
        return torch.stack(filas)[None]


def test_embeddings_ensamble_promedia_y_normaliza():
    pe = embeddings_vocabulario(_ModeloTexto())
    assert pe.shape == (1, len(NOMBRES_EN), 4)
    i = NOMBRES_EN.index("door")
    esperado = torch.nn.functional.normalize(_ModeloTexto().get_text_pe(DESCRIPCIONES["door"])[0], dim=-1).mean(0)
    esperado = torch.nn.functional.normalize(esperado, dim=-1)
    assert torch.allclose(pe[0, i], esperado)
    # las demás clases quedan con el embedding de su nombre
    j = NOMBRES_EN.index("bench")
    assert torch.allclose(pe[0, j], _ModeloTexto().get_text_pe(["bench"])[0, 0])
