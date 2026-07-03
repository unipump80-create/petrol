"""Безопасность: CSP, API-key auth, rate limiting."""
import time
from collections import deque

from fastapi import Depends, HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

from app.config import settings

# ---------- Content Security Policy ----------

CSP_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://unpkg.com https://cdnjs.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://unpkg.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: https://*.tile.openstreetmap.org https://unpkg.com https://cdnjs.cloudflare.com",
    "connect-src 'self'",
    "font-src 'self'",
    "frame-ancestors 'none'",
])


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        response.headers["Content-Security-Policy"] = CSP_POLICY
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response


# ---------- API-key auth для мутаций ----------

def require_api_key(request: Request) -> None:
    """Проверяет X-API-Key если API_KEY задан в конфиге.
    Пустой api_key = dev-режим, пропускаем всех."""
    if not settings.api_key:
        return
    token = request.headers.get("X-API-Key") or request.query_params.get("key")
    if token != settings.api_key:
        raise HTTPException(status_code=403, detail="Неверный API-ключ")


# ---------- Rate limiter (глобальный, потокобезопасный для 1 worker) ----------

_RL_MAX = 15
_RL_WINDOW = 60.0
_rl_hits: dict[str, deque] = {}
_RL_CLEANUP_EVERY = 500
_rl_counter = 0


def rate_limit(request: Request) -> None:
    global _rl_counter
    ip = request.client.host if request.client else "?"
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
