from vocabulario import CLASES, OBJETIVOS, OBSTACULOS, VOCABULARIO


def test_orden_de_objetivos():
    assert CLASES[:5] == ["puerta", "escalera", "ascensor", "banca", "salida"]


ORIGINALES = [
    "puerta", "escalera", "ascensor", "banca", "salida",
    "persona", "bicicleta", "silla", "auto", "basurero", "poste",
]


def test_las_11_originales_no_cambian_de_lugar():
    # El índice de cada clase es el índice del modelo ONNX: lo nuevo va al final.
    assert CLASES[:11] == ORIGINALES


def test_prototipos_nuevos_al_final():
    assert len(VOCABULARIO) == 17
    assert VOCABULARIO[11:] == [
        ("a photo of a glass door", "puerta"),
        ("a table", "mesa"),
        ("a table covered with a black cloth", "mesa"),
        ("a counter", "mostrador"),
        ("a flower pot", "macetero"),
        ("a pillar", "columna"),
    ]


def test_toda_clave_es_objetivo_u_obstaculo():
    assert set(CLASES) == OBJETIVOS | OBSTACULOS


def test_nombres_en_ingles_sin_repetir():
    from vocabulario import NOMBRES_EN

    assert len(NOMBRES_EN) == len(set(NOMBRES_EN)) == len(CLASES)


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


def test_puerta_de_vidrio_con_ensamble():
    from vocabulario import DESCRIPCIONES

    assert len(DESCRIPCIONES["a photo of a glass door"]) >= 2


def test_clases_json_de_la_pagina_coincide_con_vocabulario():
    import json
    from pathlib import Path

    ruta = Path(__file__).resolve().parents[2] / "web/public/modelos/clases.json"
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    assert datos["clases"] == CLASES
