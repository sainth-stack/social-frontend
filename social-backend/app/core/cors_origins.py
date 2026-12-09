"""Parse CORS_ORIGINS and add common marketing / local-dev aliases."""

from __future__ import annotations

import re

from app.core.config import settings

_LOCALHOST_PORT = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$", re.I)

# Public marketing sites that call the API cross-origin when not using CORS_ORIGINS=*.
_MARKETING_ORIGINS = (
    "https://launch-cut.com",
    "https://www.launch-cut.com",
    "https://earnedvoice.opsbrainai.com",
    "https://earnedvoiceai.com",
)


def resolved_cors_origins() -> tuple[list[str], bool]:
    """Return (origins, allow_all). Expands localhost/127.0.0.1 pairs when not allow_all."""
    raw = [part.strip() for part in settings.cors_origins.split(",") if part.strip()]
    allow_all = len(raw) == 1 and raw[0].lower() in ("*", "all")
    if allow_all:
        return [], True

    expanded: list[str] = []
    seen: set[str] = set()

    def add(origin: str) -> None:
        if not origin or origin in seen:
            return
        seen.add(origin)
        expanded.append(origin)

    for origin in raw:
        add(origin)
        match = _LOCALHOST_PORT.match(origin)
        if match:
            host, port = match.group(1).lower(), match.group(2) or ""
            scheme = "https" if origin.lower().startswith("https") else "http"
            alt_host = "127.0.0.1" if host == "localhost" else "localhost"
            add(f"{scheme}://{alt_host}{port}")

    for origin in _MARKETING_ORIGINS:
        add(origin)

    return expanded, False