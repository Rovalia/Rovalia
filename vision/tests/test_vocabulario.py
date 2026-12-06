from vocabulario import CLASES, OBJETIVOS, OBSTACULOS, VOCABULARIO


def test_orden_de_objetivos():
    assert CLASES[:5] == ["puerta", "escalera", "ascensor", "banca", "salida"]


def test_once_clases():
    assert len(CLASES) == 11
    assert len(VOCABULARIO) == 11


def test_objetivos_y_obstaculos_en_clases():
    assert (OBJETIVOS | OBSTACULOS) <= set(CLASES)


def test_objetivos_y_obstaculos_disjuntos():
    assert not (OBJETIVOS & OBSTACULOS)
