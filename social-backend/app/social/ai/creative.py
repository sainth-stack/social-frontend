from __future__ import annotations

import colorsys
import contextvars
import logging
import random
from concurrent.futures import ThreadPoolExecutor
from math import gcd
import re
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Optional, Sequence

from fastapi import HTTPException

from app.core.config import settings
from app.social.ai.caption_sanitize import normalize_generated_text as clean_generated_text
from app.social.ai.compositor import OverlayCopy, compose_creative, load_logo, parse_hex
from app.social.ai.image_generator import generate_post_image
from app.social.ai.image_judge import pick_best_image
from app.social.ai.image_quality import ImageReliabilityError, validate_image_bytes
from app.social.ai.image_progress import report_image_stage
from app.social.ai.visual_prompt import compact_context
from app.social.ai.visual_skills import VisualSkill, select_visual_skill, strip_platform_labels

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

CONCEPT_TYPES = ("product", "food", "people", "place", "event", "educational", "data", "quote", "abstract")
_PHOTO_CONCEPTS = frozenset({"product", "food", "people", "place", "event"})

_MEDIUM = {
    "product": "premium commercial product photography on a styled surface, controlled softbox lighting, crisp material detail",
    "food": "editorial food photography, natural window light, appetizing texture, shallow depth of field",
    "people": "authentic lifestyle documentary photography, candid natural moment, 50mm lens, shallow depth of field",
    "place": "architectural and environmental photography, wide establishing view, natural golden-hour light",
    "event": "vibrant event photography capturing the real atmosphere, engaged attendees, natural venue lighting",
    "educational": "clean editorial illustration built on one clear visual metaphor, flat shapes, generous negative space",
    "data": "minimal conceptual editorial illustration of the idea using bold simple shapes and one symbolic object",
    "quote": "atmospheric fine-art background with soft textured light and a calm low-detail center",
    "abstract": "conceptual editorial still life built around one symbolic object, refined studio lighting",
}

_CONCEPT_KEYWORDS = (
    ("food", r"bakery|bread|sourdough|caf[eé]|coffee|restaurant|recipe|menu|dish|chef|kitchen|food|meal|dessert|cake|pizza|catering|brunch"),
    ("event", r"\bevent|webinar|conference|summit|workshop|meetup|grand opening|festival|expo\b|exhibition|launch party"),
    ("place", r"real estate|property|apartment|villa|hotel|resort|travel|destination|interior|showroom|venue|storefront|clinic|\bgym\b|\bsaas\b|software platform|saas platform|workspace scene|modern office|sunlit desk"),
    ("product", r"\bproduct\b|collection|device|gadget|bottle|packaging|skincare|cosmetic|shoe|apparel|fashion|jewel|furniture|launch"),
    ("data", r"\d+\s?%|percent|statistic|survey|benchmark|growth rate|\broi\b|revenue|report"),
    ("educational", r"how to|\btips?\b|guide|\bsteps?\b|checklist|mistakes|lessons?\b|explained|framework|myth|ways to|best practices"),
    ("quote", r"\bquote\b|motivation|inspiration|mindset"),
    # People last: match only when content is genuinely about people, not just mentions a tool/platform
    ("people", r"\bteam\b|founder|customer|client|hiring|community|employee|coach|patient|student|runner|athlete|family|retailer|\bpeople\b"),
)

_CHANNEL_MOOD = {
    "linkedin": "credible, professional and editorial",
    "instagram": "visually striking with rich texture and color",
    "facebook": "warm, approachable and human",
    "pinterest": "aspirational and richly detailed",
    "threads": "authentic and conversational",
    "twitter": "bold and instantly readable at small size",
    "x": "bold and instantly readable at small size",
}

_CLEAN_FINISH = "Plain unbranded surfaces, high detail, professional finish"
_NEGATION_START_RE = re.compile(r"^\s*(?:no|not|without|never|avoid|avoiding|don'?t|do not|zero|free of)\b\s*", re.I)
_NEGATION_TAIL_RE = re.compile(r"\s+(?:with no|without|but no|and no|free of|devoid of)\s+(.+)$", re.I)
_SYMBOL_LEAK_RE = re.compile(
    r"\b(?:chess(?:\s+pieces?)?|ink\s+bottles?|compass(?:es)?|lightbulbs?|symbolic still-life(?:\s+props)?|generic stock objects?)\b",
    re.I,
)
_SCENE_SUBJECT_RE = re.compile(r"\b(laptop|desk|workspace|office|photograph|founder at|notebook|mug)\b", re.I)

_BASE_NEGATIVE = (
    "text, letters, words, typography, caption, watermark, logo, signature, "
    "word art, word cloud, letter shapes embedded in objects, typography integrated into shapes, "
    "text silhouette, labels in image, numbers, "
    "blurry, low quality, jpeg artifacts, "
    "distorted, deformed, malformed hands, extra fingers, duplicated objects, cropped subject"
)
_PHOTO_NEGATIVE = "cartoon, clip art, 3d render, plastic skin, oversaturated"
_ILLUSTRATION_NEGATIVE = (
    "photorealistic photo, cluttered background, busy collage, "
    "network diagram, node graph, constellation map, scatter plot, data visualization, "
    "line graph, flowchart, technical diagram, connection lines, abstract geometry pattern"
)
_CLICHES = (
    ("corporate handshake", "handshake"),
    ("floating laptop mockup", "floating laptop"),
    ("floating phone mockup", "floating phone"),
    ("gradient blobs", "gradient blob"),
    ("decorative orbs", "glowing orb"),
    ("generic stock photo", "stock photo"),
    ("robot", "robot"),
    ("rocket", "rocket"),
)
_ILLUSTRATED_RE = re.compile(r"illustrat|vector|flat design|cartoon|3d|watercolou?r|drawing|sketch|anime|painting|line art|linocut|collage", re.I)

_INSTRUCTION_RE = re.compile(
    r"^(?:(?:tone|content type|brand|industry|tagline(?:\s*/\s*positioning)?|target audience|format|platform|words to (?:prefer|avoid|use))\s*:|"
    r"use all approved|visual art direction|content plan\b|write for\b|must be clearly different|do not invent|preferred cta|no watermarks|"
    r"choose a specific visual|single strong focal|approved (?:post )?caption|premium \w+ marketing visual|today'?s (?:creative )?angle|creative angle)",
    re.I,
)
_LABEL_RE = re.compile(r"^(?:original brief|campaign context|campaign brief(?: \(source of truth\))?|brief|topic|subject)\s*:\s*", re.I)

FALLBACK_WARNING = "AI art direction was unavailable, so this image used a simplified prompt from your brief. Regenerate for a more tailored concept."


def _is_campaign_hero(spec: CreativeSpec) -> bool:
    return (spec.visual_treatment or "campaign_hero") == "campaign_hero"


_PROMO_RE = re.compile(
    r"\b(promot\w*|attract\w*|launch\w*|announc\w*|book (?:a )?demo|sign ?up|"
    r"customers?|leads?|our (?:product|platform|app|tool)|get started|try (?:it|us))\b",
    re.I,
)
_REQUEST_WORDS_RE = re.compile(
    r"^\s*(?:please\s+)?(?:generate|create|write|make|draft)\s+(?:a\s+|an\s+|the\s+)?"
    r"(?:post|content|contnet|caption|linkedin post)?\s*(?:on|about|for|to)?\s*",
    re.I,
)

_ARCHETYPES = {
    "hero_device": (
        "an open laptop at a three-quarter angle on a warm wooden desk, screen softly glowing with "
        "abstract blurred blocks, ceramic mug and closed notebook beside it, subject on the right"
    ),
    # Analytics/ops/automation SaaS: laptop showing abstract dashboard glow with multiple
    # implied integrations — never literal icons or charts.
    "analytics_workspace": (
        "a modern laptop open at a three-quarter angle showing a soft abstract dashboard glow — "
        "blurred data shapes and muted colour bands — on a clean contemporary desk, "
        "minimal props: a ceramic mug and a small succulent, soft natural window light from the left"
    ),
    "flat_lay": (
        "top-down flat lay of a closed notebook, pen, ceramic mug and small plant on a light wooden desk, "
        "one purple accent object"
    ),
    "symbol_still_life": (
        "a single studio condenser microphone on a stand under one warm beam of light against a clean soft backdrop"
    ),
    "environment": (
        "an empty sunlit workspace with a desk, chair and large window view, soft depth, nobody present"
    ),
    # Campaign-hero archetype for SaaS brands with attract/B2B framing
    "people_collab": (
        "professionals collaborating in a modern office setting, natural window light, approachable and energetic"
    ),
}
_ARCH_HINTS = {
    "hero_device": r"laptop|monitor|screen|three-quarter",
    "analytics_workspace": r"dashboard|analytics|blurred data|integrations|workspace glow",
    "flat_lay": r"top-down|flat lay|overhead",
    "symbol_still_life": r"microphone|single object|symbol",
    "environment": r"empty|window view|sunlit workspace",
    "people_collab": r"professionals|conference table|colleagues|collaborating",
}


