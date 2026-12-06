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


def test_descripciones_solo_de_clases_del_vocabulario():
    from vocabulario import DESCRIPCIONES, NOMBRES_EN

    assert set(DESCRIPCIONES) <= set(NOMBRES_EN)
    assert all(DESCRIPCIONES.values())


def test_umbral_propio_de_la_puerta():
    from vocabulario import CONF_MINIMA, CONF_POR_CLASE, conf_minima

    assert set(CONF_POR_CLASE) <= set(CLASES)
    assert conf_minima("puerta") == 0.15
    assert conf_minima("silla") == CONF_MINIMA == 0.35
