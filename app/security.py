"""Безопасность: CSP, API-key auth, rate limiting."""
import logging
import time
from collections import deque

from fastapi import HTTPException, Request

from app.config import settings

logger = logging.getLogger(__name__)

# ---------- Content Security Policy ----------

CSP_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://tile.openstreetmap.de",
    "connect-src 'self'",
    "font-src 'self'",
    "frame-ancestors 'none'",
])


# ---------- API-key auth для мутаций ----------

_api_key_warned = False


def require_api_key(request: Request) -> None:
    """Проверяет X-API-Key. Пустой api_key = dev-режим (с предупреждением)."""
    global _api_key_warned
    if not settings.api_key:
        if not _api_key_warned:
            logger.warning("API_KEY не задан — POST-эндпоинты открыты без защиты!")
            _api_key_warned = True
        return
    token = request.headers.get("X-API-Key")
    if token != settings.api_key:
        raise HTTPException(status_code=403, detail="Неверный API-ключ")


# ---------- Rate limiter (глобальный, потокобезопасный для 1 worker) ----------

_RL_MAX = 15
_RL_WINDOW = 60.0
_rl_hits: dict[str, deque] = {}
_RL_CLEANUP_EVERY = 500
_rl_counter = 0


def _client_ip(request: Request) -> str:
    """Реальный IP клиента за reverse proxy (Render/nginx/Cloudflare).

    Порядок: X-Forwarded-For (первый в цепочке) → X-Real-Ip → client.host.
    """
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    real = request.headers.get("X-Real-Ip")
    if real:
        return real.strip()
    return request.client.host if request.client else "?"


def rate_limit(request: Request) -> None:
    global _rl_counter
    ip = _client_ip(request)
    now = time.monotonic()
    dq = _rl_hits.setdefault(ip, deque())
    while dq and now - dq[0] > _RL_WINDOW:
        dq.popleft()
    if len(dq) >= _RL_MAX:
        raise HTTPException(
            status_code=429,
            detail="Слишком часто. Подождите минуту.",
            headers={"Retry-After": "60"},
        )
    dq.append(now)
    _rl_counter += 1
    if _rl_counter >= _RL_CLEANUP_EVERY:
        _rl_counter = 0
        stale = [k for k, v in _rl_hits.items() if not v or now - v[-1] > _RL_WINDOW * 2]
        for k in stale:
            del _rl_hits[k]