def clean_request(topic: str) -> str:
    """Drop 'generate post on …' wording; keep subject and promise."""
    cleaned = _REQUEST_WORDS_RE.sub("", topic or "").strip()
    return cleaned or (topic or "").strip()


def is_brand_promo(topic: str, brand: dict) -> bool:
    name = str(brand.get("brand_name") or "").strip().lower()
    compact = (topic or "").lower().replace(" ", "")
    t = (topic or "").lower()
    if _PROMO_RE.search(t):
        return True
    if name and (name in compact or name in t):
        return True
    return False


def pick_archetype(recent: Sequence[str]) -> str:
    """Pick an archetype not used recently. people_collab excluded from random rotation."""
    used = " ".join(recent).lower()
    free = [key for key, pattern in _ARCH_HINTS.items()
            if key != "people_collab" and not re.search(pattern, used)]
    choices = free or [k for k in _ARCHETYPES if k != "people_collab"]
    return choices[0] if not recent else random.choice(choices)


def _brief_allows_people(topic: str, concept: VisualConcept) -> bool:
    hay = f"{topic} {concept.subject} {concept.setting}".lower()
    return bool(
        re.search(
            r"\b(hiring|team|customer|client|testimonial|event|founder story|meet the team|"
            r"attract|partners?|collaboration|collab|business growth|right audience|right business|"
            r"professionals?|colleagues?|workspace meeting)\b",
            hay,
        )
    )


def _is_attract_campaign(topic: str, brand: dict) -> bool:
    """True when the brief is a SaaS brand-promo post aimed at attracting clients / growing business."""
    return _digital_brand_context(topic, brand) and bool(
        re.search(
            r"\b(attract|grow|pipeline|audience|right business|right clients?|partners?|"
            r"leads?|inbound|b2b|expertise|authority|credibility|thought leader)\b",
            (topic or "").lower(),
        )
    )



def _allow_people_for_creative(topic: str, brand: dict, spec: "CreativeSpec") -> bool:
    """Single source of truth: should this creative allow people in the image?

    True when:
    - Campaign hero banner with attract/B2B framing  → professionals collaborating
    - Brief explicitly names hiring, customers, team, etc.

    False for all other SaaS/digital contexts (no generic stock people).
    Non-digital brands always return False here (they handle people via visual skills).
    """
    if not _digital_brand_context(topic, brand):
        return False  # non-SaaS: visual skill system decides
    if _is_campaign_hero(spec) and _is_attract_campaign(topic, brand):
        return True  # e.g. EarnedVoice "attract the right business"
    return False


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
    screenshot_asset_id: Optional[str] = None
    style_preset: str = "auto"


@dataclass
class VisualConcept:
    concept_type: str = "abstract"
    subject: str = ""
    setting: str = ""
    medium: str = ""
    composition: str = ""
    lighting: str = ""
    palette: str = ""
    mood: str = ""
    avoid: list[str] = field(default_factory=list)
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


def _placement(spec: CreativeSpec) -> str:
    if _wants_copy(spec) and _is_campaign_hero(spec) and spec.format == "post":
        return "main subject centered, upper two-thirds active and visually rich, lower third with clean breathing room for text overlay"
    if _wants_copy(spec):
        return "focal subject in the upper two-thirds with calm open space in the lower third"
    if spec.platform is None:
        return "focal subject centred with generous breathing room on every side"
    return "full-bleed composition with the focal subject inside the central safe area"


def _frame(spec: CreativeSpec) -> str:
    ratio, orientation = _orientation(spec)
    return f"{ratio} {orientation} {spec.format} for {spec.platform or 'several social channels'}, {_placement(spec)}"


def _composition_hint(spec: CreativeSpec) -> str:
    return f"{_orientation(spec)[1]} composition, {_placement(spec)}"


def _banner_scene_prompt(concept: VisualConcept, spec: "CreativeSpec", brand: Optional[dict] = None) -> str:
    """Photographic scene for a campaign hero post (compositor overlays logo + copy on top)."""
    from app.social.ai.style_presets import style_guidance

    parts = [p for p in [concept.subject, concept.setting, concept.mood] if p]
    scene = ". ".join(compact_context(p, 200) for p in parts[:3])
    accent = describe_color((brand or {}).get("primary_color") or (brand or {}).get("accent_color"))
    composition = compact_context(concept.composition, 160) if concept.composition else ""
    placement = _placement(spec)
    return (
        f"{scene}. "
        f"Medium: {concept.medium or 'commercial imagery appropriate to the subject'}. "
        f"Lighting: {concept.lighting or 'controlled lighting appropriate to the subject and selected template'}. "
        f"Premium publication quality. "
        f"Selected visual template: {style_guidance(spec.style_preset)} "
        f"{(composition + '. ') if composition else ''}"
        f"Composition: {placement}. "
        "Any screen shows only a soft glow with abstract blurred blocks. "
        f"{f'{accent} appears subtly on one prop. ' if accent else ''}"
        "No readable text, logos, numbers or UI labels anywhere in the image. "
        "Keep the subject recognizable and the copy-safe region legible. "
        "Use event venues, people or dramatic lighting only when relevant to the brief and selected direction."
    )


def split_negations(text: Optional[str]) -> tuple[str, list[str]]:
    keep: list[str] = []
    dropped: list[str] = []
    dropping_list = False
    for clause in re.split(r"[,;.]\s*|\s+-\s+", text or ""):
        clause = " ".join(clause.split())
        if not clause:
            continue
        if _NEGATION_START_RE.match(clause):
            rest = _NEGATION_START_RE.sub("", clause).strip()
            if rest:
                dropped.append(rest)
            dropping_list = True
            continue
        if dropping_list and (_SYMBOL_LEAK_RE.search(clause) or (len(clause.split()) <= 4 and not re.search(r"\b(light|photo|desk|laptop|founder|office|warm|soft|natural)\b", clause, re.I))):
            dropped.append(clause)
            continue
        dropping_list = False
        tail = _NEGATION_TAIL_RE.search(clause)
        if tail:
            dropped.append(tail.group(1).strip())
            clause = clause[: tail.start()].strip()
        if clause:
            cleaned = _SYMBOL_LEAK_RE.sub("", clause).strip(" ,")
            if cleaned:
                keep.append(cleaned)
            else:
                dropped.append(clause)
    return ", ".join(part for part in keep if part), [item[:60] for item in dropped if item]


def _without_avoided(text: str, avoid: Sequence[str]) -> str:
    cleaned = text or ""
    for term in avoid:
        token = " ".join(str(term).split())
        if len(token) < 3:
            continue
        cleaned = re.sub(rf"\b{re.escape(token)}\b", "", cleaned, flags=re.I)
    cleaned = _SYMBOL_LEAK_RE.sub("", cleaned)
    return " ".join(cleaned.split())


def positive_concept(concept: VisualConcept) -> VisualConcept:
    avoid = list(concept.avoid)
    updates: dict[str, str] = {}
    for key in ("subject", "setting", "medium", "composition", "lighting", "palette", "mood"):
        value = getattr(concept, key)
        if not value or not re.search(r"\b(?:no|not|without|never|avoid|free of|devoid of)\b", value, re.I):
            continue
        kept, dropped = split_negations(value)
        updates[key] = kept if kept or key != "subject" else value
        avoid.extend(dropped)
    return replace(concept, **updates, avoid=list(dict.fromkeys(a for a in avoid if a))[:10])


