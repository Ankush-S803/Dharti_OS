"""Distance and driving time."""
import math

BASE = (22.6620, 75.8010)      # Dharti's yard, south-west of Indore
ROAD_FACTOR = 1.3              # roads are longer than a straight line


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h)) * ROAD_FACTOR


def travel_minutes(a: tuple[float, float], b: tuple[float, float], kmph: float) -> int:
    return math.ceil(km(a, b) / kmph * 60)
