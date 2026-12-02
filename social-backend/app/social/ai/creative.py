from __future__ import annotations

import colorsys
import logging
import re
from dataclasses import dataclass, field
from math import gcd
from typing import Callable, Optional, Sequence

from fastapi import HTTPException

from app.core.config import settings
from app.social.ai.caption_sanitize import normalize_generated_text as clean_generated_text
from app.social.ai.compositor import OverlayCopy, parse_hex
from app.social.ai.image_quality import ImageReliabilityError

logger = logging.getLogger(__name__)

FORMATS = ("post", "banner", "story", "carousel", "quote", "product")

_SIZES: dict[str, dict[str, tuple[int, int]]] = {
    "post": {"instagram": (1080, 1350), "facebook": (1080, 1350), "linkedin": (1200, 1200), "twitter": (1600, 900), "x": (1600, 900), "pinterest": (1000, 1500), "threads": (1080, 1350)},
    "banner": {"linkedin": (1200, 627), "facebook": (1200, 630), "twitter": (1600, 900), "x": (1600, 900), "youtube": (1280, 720)},
    "story": {},
    "carousel": {"instagram": (1080, 1350), "facebook": (1080, 1350), "linkedin": (1080, 1080)},
    "quote": {},
    "product": {"instagram": (1080, 1350), "facebook": (1080, 1350), "linkedin": (1200, 1200), "twitter": (1600, 900), "x": (1600, 900), "pinterest": (1000, 1500)},
}
_DEFAULT_SIZES = {
    "post": (1080, 1080),
    "banner": (1200, 628),
    "story": (1080, 1920),
    "carousel": (1080, 1350),
    "quote": (1080, 1080),
    "product": (1080, 1080),
}


@dataclass
class CreativeSpec:
    format: str = "post"
    platform: Optional[str] = None
    headline: str = ""
    subtext: str = ""
    cta: str = ""
    text_overlay: bool = False
    auto_copy: bool = True
    include_logo: bool = True
    logo_id: Optional[str] = None
    logo_position: str = "top-right"
    use_brand: bool = True
    caption: str = ""
    slide_index: Optional[int] = None
    slide_count: Optional[int] = None
    include_emojis: bool = False
    render_recipe: Optional[dict] = None
    art_direction: bool = False
    visual_treatment: str = "campaign_hero"
    slide_prompt: str = ""
    series_style: str = ""
    concept_override: Optional[dict] = None
    brand_lockup: bool = False
    product_scene: bool = False
    product_asset_id: Optional[str] = None
    visual_template: str = ""
    scene: str = ""


@dataclass
class VisualConcept:
    concept_type: str = "abstract"
    subject: str = ""
    source: str = "llm"


@dataclass
class CreativeResult:
    image: bytes
    width: int
    height: int
    copy: OverlayCopy = field(default_factory=OverlayCopy)
    prompt: str = ""
    logo_applied: bool = False
    negative_prompt: str = ""
    concept: Optional[VisualConcept] = None
    warnings: list[str] = field(default_factory=list)
    one_pass: bool = False
    model_id: str = ""


def target_size(fmt: str, platform: Optional[str]) -> tuple[int, int]:
    fmt = fmt if fmt in FORMATS else "post"
    key = (platform or "").lower()
    return _SIZES.get(fmt, {}).get(key) or _DEFAULT_SIZES[fmt]


def generation_size(width: int, height: int) -> str:
    scale = 1280 / max(width, height)
    w = max(512, int(round(width * scale / 16)) * 16)
    h = max(512, int(round(height * scale / 16)) * 16)
    return f"{w}x{h}"


def describe_color(value: Optional[str]) -> Optional[str]:
    if not value or not re.fullmatch(r"#?[0-9a-fA-F]{6}", value.strip()):
        return None
    r, g, b = parse_hex(value, (0, 0, 0))
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    if s < 0.12:
        if l < 0.18:
            return "near-black"
        if l > 0.88:
            return "off-white"
        return "charcoal grey" if l < 0.45 else "soft grey"
    hue = h * 360
    names = (
        (15, "red"), (40, "orange"), (65, "amber yellow"), (90, "lime"), (150, "green"),
        (185, "teal"), (210, "sky blue"), (245, "blue"), (275, "indigo"), (300, "violet"),
        (335, "magenta"), (360, "red"),
    )
    name = next(n for limit, n in names if hue <= limit)
    if l < 0.3:
        tone = "deep"
    elif l > 0.72:
        tone = "pastel"
    elif s > 0.65:
        tone = "vibrant"
    else:
        tone = "muted"
    return f"{tone} {name}"


def _clean(text: Optional[str], limit: Optional[int] = None) -> str:
    value = " ".join((text or "").split())
    return value[:limit]