def _is_illustrated(concept: VisualConcept, style: Optional[str] = None) -> bool:
    art = f"{concept.medium} {style or ''}"
    if _ILLUSTRATED_RE.search(art):
        return True
    if re.search(r"photo", art, re.I):
        return False
    return concept.concept_type not in _PHOTO_CONCEPTS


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
    if brand.get("visual_style"):
        lines.append(f"Brand image style: {_clean(brand['visual_style'], 400)}")
    if brand.get("visual_style_preset"):
        from app.social.ai.style_presets import style_profile

        profile = style_profile(brand["visual_style_preset"])
        lines.append(f"Brand visual preset: {profile['label']}, {profile['description']}")
    return lines


def _palette_phrase(brand: dict) -> str:
    colors = [c for c in (describe_color(brand.get("primary_color")), describe_color(brand.get("accent_color"))) if c]
    if not colors:
        return ""
    return f"Brand colours: {' and '.join(colors)}."


def _brand_palette(brand: dict) -> str:
    colors = [c for c in (describe_color(brand.get("primary_color")), describe_color(brand.get("accent_color"))) if c]
    return f"{' and '.join(colors)} accents" if colors else ""


def _brief_core(text: Optional[str], limit: int = 420) -> str:
    seen: set[str] = set()
    pieces: list[str] = []
    for chunk in re.split(r"\n+|(?<=[.!?])\s+", text or ""):
        chunk = _LABEL_RE.sub("", " ".join(chunk.split())).strip()
        if len(chunk) < 3 or _INSTRUCTION_RE.match(chunk):
            continue
        chunk = " ".join(re.sub(r"(?<!\w)[#@]\w+", "", chunk).split()).strip(" .")
        if chunk and chunk.casefold() not in seen:
            seen.add(chunk.casefold())
            pieces.append(chunk)
    return compact_context(". ".join(pieces), limit)


def classify_concept(text: str) -> str:
    lowered = (text or "").lower()
    for kind, pattern in _CONCEPT_KEYWORDS:
        if re.search(pattern, lowered):
            return kind
    return "abstract"


def _treatment_medium(concept_type: str, spec: CreativeSpec) -> str:
    medium = _MEDIUM.get(concept_type, _MEDIUM["abstract"])
    if not _is_campaign_hero(spec):
        medium += ", restrained minimal styling, generous negative space"
    return medium


def fallback_concept(topic: str, spec: CreativeSpec, brand: dict) -> VisualConcept:
    from app.social.ai.visual_skills import _FOOD_EVENT_PATTERN

    brand = brand if spec.use_brand else {}
    clean_cap = strip_platform_labels(spec.caption) if spec.caption else ""
    primary = _brief_core(topic, 420) or clean_cap
    pieces = [spec.slide_prompt, spec.headline if spec.slide_index else "", _brief_core(primary, 420)]
    subject = compact_context("; ".join(dict.fromkeys(p.strip() for p in pieces if p and p.strip())), 420)
    if not subject:
        subject = compact_context(clean_generated_text(primary or topic or "", include_emojis=False), 300)
    industry = _clean(brand.get("industry"), 80)
    skill = select_visual_skill(spec.slide_prompt or primary, "", industry, spec.format)
    kind = skill.concept_type if skill else classify_concept(f"{subject} {industry}")
    medium = skill.medium if skill else _treatment_medium(kind, spec)
    if skill and not _is_campaign_hero(spec):
        medium += ", restrained minimal styling, generous negative space"

    # Build a richer setting when the brief signals an opening/launch event.
    # For food posts this ensures the fallback concept conveys the celebratory day,
    # not just a quiet editorial still-life.
    combined_text = spec.slide_prompt or primary
    is_opening_event = bool(_FOOD_EVENT_PATTERN.search(combined_text))
    if is_opening_event and skill and skill.name == "food_drink":
        setting = (
            f"inside the actual {industry or 'venue'} space on opening day, "
            "warm inviting light, abundant display of freshly made items, "
            "celebrating a special occasion"
        )
        mood = "celebratory, welcoming and energetic"
    elif industry:
        setting = f"authentic real-world {industry} context"
        mood = ""
    else:
        setting = ""
        mood = ""

    cleaned = clean_request(topic)
    avoid_extra = list(skill.avoid_extra) if skill else []
    if _digital_brand_context(cleaned or primary, brand) and skill is None:
        arch = pick_archetype(())
        kind = "place"
        subject = _ARCHETYPES[arch]
        medium = "premium commercial photography, soft natural window light, shallow depth of field"
        setting = setting or "modern workspace"
        avoid_extra = ["person at a desk", "man in a shirt at a laptop", "readable UI text"]

    logger.info("Fallback concept skill=%s kind=%s opening_event=%s", skill.name if skill else None, kind, is_opening_event)
    return positive_concept(VisualConcept(
        concept_type=kind,
        subject=subject,
        setting=setting,
        medium=medium,
        mood=mood,
        avoid=avoid_extra,
        source="fallback",
    ))


def _coerce_concept(value: Any, brand: Optional[dict] = None) -> VisualConcept:
    if isinstance(value, VisualConcept):
        if not value.subject.strip():
            raise ValueError("Art direction returned no visual subject")
        return _fix_product_concept_type(value, brand)
    subject = compact_context(clean_generated_text(str(value or ""), include_emojis=False), 600)
    if not subject:
        raise ValueError("Art direction returned no visual subject")
    return VisualConcept(concept_type=classify_concept(subject), subject=subject)


def _palette_for(concept: VisualConcept, brand: dict, style: Optional[str]) -> str:
    if concept.palette:
        return concept.palette
    if _is_illustrated(concept, style) or concept.concept_type in ("abstract", "quote"):
        return _brand_palette(brand)
    return ""


def _spec_brief(spec: CreativeSpec) -> str:
    return spec.slide_prompt.strip() or strip_platform_labels(spec.caption or "")


def compile_image_prompt(concept: VisualConcept, spec: CreativeSpec, brand: dict, style: Optional[str]) -> str:
    from app.social.ai.style_presets import style_guidance

    brand = brand if spec.use_brand else {}
    brief = _spec_brief(spec)
    concept = positive_concept(concept)
    medium = concept.medium or _treatment_medium(concept.concept_type, spec)
    palette = _palette_for(concept, brand, style)
    style_text = _without_avoided(split_negations(style)[0] if style else "", concept.avoid)
    series_text = _without_avoided(split_negations(spec.series_style)[0] if spec.series_style else "", concept.avoid)
    parts = [
        compact_context(_without_avoided(concept.subject, concept.avoid), 360),
        concept.setting and f"Setting: {compact_context(_without_avoided(concept.setting, concept.avoid), 160)}",
        f"Medium: {compact_context(medium, 200)}",
        style_text and f"Style direction: {compact_context(style_text, 240)}",
        f"Selected visual template: {style_guidance(spec.style_preset)}",
        series_text and f"Series look shared by every slide: {compact_context(series_text, 200)}",
        f"Composition: {compact_context(concept.composition, 140) + ', ' if concept.composition else ''}{_composition_hint(spec)}",
        concept.lighting and f"Lighting: {compact_context(concept.lighting, 120)}",
        f"Mood: {compact_context(concept.mood, 100) if concept.mood else _CHANNEL_MOOD.get(spec.platform or '', 'premium, specific and purposeful')}",
        palette and f"Palette: {compact_context(palette, 120)}",
        concept.concept_type in ("people", "event")
        and (
            not _digital_brand_context(brief, brand if spec.use_brand else {})
            or _brief_allows_people(brief, concept)
        )
        and "Generic models, not identifiable real people",
        # For campaign banners, the brand UI on the laptop screen IS intentional — skip the
        # "Plain unbranded" instruction so it does not confuse Gemini's scene generation.
        not (_wants_copy(spec) and _is_campaign_hero(spec)) and _CLEAN_FINISH,
    ]
    return ". ".join(str(p).strip().rstrip(".") for p in parts if p) + "."


