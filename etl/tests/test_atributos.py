from rovalia_etl.atributos import (accesibilidad_silla, eje_con_vereda_aparte, escalera_sin_pasamanos,
                                  parse_incline, ruido_por_via, tipo_cruce_nodo)


def test_escalera():
    assert accesibilidad_silla({"highway": "steps"}, [None, None]) == ("no", "escalera")


def test_escalera_en_lista():
    assert accesibilidad_silla({"highway": ["footway", "steps"]}, [None, None]) == ("no", "escalera")


def test_wheelchair_no():
    assert accesibilidad_silla({"highway": "footway", "wheelchair": "no"}, [None, None]) == ("no", "wheelchair_no")


def test_kerb_raised_en_un_footway_que_no_cruza_no_lo_bloquea():
    assert accesibilidad_silla({"highway": "footway"}, ["raised", "lowered"]) == ("desconocido", None)


def test_cruce_con_rebajes_en_ambos_extremos():
    assert accesibilidad_silla({"highway": "footway", "footway": "crossing"}, ["lowered", "flush"]) == ("si", None)
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", "flush"]) == ("desconocido", None)


def test_wheelchair_yes():
    assert accesibilidad_silla({"highway": "footway", "wheelchair": "limited"}, [None, None]) == ("si", None)


def test_sin_datos_nunca_si():
    assert accesibilidad_silla({"highway": "footway"}, [None, None]) == ("desconocido", None)
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", None]) == ("desconocido", None)


def test_ruido():
    assert (ruido_por_via("primary"), ruido_por_via(["residential", "primary"]), ruido_por_via(None)) == (0.85, 0.85, 0.2)
    assert ruido_por_via("primary_link") == 0.85 and ruido_por_via("corridor") == 0.2


def test_incline():
    assert (parse_incline("8%"), parse_incline("-5%"), parse_incline("up"), parse_incline(None)) == (8.0, 5.0, None, None)
    assert parse_incline("4.5 %") == 4.5


# --- Ticket 01: vereda probable; el rebaje solo afecta a los cruces ----------
def test_vereda_sin_datos_es_probable():
    assert accesibilidad_silla({"highway": "footway", "footway": "sidewalk"}, [None, None]) == ("probable", None)


def test_rebaje_alto_no_bloquea_la_vereda():
    assert accesibilidad_silla({"highway": "footway", "footway": "sidewalk"}, ["raised", None]) == ("probable", None)


def test_cruce_con_rebaje_alto_es_no():
    assert accesibilidad_silla({"highway": "footway", "footway": "crossing"}, ["raised", "lowered"]) == ("no", "sin_rebaje")


def test_eje_con_nodo_de_cruce_y_rebaje_alto_es_no():
    tags = {"highway": "residential"}
    assert accesibilidad_silla(tags, ["raised", None], cruce_extremos=[True, False]) == ("no", "sin_rebaje")
    assert accesibilidad_silla(tags, ["raised", None], cruce_extremos=[False, False]) == ("desconocido", None)


def test_eje_con_vereda_aparte_reconoce_las_variantes():
    for clave in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"):
        assert eje_con_vereda_aparte({"highway": "residential", clave: "separate"}), clave
    assert eje_con_vereda_aparte({"highway": "primary", "sidewalk": ["both", "separate"]})
    assert not eje_con_vereda_aparte({"highway": "residential", "sidewalk": "both"})
    assert not eje_con_vereda_aparte({"highway": "residential"})
    assert not eje_con_vereda_aparte({"highway": "footway", "sidewalk": "separate"})  # no es eje


# --- Ticket 02: perfil ciego ---------------------------------------------------
def test_tipo_cruce_nodo():
    assert tipo_cruce_nodo({"highway": "traffic_signals", "traffic_signals:sound": "yes"}) == "sonoro"
    assert tipo_cruce_nodo({"highway": "crossing", "crossing": "traffic_signals", "traffic_signals:sound": "yes"}) == "sonoro"
    assert tipo_cruce_nodo({"highway": "crossing", "crossing": "traffic_signals"}) == "semaforo_sin_sonido"
    assert tipo_cruce_nodo({"highway": "traffic_signals", "traffic_signals:sound": "no"}) == "semaforo_sin_sonido"
    for c in ("uncontrolled", "unmarked", "marked", "zebra", "no"):
        assert tipo_cruce_nodo({"highway": "crossing", "crossing": c}) == "sin_semaforo", c
    assert tipo_cruce_nodo({"highway": "crossing"}) == "desconocido"
    assert tipo_cruce_nodo({"kerb": "lowered"}) is None
    assert tipo_cruce_nodo({}) is None


def test_escalera_sin_pasamanos():
    assert escalera_sin_pasamanos({"highway": "steps"})
    assert escalera_sin_pasamanos({"highway": "steps", "handrail": "no"})
    assert not escalera_sin_pasamanos({"highway": "steps", "handrail": "yes"})
    assert not escalera_sin_pasamanos({"highway": "footway", "handrail": "no"})
