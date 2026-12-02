from __future__ import annotations

from typing import Any, Callable

from app.social.ai.compositor import OverlayCopy
from app.social.ai.image_director import Direction, Verdict

SCENE = "A specific, well lit scene that follows the brief, shot at eye level with natural light."


def accept_all(candidates, **_kwargs):
    return [Verdict(True, 9.0, []) for _ in candidates]


def direction_from(result: Any) -> Direction:
    if isinstance(result, Direction):
        return result
    concept, copy = result if isinstance(result, tuple) else (result, OverlayCopy())
    text = str(getattr(concept, "subject", concept) or "").strip() or SCENE
    if len(text) < 20:
        text = f"{text}. {SCENE}"
    return Direction(prompt=text, subject=text[:200], look=str(getattr(concept, "medium", "") or ""), avoid=list(getattr(concept, "avoid", []) or []), copy=copy or OverlayCopy())


def adapt_art_direct(double: Callable[..., Any]) -> Callable[..., Direction]:
    def direct(**kwargs: Any) -> Direction:
        return direction_from(double(**kwargs))

    return direct