def build_negative_prompt(concept: VisualConcept, style: Optional[str] = None, topic: str = "") -> str:
    concept = positive_concept(concept)
    photographic = not _is_illustrated(concept, style)
    requested = f"{topic} {concept.subject} {style or ''}".lower()
    parts = [_BASE_NEGATIVE, _PHOTO_NEGATIVE if photographic else _ILLUSTRATION_NEGATIVE]
    parts.append(", ".join(term for term, key in _CLICHES if not re.search(rf"(?<!no )(?<!avoid )(?<!without )\b{key}", requested)))
    parts.append(", ".join(concept.avoid[:10]))
    if style:
        parts.append(", ".join(split_negations(style)[1][:4]))
    return ", ".join(p for p in parts if p)[:1200]


def series_signature(concept: VisualConcept, spec: CreativeSpec, brand: dict) -> str:
    concept = positive_concept(concept)
    palette = _palette_for(concept, brand if spec.use_brand else {}, None)
    parts = [concept.medium or _treatment_medium(concept.concept_type, spec), palette and f"palette {palette}", concept.lighting and f"lighting {concept.lighting}"]
    return compact_context("; ".join(p for p in parts if p), 240)


def build_visual_prompt(subject: str, spec: CreativeSpec, brand: dict, style: Optional[str]) -> str:
    return compile_image_prompt(fallback_concept(subject, spec, brand), spec, brand, style)


def _fallback_copy(topic: str, spec: CreativeSpec, brand: dict) -> OverlayCopy:
    source = spec.headline or _brief_core(topic) or topic
    first = re.split(r"(?<=[.!?])\s+|\n", source.strip(), maxsplit=1)[0]
    words = re.sub(r"[#@]\S+", "", first).split()
    headline = spec.headline or " ".join(words).rstrip(",;:-")
    cta = spec.cta or ((brand.get("cta_phrases") or [""])[0] if spec.format in ("banner", "product") or spec.text_overlay else "")
    subtext = spec.subtext
    if spec.format == "quote" and not subtext and brand.get("brand_name"):
        subtext = f"— {brand['brand_name']}"
    return _sanitize_copy(OverlayCopy(headline=headline, subtext=subtext, cta=cta), spec, brand)


def _wants_copy(spec: CreativeSpec) -> bool:
    return spec.text_overlay or spec.format == "quote"


def _requests_copy(spec: CreativeSpec) -> bool:
    return _wants_copy(spec) and (spec.auto_copy or spec.art_direction)


def _concept_from_data(data: dict[str, Any], topic: str) -> VisualConcept:
    def text(key: str, limit: int, alt: str = "") -> str:
        value = data.get(key) or (data.get(alt) if alt else "")
        if not isinstance(value, str):
            value = ", ".join(str(v) for v in value) if isinstance(value, (list, tuple)) else ""
        return compact_context(clean_generated_text(value, include_emojis=False), limit)

    subject = text("subject", 600, "visual")
    if not subject:
        raise ValueError("Art direction returned no visual subject")
    kind = str(data.get("conceptType") or data.get("concept_type") or "").strip().lower()
    if kind not in CONCEPT_TYPES:
        kind = classify_concept(f"{subject} {topic}")
    raw_avoid = data.get("avoid")
    if isinstance(raw_avoid, str):
        raw_avoid = raw_avoid.split(",")
    avoid = [
        compact_context(clean_generated_text(str(item), include_emojis=False), 60)
        for item in (raw_avoid if isinstance(raw_avoid, (list, tuple)) else [])
    ]
    return VisualConcept(
        concept_type=kind,
        subject=subject,
        setting=text("setting", 200),
        medium=text("medium", 240),
        composition=text("composition", 200),
        lighting=text("lighting", 160),
        palette=text("palette", 160),
        mood=text("mood", 120),
        avoid=[item for item in avoid if item][:6],
    )


