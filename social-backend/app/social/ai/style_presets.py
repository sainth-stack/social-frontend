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
    CORPORATE_WAVE = "corporate_wave"
    STARTUP_LAUNCH = "startup_launch"
    PRODUCT_SHOWCASE = "product_showcase"
    EVENT_SPOTLIGHT = "event_spotlight"
    EDUCATIONAL_GRID = "educational_grid"
    QUOTE_SPOTLIGHT = "quote_spotlight"
    CASE_STUDY = "case_study"
    COMMUNITY_STORY = "community_story"
    SERVICE_SPOTLIGHT = "service_spotlight"
    SEASONAL_CAMPAIGN = "seasonal_campaign"


STYLE_PRESETS: dict[str, dict[str, Any]] = {
    VisualStylePreset.MINIMAL_ELEGANT.value: {
        "label": "Brand Story & Editorial",
        "description": "Refined editorial hierarchy, warm neutrals and considered storytelling",
        "preview": "/images/style-presets/style-minimal-elegant.jpg",
        "guidance": (
            "minimal and elegant editorial art direction, generous whitespace, refined typographic hierarchy "
            "when text is enabled, warm neutral foundations with restrained brand accents, one considered "
            "subject-led visual, tactile detail and balanced asymmetry; adapt to the requested format, "
            "preserve approved copy, never invent quotes, attribution or claims or copy preview content"
        ),
        "avoid": ["busy collage", "multiple focal points", "loud gradients", "ornamental clutter"],
        "theme": "dark",
    },
    VisualStylePreset.BOLD_VIBRANT.value: {
        "label": "Social Promo & Announcement",
        "description": "Bold colour, a subject spotlight and focused launch hierarchy",
        "preview": "/images/style-presets/style-bold-vibrant.jpg",
        "guidance": (
            "bold and vibrant campaign art direction, confident hierarchy, controlled high contrast, "
            "one subject spotlight and energetic brand accents, crisp commercial finish without glow clutter; "
            "adapt to the requested format and preserve approved copy, only use supplied offers, "
            "never invent discounts, deadlines or claims or copy preview content"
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
        "label": "Marketing Hero Banner",
        "description": "Clear hierarchy, balanced space and a confident hero visual",
        "preview": "/images/style-presets/style-clean-professional.jpg",
        "guidance": (
            "clean professional hero art direction, balanced asymmetry, a confident brief-led visual "
            "(keep the cast and action from the image prompt — one person or several), "
            "clear hierarchy and generous breathing room, bright neutral foundations with restrained brand "
            "accents, polished commercial finish; adapt to the requested format and preserve approved copy, "
            "never invent metrics or claims or copy preview content"
        ),
        "avoid": ["corporate handshake", "generic office stock pose", "dense interface", "sterile empty composition"],
        "theme": "light",
    },
}

DEFAULT_STYLE_PRESET = VisualStylePreset.CLEAN_PROFESSIONAL.value
_ADDITIONAL_LAYOUTS = {
    "corporate_wave": ("Corporate & Global", "open corporate composition, broad copy space, flowing brand-colour waves framing the lower edge and a subtle abstract connectivity backdrop; do not force maps or travel subjects"),
    "startup_launch": ("Startup & Growth", "dynamic upward diagonal composition, strong left headline hierarchy with a relevant hero visual rising on the right, light atmospheric depth; do not force rockets or skylines"),
    "product_showcase": ("Product Spotlight", "large faithful supplied-product spotlight, sculptural studio depth, short supporting copy in a separate clear zone; do not invent product packaging or features"),
    "event_spotlight": ("Event & Webinar", "clear event-title hierarchy with a relevant visual, separate space for supplied date and venue, energetic controlled contrast; omit missing event details"),
    "educational_grid": ("Tips & Explainers", "structured educational layout, concise title with scannable content blocks, clear visual grouping and relevant supporting imagery; use only supplied facts and points"),
    "quote_spotlight": ("Quote & Perspective", "statement-first editorial layout, generous margins and readable typography with subtle supporting imagery; show quotation marks and attribution only for a supplied quote"),
    "case_study": ("Case Study & Results", "clear challenge-to-approach-to-outcome visual hierarchy, restrained panels and subject-relevant supporting imagery; use only verified supplied results, never fabricated charts or numbers"),
    "community_story": ("People & Community", "warm people-led composition with natural candid energy, clear headline space and a welcoming palette; use generic people unless supplied, never invent identities or testimonials"),
    "service_spotlight": ("Service & Expertise", "clear service promise, relevant hero visual, concise supplied benefits and disciplined supporting hierarchy; never invent credentials or service guarantees"),
    "seasonal_campaign": ("Seasonal & Celebration", "tasteful celebratory framing, focused central message, restrained seasonal accents and generous visual breathing room; use only the occasion supplied, never invent an offer"),
}
for _preset_id, (_label, _direction) in _ADDITIONAL_LAYOUTS.items():
    STYLE_PRESETS[_preset_id] = {
        "label": _label,
        "description": _direction,
        "preview": f"/images/style-presets/style-{_preset_id.replace('_', '-')}.jpg",
        "guidance": f"{_direction}; adapt to the requested format and preserve approved copy, never invent claims or copy preview content",
        "avoid": ["preview sample wording", "invented claims", "illegible tiny text"],
        "theme": "dark" if _preset_id == "event_spotlight" else "light",
    }

STYLE_PRESET_PATTERN = "^(" + "|".join(STYLE_PRESETS) + ")$"
IMAGE_STYLE_PRESET_PATTERN = "^(auto|" + "|".join(STYLE_PRESETS) + ")$"


def normalize_style_preset(value: str | VisualStylePreset | None) -> str:
    raw = value.value if isinstance(value, VisualStylePreset) else str(value or "").strip().lower()
    return raw if raw in STYLE_PRESETS else DEFAULT_STYLE_PRESET


def style_profile(value: str | VisualStylePreset | None) -> dict[str, Any]:
    return STYLE_PRESETS[normalize_style_preset(value)]


def style_guidance(value: str | VisualStylePreset | None) -> str:
    profile = style_profile(value)
    return (
        f"{profile['guidance']}. "
        "The prompt, approved content and supplied assets determine all text and subjects; "
        "this template determines arrangement and finish only. Never copy sample objects or wording. "
        "Do not enable text, a logo or a CTA when the user has disabled them."
    )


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
