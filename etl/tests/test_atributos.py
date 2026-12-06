from rovalia_etl.atributos import accesibilidad_silla, parse_incline, ruido_por_via


def test_escalera():
    assert accesibilidad_silla({"highway": "steps"}, [None, None]) == ("no", "escalera")


def test_escalera_en_lista():
    assert accesibilidad_silla({"highway": ["footway", "steps"]}, [None, None]) == ("no", "escalera")


def test_wheelchair_no():
    assert accesibilidad_silla({"highway": "footway", "wheelchair": "no"}, [None, None]) == ("no", "wheelchair_no")


def test_kerb_raised():
    assert accesibilidad_silla({"highway": "footway"}, ["raised", "lowered"]) == ("no", "sin_rebaje")


def test_rebajes_ambos():
    assert accesibilidad_silla({"highway": "footway"}, ["lowered", "flush"]) == ("si", None)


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