def art_direct(
    topic: str,
    spec: CreativeSpec,
    brand: dict,
    style: Optional[str],
    *,
    hint_platform: Optional[str] = None,
    recent_subjects: Sequence[str] = (),
    qa_feedback: Sequence[str] = (),
    allow_people_override: Optional[bool] = None,
) -> tuple[VisualConcept, OverlayCopy]:
    """Generate a VisualConcept via LLM art direction.

    ``hint_platform`` is used when ``spec.platform`` is None (multi-platform
    generation) to still pick the correct channel mood and framing context.
    It must NOT affect image generation dimensions — only the concept/prompt.

    ``qa_feedback`` — list of issues from QAChecker (pipeline v2 retry path).
    When non-empty these are appended to the system prompt so the LLM avoids
    the same failure on the second attempt.

    ``allow_people_override`` — when set by BriefAnalyzer (pipeline v2), skips
    the internal _allow_people_for_creative() regex call.
    """
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

    topic = clean_request(topic)
    policy_brand = brand
    include_emojis = spec.include_emojis and str(brand.get("emoji_usage") or "").strip().casefold() != "never"
    brand = brand if spec.use_brand else {}
    width, height = target_size(spec.format, spec.platform)
    language = brand.get("primary_language") or "en"
    is_quote = spec.format == "quote"
    wants_copy = _requests_copy(spec)
    # allow_people_override comes from BriefAnalyzer (pipeline v2); fall back to regex for v1.
    allow_people = allow_people_override if allow_people_override is not None else _allow_people_for_creative(topic, policy_brand, spec)
    # For archetype/skill decisions, prefer the slide_prompt when it describes non-digital
    # content (e.g., food slide on a software brand's carousel).  Prevents the SaaS filter
    # from suppressing a food_drink skill when the actual visual is food.
    _visual_for_digital = spec.slide_prompt if spec.slide_prompt else topic
    _visual_is_digital = _digital_brand_context(_visual_for_digital, policy_brand)
    saas_scene_guidance = _visual_is_digital and spec.format == "post" and not spec.product_scene
    headline_rule = (
        "headline: the quote itself, a memorable insight under 22 words, no quotation marks"
        if is_quote
        else "headline: 3-7 words taken from the brief's core promise, benefit-led, no invented claims, Title or sentence case"
    )
    schema = (
        '{"conceptType":"...","subject":"...","setting":"...","medium":"...","composition":"...",'
        '"lighting":"...","palette":"...","mood":"...","avoid":["..."]'
        + (',"headline":"...","subtext":"...","cta":"..."}' if wants_copy else "}")
    )
    treatment = (
        "Campaign quality: ad-grade hero visual. Photograph real products, food, places and events; "
        "use editorial illustration for educational or data ideas. For software, SaaS and platform brands "
        "show the product's context, never a person at a desk: a device at an angle with a softly lit, "
        "unreadable screen, or one symbolic object tied to the core message. Never invent interface details, "
        "charts or numbers; a real screenshot is composited later."
        if _is_campaign_hero(spec)
        else "Minimal treatment: restrained composition, generous negative space and a simple medium."
    )
    medium_guide = "; ".join(f"{kind}: {medium}" for kind, medium in _MEDIUM.items())
    # Use hint_platform for mood/framing label when the spec has no single platform (multi-platform)
    effective_platform = spec.platform or hint_platform or ""

    # Strip channel-routing prefixes ("linkedin:\n", "facebook:\n") injected by the frontend.
    # These are metadata, not content — seeing them biases the LLM toward platform-specific imagery.
    clean_caption = strip_platform_labels(spec.caption) if spec.caption else ""

    primary_brief = spec.slide_prompt.strip() or topic.strip() or clean_caption
    skill: Optional[VisualSkill] = select_visual_skill(primary_brief, "", _clean(brand.get("industry"), 120), spec.format)

    # For digital / SaaS brands the visual concept subject (which becomes the topic here)
    # may contain words like "conference", "stage", "spotlight" that originate from the
    # LLM concept, not from the user's intent.  Those words incorrectly trigger event_invite
    # and produce a dark podium image.  Suppress non-SaaS skills for digital brands so the
    # archetype drives the scene instead.
    _SaaS_SKILLS_ALLOWED = frozenset({"how_to_guide", "data_insight", "thought_leadership",
                                       "product_launch", "founder_story", "inspiration_quote"})
    if skill and _visual_is_digital and skill.name not in _SaaS_SKILLS_ALLOWED:
        skill = None

    brief_primary = (
        "The original campaign brief is the primary visual source for mandatory subject and action. "
        "The approved caption adds context but must not override explicit brief instructions. "
        "Use the caption as the primary source only when no brief is supplied. "
    )
    system_prompt = (
        "You are the art director of a top creative agency. Turn one social media brief into ONE concrete, specific image concept "
        f"for a text-to-image model. Reply with JSON only: {schema}. "
        f"{brief_primary}"
        "The campaign brief and brand provide business context, audience and industry. "
        "The image must clearly belong to this specific post and this specific business, never a generic stock template. "
        f"conceptType: one of {', '.join(CONCEPT_TYPES)}. "
        "subject: 15-25 words — one concrete focal subject with its action, using industry-specific nouns a "
        "photographer or illustrator can depict directly. "
        "setting: one concise location phrase. "
        "composition: describe the camera framing and subject placement only — never reference text overlay, "
        "left-side empty space, copy placement or banner layout (those are handled separately). "
        "lighting, palette and mood: short concrete phrases. "
        f"medium: the medium that best serves this concept. Defaults by conceptType: {medium_guide}. {treatment} "
        "An explicit visual style from the user or the brand image style overrides these defaults. "
        "Write every field as a positive description of what IS in the frame. Put everything to exclude only in avoid. "
        "avoid: up to 6 short noun phrases to keep out of the image, from the brief's constraints and likely failure modes. "
        "Do not invent product interfaces, statistics, charts, customer identities, testimonials, awards, offers or logos. "
        "PEOPLE RULE: include a person only if the brief names hiring, a team, customers, a testimonial or an event. "
        "'A professional at work' is never a default. "
        "SCREEN RULE: any visible screen is softly lit and unreadable (abstract blurred blocks); "
        "never depict charts, numbers or UI labels. "
        "VARIATION RULE: when recent images are listed, change the scene type, camera angle and props, not just colours. "
        "A suggested visual strategy is a hint only; ignore it if it conflicts with the brief or these rules. "
        "Skip stock clichés such as handshakes, floating laptops or phones, gradient blobs, robots, rockets and lightbulbs unless the brief asks for them; "
        "list them in avoid instead. "
        "Prevent malformed anatomy, duplicated objects and clipped focal subjects. "
        "Photographs keep natural true-to-life colour; use brand colours as the palette only for illustrations, abstract or quote backgrounds, "
        "and otherwise at most as one subtle accent. "
        "The image carries no written words; any headline and logo are added after generation. "
        "Do not use an em dash (—), an en dash (–), or a double hyphen (--) in any field. Use a comma or a single hyphen. "
        "A caption that addresses the reader as 'you' does not by itself call for a person; show what the post is about. "
        f"Framing: {_frame(spec)}. Channel mood: {_CHANNEL_MOOD.get(effective_platform, 'premium, specific and purposeful')}. "
    )
    from app.social.ai.style_presets import style_guidance, style_profile

    preset = style_profile(spec.style_preset)
    system_prompt += (
        f"SELECTED VISUAL TEMPLATE: {preset['label']}. {style_guidance(spec.style_preset)} "
        "The campaign brief determines WHAT is pictured. The selected template determines HOW it looks. "
        "Never copy a subject, object or scene from a template preview. "
    )

    if skill:
        system_prompt += (
            f"Suggested visual strategy '{skill.name}': conceptType '{skill.concept_type}', medium '{skill.medium}'. "
            f"{skill.subject_guide} Follow it unless the brief or slide direction clearly calls for a different image. "
        )
        if skill.avoid_extra:
            system_prompt += f"Typical items for avoid: {', '.join(skill.avoid_extra)}. "
    if saas_scene_guidance:
        # No fixed scene menu — the LLM invents one concrete scene from the brief.
        # For attract/B2B campaigns people are allowed; otherwise keep the SaaS
        # product-context rule so it does not default to a person at a desk.
        if allow_people:
            system_prompt += (
                "This campaign is about attracting clients or partners, so you may show real professionals "
                "collaborating in a bright, modern workspace if it genuinely serves the promise, or instead show "
                "the product's real-world context. Invent the single scene that best fits THIS brief. "
            )
        else:
            system_prompt += (
                "Invent ONE concrete real-world scene that fits THIS promise: a device at a natural angle with a "
                "softly lit, unreadable screen, or one symbolic physical object tied to the core message, in a "
                "bright modern setting. Do not default to a person at a desk, generic icons, floating app logos "
                "or abstract circles. "
            )
        system_prompt += (
            "Do NOT use a dark stage, conference podium, spotlight or any event venue. "
            "Scene must be bright, modern and inviting. "
        )
    if spec.product_scene:
        system_prompt += (
            "The customer's real product photo will be placed in the lower centre of the frame. "
            "conceptType must be 'product'. subject: describe the scene around the product: the surface it stands on, "
            "the setting, props and atmosphere that make it desirable, with the product as the hero. "
        )
    logger.info("Art direction skill=%s", skill.name if skill else None)

    if spec.series_style:
        system_prompt += "Keep the supplied series look exactly and vary only the subject. "
    if wants_copy:
        system_prompt += (
            f"{headline_rule}. subtext: one line under 14 words from the approved caption, or empty. "
            "cta: 1-3 words only from the brief or brand CTA phrases, else empty. "
            f"Preserve supplied manual copy. No Markdown, hashtags or quotation marks in generated copy. Copy language: {language}. "
            + ("Emojis are allowed sparingly." if include_emojis else "No emojis in generated copy.")
        )
    else:
        system_prompt += "Do not generate headline, subtext or CTA copy."

    user_lines = []
    if topic.strip():
        user_lines.append(f"Campaign brief (primary): {compact_context(topic, 1600)}")
        if clean_caption:
            user_lines.append(f"Approved caption (context): {compact_context(clean_caption, 1200)}")
    else:
        user_lines.append(f"Approved caption (primary; no brief supplied): {compact_context(clean_caption, 2200)}")
    user_lines.append(
        f"Format: {spec.format} ({width}x{height}) for {effective_platform or 'social media'}"
    )
    if spec.slide_prompt:
        user_lines.append(f"This slide's subject (takes priority over campaign context): {compact_context(spec.slide_prompt, 400)}")
    if spec.series_style:
        user_lines.append(f"Series look to keep: {spec.series_style}")
    if spec.slide_index and spec.headline and not wants_copy:
        user_lines.append(f"Slide headline (context only): {spec.headline}")
    if wants_copy and spec.headline:
        user_lines.append(f"Preferred headline: {spec.headline}")
    if wants_copy and spec.subtext:
        user_lines.append(f"Supporting line: {spec.subtext}")
    if wants_copy and spec.cta:
        user_lines.append(f"Call to action: {spec.cta}")
    if style:
        user_lines.append(f"Visual style: {compact_context(style, 700)}")
    user_lines.extend(_brand_lines(brand))
    palette = _palette_phrase(brand)
    if palette:
        user_lines.append(palette)
    if spec.slide_index and spec.slide_count:
        user_lines.append(f"This is slide {spec.slide_index} of {spec.slide_count} in a carousel.")
    recent = [compact_context(s, 160) for s in recent_subjects if s and s.strip()][:8]
    if recent:
        user_lines.append("Recent images for this brand (choose a clearly different subject and setting): " + " | ".join(recent))

    # QA feedback from previous attempt (pipeline v2 retry path only)
    if qa_feedback:
        issues_text = "; ".join(str(i) for i in qa_feedback if i)
        system_prompt += (
            f"\nPREVIOUS ATTEMPT FAILED QA — fix these issues in the new concept: {issues_text}. "
            "Change scene type, lighting, and composition to avoid the same problems."
        )

    from app.providers.llm.metering import metering_metadata

    client, model = _get_llm()
    user_content = "\n".join(user_lines)
    io_preview = f"[system]\n{system_prompt[:4000]}\n\n[user]\n{user_content}"[:12000]
    with metering_metadata(stage="art-direction", topic=topic, input_text=io_preview):
        response = _chat_completion(
            client,
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
            max_completion_tokens=2000,
            reasoning_effort=None,
        )
    data: dict[str, Any] = _parse_json_content(_message_text(response.choices[0].message))
    concept = positive_concept(_concept_from_data(data, topic))
    concept = _fix_product_concept_type(concept, policy_brand)
    # Strip people from SaaS concepts unless the central policy allows them.
    if (
        _digital_brand_context(topic, policy_brand)
        and concept.concept_type == "people"
        and not _brief_allows_people(topic, concept)
        and not allow_people
    ):
        concept = replace(concept, concept_type="place")

    # For campaign-hero specs strip any left-panel layout language the LLM may have
    # injected into composition (e.g. "left side empty for overlay copy").  That
    # language belongs to the compositor, not to the photographic scene description.
    if _is_campaign_hero(spec) and concept.composition:
        _comp_clean = re.sub(
            r",?\s*(?:(?:the\s+)?left\s+(?:half|side|portion)[^,;.]{0,80}|"
            r"empty\s+(?:bright\s+)?(?:wood\s+)?(?:on\s+the\s+)?left[^,;.]{0,60}|"
            r"(?:space|room|area)\s+(?:on\s+)?(?:the\s+)?left[^,;.]{0,60}|"
            r"leave?\s+(?:the\s+)?left[^,;.]{0,60}|"
            r"(?:for|to\s+accommodate)\s+(?:a\s+)?(?:headline|copy|text|overlay|logo|banner)[^,;.]{0,60})",
            "", concept.composition, flags=re.I,
        ).strip(", ").strip()
        if _comp_clean != concept.composition:
            logger.debug("Stripped left-panel layout from composition: %r → %r", concept.composition, _comp_clean)
        concept = replace(concept, composition=_comp_clean or concept.composition)

    logger.info("Art direction concept type=%s subject=%s", concept.concept_type, concept.subject[:160])
    if not wants_copy:
        return concept, OverlayCopy()
    copy = OverlayCopy(
        headline=(spec.headline or str(data.get("headline") or "")).strip("\"'“”"),
        subtext=spec.subtext or str(data.get("subtext") or ""),
        cta=spec.cta or str(data.get("cta") or ""),
    )
    return concept, _sanitize_copy(copy, spec, policy_brand)