def _sanitize_copy(copy: OverlayCopy, spec: CreativeSpec, brand: dict) -> OverlayCopy:
    allowed = spec.include_emojis and str(brand.get("emoji_usage") or "").strip().casefold() != "never"
    return OverlayCopy(**{
        key: clean_generated_text(getattr(copy, key), include_emojis=allowed)
        for key in ("headline", "subtext", "cta")
    })


def _orientation(spec: CreativeSpec) -> tuple[str, str]:
    width, height = target_size(spec.format, spec.platform)
    divisor = gcd(width, height)
    orientation = "portrait" if height > width else "landscape" if width > height else "square"
    return f"{width // divisor}:{height // divisor}", orientation


def _is_campaign_hero(spec: CreativeSpec) -> bool:
    return (spec.visual_treatment or "campaign_hero") == "campaign_hero"


def _wants_copy(spec: CreativeSpec) -> bool:
    return spec.text_overlay or (spec.format == "quote" and not spec.visual_template)


def _placement(spec: CreativeSpec) -> str:
    if _wants_copy(spec):
        return "focal subject in the upper two-thirds with calm open space in the lower third"
    if spec.platform is None:
        return "focal subject centred with generous breathing room on every side"
    return "full-bleed composition with the focal subject inside the central safe area"


def _frame(spec: CreativeSpec) -> str:
    ratio, orientation = _orientation(spec)
    return f"{ratio} {orientation} {spec.format} for {spec.platform or 'several social channels'}, {_placement(spec)}"


def _brand_lines(brand: dict) -> list[str]:
    lines: list[str] = []
    if brand.get("brand_name"):
        lines.append(f"Brand: {_clean(brand['brand_name'], 80)}")
    if brand.get("industry"):
        lines.append(f"Industry: {_clean(brand['industry'], 80)}")
    if brand.get("tagline"):
        lines.append(f"About: {_clean(brand['tagline'], 200)}")
    if brand.get("target_audience"):
        lines.append(f"Audience: {_clean(brand['target_audience'], 160)}")
    if brand.get("tones"):
        lines.append(f"Voice: {_clean(', '.join(brand['tones'][:3]), 120)}")
    if brand.get("words_to_use"):
        lines.append(f"Offer/keywords: {_clean(', '.join(brand['words_to_use'][:8]), 240)}")
    if brand.get("words_to_avoid"):
        lines.append(f"Brand avoids: {_clean(', '.join(brand['words_to_avoid'][:8]), 200)}")
    if brand.get("visual_style"):
        lines.append(f"Brand image style: {_clean(brand['visual_style'], 400)}")
    return lines


def _palette_phrase(brand: dict) -> str:
    colors = [c for c in (describe_color(brand.get("primary_color")), describe_color(brand.get("accent_color"))) if c]
    if not colors:
        return ""
    return f"Brand colours: {' and '.join(colors)}."


def candidate_count(spec: CreativeSpec) -> int:
    if spec.format == "carousel":
        return 1
    return max(1, min(4, int(settings.image_candidates or 1)))


def render_creative_variants(
    *,
    topic: str,
    style: Optional[str],
    spec: CreativeSpec,
    platforms: Sequence[str],
    brand: dict,
    logo_bytes: Optional[bytes],
    base_image: Optional[bytes] = None,
    on_base_ready: Optional[Callable[[bytes], None]] = None,
    recent_subjects: Sequence[str] = (),
    product_image: Optional[bytes] = None,
) -> dict[str, CreativeResult]:
    from app.social.ai.image_director import run_llm_pipeline

    return run_llm_pipeline(
        topic=topic,
        style=style,
        spec=spec,
        platforms=platforms,
        brand=brand,
        logo_bytes=logo_bytes,
        base_image=base_image,
        on_base_ready=on_base_ready,
        recent_subjects=recent_subjects,
        product_image=product_image,
    )


def render_creative(
    *,
    topic: str,
    style: Optional[str],
    spec: CreativeSpec,
    brand: dict,
    logo_bytes: Optional[bytes] = None,
    recent_subjects: Sequence[str] = (),
    product_image: Optional[bytes] = None,
) -> CreativeResult:
    platform = spec.platform or ""
    try:
        return render_creative_variants(
            topic=topic, style=style, spec=spec, platforms=[platform], brand=brand, logo_bytes=logo_bytes,
            recent_subjects=recent_subjects, product_image=product_image,
        )[platform]
    except ImageReliabilityError as exc:
        raise HTTPException(status_code=502, detail={"code": exc.code, "stage": exc.stage, "message": str(exc)}) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail={"code": "IMAGE_COMPOSE_FAILED", "stage": "compose", "message": "Creative layout could not be rendered; shorten overlay copy or change the layout"}) from exc
