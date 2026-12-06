"""Exporta el detector del relevamiento en terreno (web/relevar.html) a ONNX.

Es otro modelo que el de la guía: el relevamiento necesita reconocer rampas y guías podotáctiles,
que la guía no anuncia. El de la guía (guia.onnx) no se toca.

Genera `web/public/modelos/relevar.onnx` y `web/public/modelos/relevar.json`.
Misma salida que la guía: (1, 300, 6 [+ máscara]) de extremo a extremo, entrada de 320 × 320.

Uso: `.venv/Scripts/python exportar_relevar.py [imagen …]` (con imágenes, además las prueba con PyTorch).
"""

import json
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
DESTINO = RAIZ.parent / "web" / "public" / "modelos"
LADO = 320
LIMITE_MB = 25

# Clave (la que entiende relevar.ts) → frases en inglés; el embedding de la clase es el promedio
# normalizado de sus frases. El orden fija los índices del ONNX.
VOCABULARIO: list[tuple[str, list[str]]] = [
    ("escalera", ["stairs", "a staircase with steps", "outdoor concrete steps"]),
    ("rampa", ["a wheelchair ramp", "a concrete ramp with handrails", "an inclined ramp next to stairs"]),
    ("podotactil", ["yellow tactile paving", "tactile paving strip for blind people", "tactile ground surface indicator"]),
    ("ascensor", ["elevator door", "an elevator"]),
    ("puerta", ["a photo of a door", "a glass entrance door", "an open door"]),
    ("simbolo_accesible", ["wheelchair accessibility symbol sign", "a blue sign with a wheelchair icon"]),
    ("banca", ["a bench", "a park bench", "a concrete bench"]),
    ("pilar", ["a pillar", "a concrete column", "a support column of a building"]),
    ("peldano", ["a curb", "a single step on the sidewalk"]),
    ("poste", ["a pole", "a bollard"]),
    ("basurero", ["a trash can"]),
    ("macetero", ["a flower pot", "a planter box"]),
    ("bicicleta", ["a bicycle"]),
]
CLAVES = [c for c, _ in VOCABULARIO]


def cargar(pesos: str):
    import torch.nn.functional as F
    from ultralytics import YOLOE

    modelo = YOLOE(pesos)
    nombres = [frases[0] for _, frases in VOCABULARIO]
    pe = modelo.get_text_pe(nombres).clone()
    for i, (_, frases) in enumerate(VOCABULARIO):
        e = F.normalize(modelo.get_text_pe(frases)[0].clone(), dim=-1).mean(0)
        pe[0, i] = F.normalize(e, dim=-1)
    modelo.set_classes(nombres, pe)
    return modelo


def probar(modelo, imagenes: list[str]) -> None:
    for img in imagenes:
        r = modelo.predict(img, imgsz=LADO, conf=0.1, verbose=False)[0]
        vistos = sorted(((CLAVES[int(c)], round(float(p), 2)) for c, p in zip(r.boxes.cls, r.boxes.conf)),
                        key=lambda x: -x[1])
        print(f"{Path(img).name}: {vistos[:6]}")


def main() -> int:
    modelo = cargar(str(RAIZ / "yoloe-26n-seg.pt"))
    if len(sys.argv) > 1:
        probar(modelo, sys.argv[1:])
    ruta = Path(modelo.export(format="onnx", imgsz=LADO, simplify=True, nms=False))
    mb = ruta.stat().st_size / 1e6
    print(f"{ruta.name}: {mb:.1f} MB")
    if mb >= LIMITE_MB:
        print(f"Pesa {mb:.1f} MB (≥ {LIMITE_MB} MB): no se copia a web/.")
        return 1
    DESTINO.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ruta, DESTINO / "relevar.onnx")
    info = {"modelo": "yoloe-26n-relevar", "clases": CLAVES, "objetivos_disponibles": CLAVES}
    (DESTINO / "relevar.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Listo: {DESTINO / 'relevar.onnx'} y relevar.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