_CONCEPT_DIRECTIONS = (
    "a literal, real-world photograph of exactly what the post is about",
    "a striking visual metaphor that makes the post's core idea instantly clear",
    "a different medium, such as a styled flat lay, editorial illustration or cinematic close-up",
)
_PRODUCT_DIRECTIONS = (
    "a premium studio scene with a styled surface and soft controlled light",
    "a real-life lifestyle setting where the product is used",
    "a bold seasonal or campaign scene with rich props and atmosphere",
)


def concept_to_dict(concept: VisualConcept, title: str = "") -> dict[str, Any]:
    return {
        "title": title, "conceptType": concept.concept_type, "subject": concept.subject, "setting": concept.setting,
        "medium": concept.medium, "composition": concept.composition, "lighting": concept.lighting,
        "palette": concept.palette, "mood": concept.mood, "avoid": list(concept.avoid[:8]),
    }


def explore_concepts(
    topic: str,
    spec: CreativeSpec,
    brand: dict,
    style: Optional[str],
    *,
    recent_subjects: Sequence[str] = (),
) -> list[dict[str, Any]]:
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

    topic = clean_request(topic)
    brand = brand if spec.use_brand else {}
    if spec.style_preset in ("", "auto"):
        spec = replace(spec, style_preset=str(brand.get("visual_style_preset") or "clean_professional"))
    style = (style or "").strip() or _clean(brand.get("visual_style"), 400) or None
    clean_caption = compact_context(re.sub(r"#\S+", "", strip_platform_labels(spec.caption or "")), 700)
    skill = select_visual_skill(spec.slide_prompt.strip() or topic.strip() or clean_caption, "", _clean(brand.get("industry"), 120), spec.format)
    directions = _PRODUCT_DIRECTIONS if spec.product_scene else _CONCEPT_DIRECTIONS
    system_prompt = (
        "You are the art director of a top creative agency. Propose exactly 3 clearly different image concepts for one social media post. "
        'Reply with JSON only: {"concepts":[{"title":"2-4 words","conceptType":"...","subject":"...","setting":"...","medium":"...",'
        '"composition":"...","lighting":"...","palette":"...","mood":"...","avoid":["..."]}]}. '
        + " ".join(f"Concept {i}: {d}." for i, d in enumerate(directions, 1))
        + f" conceptType: one of {', '.join(CONCEPT_TYPES)}. "
        "subject: 12-24 words with concrete nouns a photographer could depict. "
        "Every other field is one short phrase. "
        "Write every field as a positive description of what IS in the frame; put exclusions only in avoid. "
        "Do not use an em dash (—), an en dash (–), or a double hyphen (--) in any field. Use a comma or a single hyphen. "
        "The original campaign brief is the primary visual source for subject and action; the approved caption adds context only. "
        "Use the caption as the primary source only when no brief is supplied. "
        "The image must clearly belong to this business and post. "
        "Do not invent product interfaces, statistics, charts, customer identities, testimonials, awards, offers or logos. "
        "For B2B SaaS / software: concepts must differ in scene type (device at an angle, "
        "one symbolic object, editorial close-up of a workspace detail, empty environment); "
        "never use a top-down flat lay of generic icons or abstract shapes — that looks like clip art. "
        "Never show a person unless the brief names hiring, team or customers. "
        "The image carries no written words. "
        "Photographs keep natural true-to-life colour; brand colours are the palette only for illustrations or abstract scenes. "
        f"Framing: {_frame(spec)}. "
    )
    digital = _digital_brand_context(topic, brand)
    if skill and not (digital and skill.name == "thought_leadership"):
        system_prompt += f"Hint for concept 1: {skill.subject_guide} "
    elif digital:
        # No fixed scene menu — each concept invents its own concrete SaaS scene.
        system_prompt += (
            "For this software or SaaS brand, make the 3 concepts differ in scene type: a device at a natural "
            "angle with a softly lit unreadable screen, one symbolic physical object tied to the message, an "
            "editorial close-up of a real workspace detail, or a bright empty environment. "
            "Use only real-world descriptive words in subject and setting. "
            "Do NOT invent generic icons, floating logos, or abstract circles. "
        )
    if spec.product_scene:
        system_prompt += (
            "The customer's real product photo will be placed in the lower centre of the frame. "
            "Each subject describes the scene around the product: surface, setting, props and atmosphere. "
        )
    user_lines = []
    if topic.strip():
        user_lines.append(f"Campaign brief (primary): {compact_context(topic, 500)}")
        if clean_caption:
            user_lines.append(f"Approved caption (context): {clean_caption}")
    else:
        user_lines.append(f"Approved caption (primary; no brief supplied): {clean_caption}")
    if style:
        user_lines.append(f"Visual style: {compact_context(style, 700)}")
    user_lines.extend(_brand_lines(brand))
    palette = _palette_phrase(brand)
    if palette:
        user_lines.append(palette)
    recent = [compact_context(s, 160) for s in recent_subjects if s and s.strip()][:8]
    if recent:
        user_lines.append("Recent images for this brand (choose clearly different subjects): " + " | ".join(recent))

    try:
        client, model = _get_llm()
        response = _chat_completion(
            client,
            model=model,
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": "\n".join(user_lines)}],
            max_completion_tokens=800,
            reasoning_effort=None,
        )
        data = _parse_json_content(_message_text(response.choices[0].message))
        raw = data.get("concepts") if isinstance(data, dict) else None
        results: list[dict[str, Any]] = []
        for item in raw if isinstance(raw, list) else []:
            if not isinstance(item, dict):
                continue
            try:
                concept = positive_concept(_concept_from_data(item, topic))
            except ValueError:
                continue
            concept = _fix_product_concept_type(concept, brand)
            if digital and not _brief_allows_people(topic, concept):
                if concept.concept_type == "people" or _is_person_heavy_subject(concept.subject):
                    arch = pick_archetype(recent_subjects)
                    concept = replace(
                        concept,
                        concept_type="place",
                        subject=_ARCHETYPES[arch],
                        medium="premium commercial photography, soft natural window light, shallow depth of field",
                        avoid=list(dict.fromkeys([*concept.avoid, "people", "faces", "founder"])),
                    )
            title = compact_context(clean_generated_text(str(item.get("title") or ""), include_emojis=False), 60)
            results.append(concept_to_dict(concept, title))
        if results:
            return results[:3]
    except Exception as exc:
        logger.warning("Concept exploration failed type=%s: %s", type(exc).__name__, exc)
    return [concept_to_dict(fallback_concept(topic, spec, brand), "From your brief")]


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


