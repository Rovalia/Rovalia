"""Exporta el detector de respaldo del celular a ONNX.

Genera `web/public/modelos/guia.onnx` y `web/public/modelos/clases.json`.

1. Intenta YOLOE-26n con el vocabulario fijo (el mismo que usa el servidor).
2. Si falla, exporta YOLO26n (COCO) y mapea los índices COCO a las claves que
   la guía conoce; en ese modo solo hay "banca" como objetivo.

La salida que espera la página es la de extremo a extremo (sin NMS):
(1, 300, 6 [+ coeficientes de máscara]) con x1, y1, x2, y2 en píxeles de la
entrada de 320 × 320, score y clase.

Uso: `.venv/Scripts/python exportar_onnx.py`
"""

import json
import shutil
import sys
from pathlib import Path

from vocabulario import CLASES, OBJETIVOS

RAIZ = Path(__file__).resolve().parent
DESTINO = RAIZ.parent / "web" / "public" / "modelos"
LADO = 320
LIMITE_MB = 25

# Índices COCO → clave de la guía (solo las que existen en COCO).
COCO_A_CLAVE = {0: "persona", 1: "bicicleta", 2: "auto", 13: "banca", 56: "silla"}


def exportar_yoloe() -> tuple[Path, dict]:
    from detector import cargar_yoloe

    modelo = cargar_yoloe(str(RAIZ / "yoloe-26n-seg.pt"))
    # nms=False activa la cabeza uno-a-uno (salida de extremo a extremo, sin NMS).
    ruta = Path(modelo.export(format="onnx", imgsz=LADO, simplify=True, nms=False))
    info = {
        "modelo": "yoloe-26n",
        "clases": CLASES,
        # CLASES puede repetir una clave (varios prototipos): sin repetidos y en orden.
        "objetivos_disponibles": list(dict.fromkeys(c for c in CLASES if c in OBJETIVOS)),
    }
    return ruta, info


def exportar_coco() -> tuple[Path, dict]:
    from ultralytics import YOLO

    modelo = YOLO(str(RAIZ / "yolo26n.pt"))
    ruta = Path(modelo.export(format="onnx", imgsz=LADO, simplify=True, nms=False))
    info = {
        "modelo": "yolo26n-coco",
        "clases": {str(i): c for i, c in COCO_A_CLAVE.items()},
        "objetivos_disponibles": ["banca"],
    }
    return ruta, info


def forma_de_salida(ruta: Path) -> list:
    import onnxruntime as ort

    sesion = ort.InferenceSession(str(ruta), providers=["CPUExecutionProvider"])
    return [(o.name, o.shape) for o in sesion.get_outputs()]


def main() -> int:
    try:
        ruta, info = exportar_yoloe()
    except Exception as e:  # noqa: BLE001 — cualquier fallo de YOLOE activa el respaldo COCO
        print(f"La exportación de YOLOE falló ({e!r}); se usa el respaldo YOLO26n (COCO).")
        ruta, info = exportar_coco()

    salidas = forma_de_salida(ruta)
    print("Salidas del modelo:", salidas)
    mb = ruta.stat().st_size / 1e6
    print(f"{ruta.name}: {mb:.1f} MB, modelo {info['modelo']}")
    if mb >= LIMITE_MB:
        print(f"Pesa {mb:.1f} MB (≥ {LIMITE_MB} MB): no se copia a web/ para no versionarlo.")
        return 1

    DESTINO.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ruta, DESTINO / "guia.onnx")
    (DESTINO / "clases.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Listo: {DESTINO / 'guia.onnx'} y clases.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
