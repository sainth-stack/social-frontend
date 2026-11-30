"""Canonical visual style presets shared by every image-generation path.

Presets describe execution only. They intentionally contain no campaign subject,
product, person, place, or scene so art direction stays grounded in the post.
"""

from __future__ import annotations

from enum import Enum
from typing import Any


class VisualStylePreset(str, Enum):
    AUTO = "auto"
    MINIMAL_ELEGANT = "minimal_elegant"
    BOLD_VIBRANT = "bold_vibrant"
    WARM_ORGANIC = "warm_organic"
    LUXURY_PREMIUM = "luxury_premium"
    PLAYFUL_FUN = "playful_fun"
    CLEAN_PROFESSIONAL = "clean_professional"


STYLE_PRESETS: dict[str, dict[str, Any]] = {
    VisualStylePreset.MINIMAL_ELEGANT.value: {
        "label": "Minimal & Elegant",
        "description": "Clean layouts, generous space, refined restraint",
        "preview": "/images/style-presets/style-minimal-elegant.jpg",
        "guidance": (
            "minimal and elegant art direction, disciplined negative space, one strong focal point, "
            "restrained neutral palette with one brand accent, refined editorial hierarchy, crisp edges, "
            "quiet premium detail and disciplined simplicity"
        ),
        "avoid": ["busy collage", "multiple focal points", "loud gradients", "ornamental clutter"],
        "theme": "dark",
    },
    VisualStylePreset.BOLD_VIBRANT.value: {
        "label": "Bold & Vibrant",
        "description": "Big visual hierarchy, vivid contrast, high energy",
        "preview": "/images/style-presets/style-bold-vibrant.jpg",
        "guidance": (
            "bold and vibrant campaign art direction, large confident visual hierarchy, vivid controlled "
            "contrast, energetic diagonals or scale shifts, punchy brand accents, crisp commercial finish, "
            "high impact at thumbnail size with disciplined visual order"
        ),
        "avoid": ["muddy colours", "tiny focal subject", "low contrast", "muted generic stock styling"],
        "theme": "dark",
    },
    VisualStylePreset.WARM_ORGANIC.value: {
        "label": "Warm & Organic",
        "description": "Natural light, tactile materials, honest warmth",
        "preview": "/images/style-presets/style-warm-organic.jpg",
        "guidance": (
            "warm organic art direction, natural window light, tactile honest materials, earthy neutral colour, "
            "soft shadows, lived-in editorial detail, calm human warmth and true-to-life texture"
        ),
        "avoid": ["neon colour", "plastic surfaces", "cold clinical light", "synthetic glossy rendering"],
        "theme": "light",
    },
    VisualStylePreset.LUXURY_PREMIUM.value: {
        "label": "Luxury & Premium",
        "description": "Controlled light, rich materials, high-end polish",
        "preview": "/images/style-presets/style-luxury-premium.jpg",
        "guidance": (
            "luxury premium art direction, controlled sculptural lighting, rich authentic materials, deep "
            "neutral tones, precise spacing, editorial sophistication, subtle metallic or brand-colour accents, "
            "high-end campaign finish with restrained ornament"
        ),
        "avoid": ["cheap glossy plastic", "busy props", "flashy gold overload", "generic luxury symbols"],
        "theme": "dark",
    },
    VisualStylePreset.PLAYFUL_FUN.value: {
        "label": "Playful & Fun",
        "description": "Bright, friendly, expressive and energetic",
        "preview": "/images/style-presets/style-playful-fun.jpg",
        "guidance": (
            "playful friendly art direction, bright balanced colour, rounded forms, expressive asymmetry, "
            "tactile detail, optimistic energy and approachable editorial polish, clear focal hierarchy"
        ),
        "avoid": ["childish clip art", "random emoji", "visual clutter", "harsh corporate stiffness"],
        "theme": "light",
    },
    VisualStylePreset.CLEAN_PROFESSIONAL.value: {
        "label": "Clean & Professional",
        "description": "Crisp, credible, trustworthy and direct",
        "preview": "/images/style-presets/style-clean-professional.jpg",
        "guidance": (
            "clean professional art direction, crisp grid-like balance, trustworthy modern commercial finish, "
            "bright controlled light, clear hierarchy, neutral true-to-life colour with restrained brand accents, "
            "direct, distinctive and polished commercial treatment"
        ),
        "avoid": ["corporate handshake", "generic office stock pose", "dense interface", "sterile empty composition"],
        "theme": "light",
    },
}

DEFAULT_STYLE_PRESET = VisualStylePreset.CLEAN_PROFESSIONAL.value


def normalize_style_preset(value: str | VisualStylePreset | None) -> str:
    raw = value.value if isinstance(value, VisualStylePreset) else str(value or "").strip().lower()
    return raw if raw in STYLE_PRESETS else DEFAULT_STYLE_PRESET


def style_profile(value: str | VisualStylePreset | None) -> dict[str, Any]:
    return STYLE_PRESETS[normalize_style_preset(value)]


def style_guidance(value: str | VisualStylePreset | None) -> str:
    profile = style_profile(value)
    return f"{profile['guidance']}."


def public_style_presets() -> list[dict[str, str]]:
    return [
        {
            "id": key,
            "label": profile["label"],
            "description": profile["description"],
            "previewUrl": profile["preview"],
        }
        for key, profile in STYLE_PRESETS.items()
    ]