def candidate_count(spec: CreativeSpec) -> int:
    if spec.format == "carousel":
        return 1
    return max(1, min(4, int(settings.image_candidates or 1)))


def _generate_candidates(make: Callable[[], bytes], count: int) -> list[bytes]:
    """Generate up to ``count`` candidates; each ``make()`` must validate before returning bytes."""
    if count <= 1:
        return [make()]

    images: list[bytes] = []
    errors: list[Exception] = []
    with ThreadPoolExecutor(max_workers=count) as pool:
        futures = [pool.submit(contextvars.copy_context().run, make) for _ in range(count)]
        for future in futures:
            try:
                images.append(future.result())
            except Exception as exc:
                errors.append(exc)
    if not images:
        raise errors[0] if errors else RuntimeError("Image generation produced no candidates")
    if errors:
        logger.warning(
            "Image candidates partially failed ok=%d failed=%d first=%s",
            len(images),
            len(errors),
            errors[0],
        )
    return images


def _select_base_image(candidates: Sequence[bytes], *, spec: CreativeSpec, topic: str, prompt: str) -> bytes:
    """Validate survivor set, judge when needed, return the base raster for composition."""
    if not candidates:
        raise ImageReliabilityError("IMAGE_NO_CANDIDATES", "generate", "No valid image candidates were produced")
    if len(candidates) == 1:
        return candidates[0]
    report_image_stage("review")
    brief = spec.slide_prompt.strip() or _brief_core(topic) or strip_platform_labels(spec.caption)
    index = pick_best_image(
        candidates,
        brief=f"{compact_context(brief, 800)} | Intended image: {prompt[:400]}",
    )
    return candidates[index]


def _fix_product_concept_type(concept: VisualConcept, brand: Optional[dict] = None) -> VisualConcept:
    """Reclassify mis-tagged concepts — SaaS brands only (not gyms, coaches, food brands).

    Fixes:
    - Only runs for SaaS/digital brands (guard added)
    - Scans only subject + setting, not medium (medium often contains "natural window light")
    - Proper word boundaries on every keyword
    """
    if not _digital_brand_context("", brand or {}):
        return concept  # non-SaaS: leave concept_type as the LLM decided
    if concept.concept_type not in ("product", "people"):
        return concept
    subject_low = f"{concept.subject} {concept.setting}".lower()  # medium excluded
    if re.search(r"\b(hiring|team|customer|client|testimonial|event|founder story)\b", subject_low):
        return replace(concept, concept_type="people")
    if re.search(
        r"\b(desk|office|workspace|room|sunlit|laptop|computer|screen|window|dashboard)\b", subject_low
    ):
        return replace(concept, concept_type="place")
    if concept.concept_type == "people" and not re.search(
        r"\b(hiring|team|customer|client|testimonial|event)\b", subject_low
    ):
        return replace(concept, concept_type="place")
    return concept


_STOCK_VISUAL_RE = re.compile(
    r"founder\s+(?:working\s+)?at\s+(?:a\s+)?sunlit\s+(?:oak\s+)?(?:wood(?:en)?\s+)?desk|"
    r"richly\s+detailed\s+documentary\s+photograph\s+of\s+a\s+founder|"
    r"premium\s+lifestyle\s+photograph\s+of\s+a\s+founder\s+at\s+a\s+sunlit",
    re.I,
)


def _is_stock_visual_subject(text: str) -> bool:
    return bool(_STOCK_VISUAL_RE.search(text or ""))


_PERSON_SUBJECT_RE = re.compile(
    r"\b(founder|person|people|male|female|man\b|woman\b|entrepreneur|speaking into a microphone)\b",
    re.I,
)


def _is_person_heavy_subject(text: str) -> bool:
    return bool(_PERSON_SUBJECT_RE.search(text or ""))


def _digital_brand_context(topic: str, brand: dict) -> bool:
    hay = f"{topic} {brand.get('industry') or ''} {brand.get('brand_name') or ''}".lower()
    return bool(re.search(r"\bsaas\b|software|platform|b2b|martech|content platform", hay))


