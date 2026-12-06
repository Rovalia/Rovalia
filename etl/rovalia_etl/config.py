from pathlib import Path

COMUNAS = ["Providencia", "Las Condes"]
BBOX = (-33.48, -70.64, -33.35, -70.47)  # min_lat, min_lon, max_lat, max_lon
CACHE_DIR = Path(__file__).parents[1] / "cache"
DATA_DIR = Path(__file__).parents[1] / "data"
CRS_METROS = "EPSG:32719"
