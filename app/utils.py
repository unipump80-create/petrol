"""Мелкие общие утилиты."""
import math
from datetime import datetime, timezone


def utcnow() -> datetime:
    """Наивный UTC «сейчас».

    БД хранит наивные datetime; tz-aware значение сломало бы сравнения.
    Заменяет deprecated datetime.utcnow().
    """
    return datetime.now(timezone.utc).replace(tzinfo=None)


def dist_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Расстояние в метрах (плоская аппроксимация, точна до ~1 км)."""
    dlat = (lat1 - lat2) * 111_000
    dlon = (lon1 - lon2) * 111_000 * math.cos(math.radians(lat1))
    return math.hypot(dlat, dlon)


def dist_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Расстояние в км (haversine)."""
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    h = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2))
         * math.sin(dlon / 2) ** 2)
    return 2 * r * math.asin(math.sqrt(h))