def _concept_from_override(value: dict, topic: str, brand: Optional[dict] = None) -> VisualConcept:
    concept = positive_concept(_concept_from_data(value, topic))
    concept = _fix_product_concept_type(concept, brand)
    concept.source = "user"
    return concept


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
    user_prompt: str = "",
    screenshot_bytes: Optional[bytes] = None,
    _force_v1: bool = False,            # internal: bypass v2 flag to prevent recursion
) -> dict[str, CreativeResult]:
    # ── Feature flag: route to LangGraph pipeline v2 ─────────────────────────
    from app.core.config import settings
    if not _force_v1 and settings.image_pipeline_version == "v2":
        from app.social.ai.pipeline.run import run_pipeline
        return run_pipeline(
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
            user_prompt=user_prompt,
            screenshot_bytes=screenshot_bytes,
        )
    # ── v1 monolithic path (default) ─────────────────────────────────────────
    platforms = list(dict.fromkeys(platforms))
    if not platforms:
        raise ValueError("At least one export platform is required")
    if base_image is not None and (not isinstance(base_image, bytes) or not base_image):
        raise ValueError("base_image must contain nonempty image bytes")
    fmt = spec.format if spec.format in FORMATS else "post"
    policy_brand = brand
    topic = clean_request(topic)
    spec = replace(
        spec, format=fmt, platform=(platforms[0] or None) if len(platforms) == 1 else None,
        product_scene=spec.product_scene or product_image is not None,
    )
    if (
        fmt == "post"
        and _is_campaign_hero(spec)
        and not spec.text_overlay
        and base_image is None
        and is_brand_promo(topic, policy_brand)
    ):
        spec = replace(spec, text_overlay=True, auto_copy=True)
    hint_platform = platforms[0] or None
    brand = brand if spec.use_brand else {}
    if spec.style_preset in ("", "auto"):
        spec = replace(spec, style_preset=str(brand.get("visual_style_preset") or "clean_professional"))
    style = (style or "").strip() or _clean(brand.get("visual_style"), 400) or None
    width, height = target_size(fmt, spec.platform)

    concept: Optional[VisualConcept] = None
    warnings: list[str] = []
    copy = OverlayCopy(headline=spec.headline, subtext=spec.subtext, cta=spec.cta)
    wants_copy = _wants_copy(spec)

    ad_mode = (
        base_image is None
        and not spec.render_recipe
        and not spec.product_scene
        and fmt == "post"
        and _is_campaign_hero(spec)
        and wants_copy
        and spec.use_brand
        and spec.auto_copy
        and not spec.concept_override
        and spec.logo_position == "top_left"
    )
    if ad_mode:
        try:
            from app.providers.llm.gemini_image import configured as gemini_ready
            from app.social.ai import ad_creative

            if gemini_ready():
                raw_user = (user_prompt or topic).strip()
                manual_headline = spec.headline
                ads = ad_creative.render_ad_variants(
                    user_prompt=raw_user,
                    caption=spec.caption or "",
                    brand=policy_brand,
                    sizes={p: target_size(fmt, p) for p in platforms},
                    logo_bytes=logo_bytes if spec.include_logo else None,
                    screenshot_bytes=screenshot_bytes,
                    recent_scene_keys=recent_subjects,
                    manual_headline=manual_headline,
                    manual_cta=spec.cta,
                    manual_subtext=spec.subtext,
                    style_preset=spec.style_preset,
                    include_logo=spec.include_logo,
                )
                if ads:
                    from app.providers.llm.gemini_image import _model_id as ad_image_model_id

                    ad_model = ad_image_model_id()
                    logger.info("Ad one-pass creative succeeded platforms=%s", list(ads))
                    return {
                        platform: CreativeResult(
                            image=a.image,
                            width=a.width,
                            height=a.height,
                            copy=OverlayCopy(
                                headline=a.copy.headline,
                                subtext=a.copy.subtext,
                                cta=a.copy.cta,
                            ),
                            prompt=a.prompt,
                            logo_applied=bool(logo_bytes),
                            concept=VisualConcept(
                                concept_type="place",
                                subject=f"[{a.scene_key}] {a.copy.core_message}",
                                source="ad",
                            ),
                            warnings=[],
                            one_pass=True,
                            model_id=ad_model,
                        )
                        for platform, a in ads.items()
                    }
        except Exception as exc:
            logger.warning("Ad one-pass path unavailable, using compositor: type=%s %s", type(exc).__name__, exc)

    if spec.render_recipe:
        copy = OverlayCopy(**spec.render_recipe["copy"])
    elif base_image is None and spec.concept_override:
        concept = _concept_from_override(spec.concept_override, topic, policy_brand)
        # Reject generic stock concepts. For people concepts: only reject for SaaS brands
        # unless the creative policy explicitly allows people (attract/B2B campaign).
        people_allowed = _allow_people_for_creative(topic, policy_brand, spec)
        if _is_stock_visual_subject(concept.subject) or (
            _is_person_heavy_subject(concept.subject)
            and _digital_brand_context(topic, policy_brand)
            and not people_allowed
        ):
            logger.info("Ignoring stock or person-heavy override; using art direction from brief")
            concept = None
        if concept is not None:
            if _requests_copy(spec):
                report_image_stage("concept")
                try:
                    copy = art_direct(topic, spec, policy_brand, style, hint_platform=hint_platform)[1]
                except Exception as exc:
                    logger.warning("Copy direction failed type=%s: %s", type(exc).__name__, exc)
    if concept is None and base_image is None and not spec.render_recipe:
        report_image_stage("concept")
        _last_art_exc: Optional[Exception] = None
        for _attempt in range(2):
            try:
                raw_concept, directed = art_direct(
                    topic, spec, policy_brand, style, hint_platform=hint_platform, recent_subjects=recent_subjects,
                )
                concept = _coerce_concept(raw_concept, policy_brand)
                if _requests_copy(spec):
                    copy = directed
                _last_art_exc = None
                break
            except Exception as exc:
                _last_art_exc = exc
                logger.warning(
                    "Creative art direction attempt %d/2 failed type=%s: %s",
                    _attempt + 1, type(exc).__name__, exc,
                )
        if _last_art_exc is not None:
            logger.warning("Creative art direction failed after 2 attempts, using fallback")
            warnings.append(FALLBACK_WARNING)
            concept = fallback_concept(topic, spec, policy_brand)
    if wants_copy and not copy.headline:
        copy = _fallback_copy(topic, spec, brand)
    copy = _sanitize_copy(copy, spec, policy_brand)
    # campaign_ad triggers the split-banner compositor path.
    # CTA is optional — the compositor renders whatever copy is available.
    campaign_ad = wants_copy and _is_campaign_hero(spec) and fmt == "post"
    provider_by_image: dict[int, str] = {}
    model_by_image: dict[int, str] = {}

    prompt = ""
    generation_prompt = ""
    negative_prompt = None
    if spec.render_recipe:
        prompt = spec.render_recipe["prompt"]
        negative_prompt = spec.render_recipe.get("negativePrompt") or None
    elif concept is not None:
        prompt = compile_image_prompt(concept, spec, brand, style)
        negative_prompt = build_negative_prompt(concept, style, topic)
    else:
        prompt = build_visual_prompt(topic, spec, brand, style)

    generation_prompt = prompt
    recipe_callback = getattr(on_base_ready, "on_recipe_ready", None)
    logger.info(
        "Creative prompt source=%s type=%s chars=%d prompt=%s",
        concept.source if concept else "recipe", concept.concept_type if concept else None, len(prompt), prompt[:400],
    )

    if base_image is None:
        report_image_stage("generate")
        gen_size = generation_size(width, height)
        if product_image is not None:
            from app.social.ai.product_scene import product_cutout, render_product_scene

            cutout = product_cutout(product_image)
            gen_w, gen_h = (int(v) for v in gen_size.split("x"))

            def make() -> bytes:
                data = render_product_scene(cutout, width=gen_w, height=gen_h, prompt=prompt, negative_prompt=negative_prompt)
                validate_image_bytes(data, stage="base")
                return data
        else:
            # For Gemini banners: generate only the photographic scene.
            # The white left panel + text are composited by the split_banner layout below.
            image_prompt = (
                _banner_scene_prompt(concept, spec, brand if spec.use_brand else {})
                if campaign_ad and concept is not None
                else prompt
            )
            generation_prompt = image_prompt

            def make() -> bytes:
                data = generate_post_image(
                    topic=topic,
                    style=style,
                    size=gen_size,
                    mode="create",
                    prompt_override=image_prompt,
                    negative_prompt=(
                        None if campaign_ad
                        else ", ".join(filter(None, [negative_prompt, "people, faces, human figures, founders"]))
                        if _digital_brand_context(topic, brand) and not _allow_people_for_creative(topic, policy_brand, spec)
                        else negative_prompt
                    ),
                )
                raw = data.get("imageB64")
                if not isinstance(raw, (bytes, bytearray)) or not raw:
                    raise RuntimeError("Image provider returned no bytes")
                image = bytes(raw)
                validate_image_bytes(image, stage="base")
                provider_by_image[id(image)] = str(data.get("provider") or "bedrock")
                model_by_image[id(image)] = str(data.get("modelId") or "")
                return image

        if not generation_prompt:
            generation_prompt = prompt
        candidates = _generate_candidates(make, candidate_count(spec))
        base_image = _select_base_image(candidates, spec=spec, topic=topic, prompt=prompt)
        if recipe_callback is not None:
            # Save generation_prompt (the actual prompt sent to the image provider).
            # For campaign banners this is _banner_scene_prompt(); for all others it equals prompt.
            # Using prompt here caused different images on replay (compile_image_prompt ≠ banner scene).
            recipe = {"copy": {key: getattr(copy, key) for key in ("headline", "subtext", "cta")}, "prompt": generation_prompt or prompt}
            if negative_prompt:
                recipe["negativePrompt"] = negative_prompt
            if concept is not None:
                recipe["series"] = series_signature(concept, spec, brand)
            recipe_callback(recipe)
    validate_image_bytes(base_image, stage="base")
    if on_base_ready is not None:
        # Stamp the model ID onto the callback so creative_sets.py can persist it.
        # Guard against built-in methods (e.g. list.append in tests) that don't
        # allow arbitrary attribute assignment.
        try:
            on_base_ready.last_model_id = model_by_image.get(id(base_image), "")
        except (AttributeError, TypeError):
            pass
        on_base_ready(base_image)

    slide_label = None
    if fmt == "carousel" and spec.slide_index and spec.slide_count:
        slide_label = f"{spec.slide_index}/{spec.slide_count}"

    logo_ok = bool(spec.include_logo and logo_bytes and load_logo(logo_bytes, 64, 64) is not None)
    use_lockup = spec.brand_lockup and _is_campaign_hero(spec) and spec.use_brand and bool(brand.get("brand_name")) and not wants_copy
    # Layout is driven by visual treatment, not by which image provider ran.
    # campaign_hero uses full-bleed post layout: photo fills the whole square,
    # text + logo are composited on top with a dark gradient scrim.
    compose_layout = fmt
    results: dict[str, CreativeResult] = {}
    report_image_stage("format")
    from app.social.ai.style_presets import style_profile

    compositor_theme = str(style_profile(spec.style_preset).get("theme") or "dark")
    for platform in platforms:
        width, height = target_size(fmt, platform)
        image = compose_creative(
            base_image,
            width=width,
            height=height,
            layout=compose_layout,
            copy=copy if wants_copy else None,
            logo_bytes=logo_bytes if logo_ok else None,
            logo_position=spec.logo_position,
            primary_color=brand.get("primary_color"),
            accent_color=brand.get("accent_color"),
            slide_label=slide_label,
            brand_lockup=use_lockup,
            brand_name=str(brand.get("brand_name") or "").strip() or None,
            brand_tagline=str(brand.get("tagline") or "").strip() or None,
            lockup_logo=logo_ok,
            theme=compositor_theme,
        )
        validate_image_bytes(image, stage="export")
        results[platform] = CreativeResult(
            image=image, width=width, height=height,
            copy=copy if wants_copy else OverlayCopy(), prompt=generation_prompt or prompt, logo_applied=logo_ok or use_lockup,
            negative_prompt=negative_prompt or "", concept=concept, warnings=list(warnings),
        )
    return results
