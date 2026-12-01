from __future__ import annotations

import colorsys
import contextvars
import logging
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
from app.social.ai.image_judge import pick_best_image, review_image_against_brief
from app.social.ai.image_quality import ImageReliabilityError, validate_image_bytes
from app.social.ai.image_progress import report_image_stage
from app.social.ai.visual_prompt import compact_context
from app.social.ai.visual_skills import strip_platform_labels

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

_DEFAULT_MEDIUM = "commercial photography or illustration appropriate to the concept"
_CHANNEL_MOOD_FALLBACK = "premium, specific and purposeful"
_CLEAN_FINISH = "Plain unbranded surfaces, high detail, professional finish"
_NEGATION_START_RE = re.compile(r"^\s*(?:no|not|without|never|avoid|avoiding|don'?t|do not|zero|free of)\b\s*", re.I)
_NEGATION_TAIL_RE = re.compile(r"\s+(?:with no|without|but no|and no|free of|devoid of)\s+(.+)$", re.I)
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
    scene_from_brief: bool = False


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
        return "focal subjects centered, upper two-thirds active and visually rich, lower third with clean breathing room for text overlay"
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

    subject = concept.subject.strip() if concept.subject else ""
    setting = concept.setting.strip() if concept.setting else ""
    mood = compact_context(concept.mood, 120) if concept.mood else ""
    scene_bits = [bit for bit in (subject, setting, mood) if bit]
    scene = ". ".join(scene_bits)
    accent = describe_color((brand or {}).get("primary_color") or (brand or {}).get("accent_color"))
    composition = compact_context(concept.composition, 160) if concept.composition else ""
    placement = _placement(spec)
    return (
        f"Photograph this exact scene: {scene}. "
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
        "Do not replace the described subjects with a different scene. "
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
        if dropping_list and len(clause.split()) <= 4 and not re.search(
            r"\b(light|photo|desk|laptop|founder|office|warm|soft|natural)\b", clause, re.I
        ):
            dropped.append(clause)
            continue
        dropping_list = False
        tail = _NEGATION_TAIL_RE.search(clause)
        if tail:
            dropped.append(tail.group(1).strip())
            clause = clause[: tail.start()].strip()
        if clause:
            keep.append(clause.strip(" ,"))
    return ", ".join(part for part in keep if part), [item[:60] for item in dropped if item]


def positive_concept(concept: VisualConcept) -> VisualConcept:
    if concept.source == "user" or concept.scene_from_brief:
        return concept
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


def fallback_concept(topic: str, spec: CreativeSpec, brand: dict) -> VisualConcept:
    del brand  # brief-only fallback
    clean_cap = strip_platform_labels(spec.caption) if spec.caption else ""
    primary = _brief_core(topic, 2000) or clean_request(topic) or _brief_core(clean_cap, 1200)
    pieces = [spec.slide_prompt.strip(), primary]
    subject = "; ".join(dict.fromkeys(p for p in pieces if p))
    if not subject:
        subject = clean_generated_text(topic or clean_cap, include_emojis=False)
    kind = "abstract"
    if spec.concept_override:
        raw = str(spec.concept_override.get("conceptType") or spec.concept_override.get("concept_type") or "")
        if raw in CONCEPT_TYPES:
            kind = raw
    logger.info("Fallback concept kind=%s chars=%d", kind, len(subject))
    return VisualConcept(concept_type=kind, subject=subject.strip(), source="fallback")


def _coerce_concept(value: Any) -> VisualConcept:
    if isinstance(value, VisualConcept):
        if not value.subject.strip():
            raise ValueError("Art direction returned no visual subject")
        return value
    subject = clean_generated_text(str(value or ""), include_emojis=False).strip()
    if not subject:
        raise ValueError("Art direction returned no visual subject")
    return VisualConcept(concept_type="abstract", subject=subject)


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
    concept = positive_concept(concept)
    medium = concept.medium or _DEFAULT_MEDIUM
    palette = _palette_for(concept, brand, style)
    style_text = split_negations(style)[0] if style else ""
    series_text = split_negations(spec.series_style)[0] if spec.series_style else ""
    subject_text = concept.subject.strip()
    parts = [
        subject_text,
        concept.setting and f"Setting: {concept.setting.strip()}",
        f"Medium: {medium}",
        style_text and f"Style direction: {style_text}",
        f"Selected visual template: {style_guidance(spec.style_preset)}",
        series_text and f"Series look shared by every slide: {series_text}",
        f"Composition: {(concept.composition.strip() + ', ') if concept.composition else ''}{_composition_hint(spec)}",
        concept.lighting and f"Lighting: {concept.lighting.strip()}",
        f"Mood: {concept.mood.strip() if concept.mood else _CHANNEL_MOOD_FALLBACK}",
        palette and f"Palette: {palette}",
        not (_wants_copy(spec) and _is_campaign_hero(spec)) and _CLEAN_FINISH,
    ]
    return ". ".join(str(p).strip().rstrip(".") for p in parts if p) + "."


def build_negative_prompt(concept: VisualConcept, style: Optional[str] = None, topic: str = "") -> str:
    del topic
    concept = positive_concept(concept)
    photographic = not _is_illustrated(concept, style)
    parts = [_BASE_NEGATIVE, _PHOTO_NEGATIVE if photographic else _ILLUSTRATION_NEGATIVE]
    parts.append(", ".join(concept.avoid[:10]))
    if style:
        parts.append(", ".join(split_negations(style)[1][:4]))
    return ", ".join(p for p in parts if p)[:1200]


def series_signature(concept: VisualConcept, spec: CreativeSpec, brand: dict) -> str:
    concept = positive_concept(concept)
    palette = _palette_for(concept, brand if spec.use_brand else {}, None)
    parts = [concept.medium or _DEFAULT_MEDIUM, palette and f"palette {palette}", concept.lighting and f"lighting {concept.lighting}"]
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


def _concept_from_data(data: dict[str, Any]) -> VisualConcept:
    def raw_text(key: str, alt: str = "") -> str:
        value = data.get(key) or (data.get(alt) if alt else "")
        if not isinstance(value, str):
            value = ", ".join(str(v) for v in value) if isinstance(value, (list, tuple)) else ""
        return clean_generated_text(value, include_emojis=False).strip()

    subject = raw_text("subject", "visual")
    if not subject:
        raise ValueError("Art direction returned no visual subject")
    kind = str(data.get("conceptType") or data.get("concept_type") or "abstract").strip().lower()
    if kind not in CONCEPT_TYPES:
        kind = "abstract"
    raw_avoid = data.get("avoid")
    if isinstance(raw_avoid, str):
        raw_avoid = raw_avoid.split(",")
    avoid = [clean_generated_text(str(item), include_emojis=False).strip() for item in (raw_avoid if isinstance(raw_avoid, (list, tuple)) else [])]
    scene_from_brief = bool(data.get("sceneFromBrief") or data.get("scene_from_brief"))
    return VisualConcept(
        concept_type=kind,
        subject=subject,
        setting=raw_text("setting"),
        medium=raw_text("medium"),
        composition=raw_text("composition"),
        lighting=raw_text("lighting"),
        palette=raw_text("palette"),
        mood=raw_text("mood"),
        avoid=[item for item in avoid if item][:8],
        scene_from_brief=scene_from_brief,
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
    locked_concept: Optional[VisualConcept] = None,
) -> tuple[VisualConcept, OverlayCopy]:
    if locked_concept is not None:
        from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

        policy_brand = brand
        include_emojis = spec.include_emojis and str(brand.get("emoji_usage") or "").strip().casefold() != "never"
        brand = brand if spec.use_brand else {}
        language = brand.get("primary_language") or "en"
        if not _requests_copy(spec):
            return locked_concept, OverlayCopy()
        schema = '{"headline":"...","subtext":"...","cta":"..."}'
        system_prompt = (
            "You are the copywriter for one social post image. Reply with JSON only: "
            f"{schema}. headline: 3-7 words from the brief promise. subtext: optional under 14 words. "
            f"cta: 1-3 words from brand CTA phrases. Copy language: {language}. "
            + ("Emojis allowed sparingly." if include_emojis else "No emojis.")
            + " Do not change or summarize the locked visual scene."
        )
        user_content = f"Locked scene: {locked_concept.subject.strip()}\nBrief: {clean_request(topic)}"
        client, model = _get_llm()
        from app.providers.llm.metering import metering_metadata

        with metering_metadata(stage="art-direction-copy", topic=topic, input_text=user_content[:4000]):
            response = _chat_completion(
                client,
                model=model,
                messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_content}],
                max_completion_tokens=400,
                reasoning_effort=None,
            )
        data = _parse_json_content(_message_text(response.choices[0].message))
        copy = OverlayCopy(
            headline=(spec.headline or str(data.get("headline") or "")).strip("\"'"),
            subtext=spec.subtext or str(data.get("subtext") or ""),
            cta=spec.cta or str(data.get("cta") or ""),
        )
        return locked_concept, _sanitize_copy(copy, spec, policy_brand)

    """LLM art direction: decides scene from brief; template controls look only."""
    del allow_people_override
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

    policy_brand = brand
    include_emojis = spec.include_emojis and str(brand.get("emoji_usage") or "").strip().casefold() != "never"
    brand = brand if spec.use_brand else {}
    topic = clean_request(topic)
    width, height = target_size(spec.format, spec.platform)
    language = brand.get("primary_language") or "en"
    wants_copy = _requests_copy(spec)
    clean_caption = strip_platform_labels(spec.caption) if spec.caption else ""
    effective_platform = spec.platform or hint_platform or ""

    schema = (
        '{"conceptType":"...","subject":"...","setting":"...","medium":"...","composition":"...",'
        '"lighting":"...","palette":"...","mood":"...","avoid":["..."],"sceneFromBrief":false'
        + (',"headline":"...","subtext":"...","cta":"..."}' if wants_copy else "}")
    )
    treatment = (
        "Campaign hero quality when enabled; otherwise restrained minimal styling."
        if _is_campaign_hero(spec)
        else "Minimal treatment: restrained composition and generous negative space."
    )
    from app.social.ai.style_presets import style_guidance, style_profile

    preset = style_profile(spec.style_preset)
    system_prompt = (
        "You are the art director for one social post image. Reply with JSON only: "
        f"{schema}. "
        "The campaign brief / image prompt is the primary source for WHO and WHAT is pictured. "
        "If it already contains a concrete photographable scene (cast, action, setting, camera, lighting), "
        "copy that scene faithfully into subject and setting and set sceneFromBrief to true. "
        "Do not invent a different scene or shorten the brief. "
        "The approved caption adds context only and must not override an explicit scene in the brief. "
        f"conceptType: one of {', '.join(CONCEPT_TYPES)}. "
        "subject: use the full brief scene when concrete; otherwise invent one scene that fits the post. "
        "setting, medium, composition, lighting, palette, mood: short concrete phrases. "
        "Put exclusions only in avoid (up to 8 items). Do not invent logos, UI, statistics, or testimonials. "
        "Any screen is softly lit and unreadable. No written words in the image. "
        f"Framing: {_frame(spec)}. {treatment} "
        f"SELECTED VISUAL TEMPLATE: {preset['label']}. {style_guidance(spec.style_preset)} "
        "The template controls look and layout only, never the subject. "
        "Never copy subjects from template preview images. "
    )
    if spec.product_scene:
        system_prompt += "conceptType must be 'product'. Describe the scene around the product. "
    if spec.series_style:
        system_prompt += "Keep the supplied series look and vary only non-locked details. "
    if wants_copy:
        system_prompt += (
            "headline: 3-7 words from the brief promise. subtext: optional under 14 words from caption. "
            f"cta: 1-3 words from brand CTA phrases. Copy language: {language}. "
            + ("Emojis allowed sparingly." if include_emojis else "No emojis in generated copy.")
        )
    else:
        system_prompt += "Do not generate headline, subtext or CTA. "
    if qa_feedback:
        issues_text = "; ".join(str(i) for i in qa_feedback if i)
        system_prompt += f"Fix these issues from the previous image: {issues_text}. "

    user_lines = []
    if topic.strip():
        user_lines.append(f"Campaign brief (primary): {topic.strip()}")
        if clean_caption:
            user_lines.append(f"Approved caption (context): {clean_caption}")
    else:
        user_lines.append(f"Approved caption (primary): {clean_caption}")
    user_lines.append(f"Format: {spec.format} ({width}x{height}) for {effective_platform or 'social media'}")
    if spec.slide_prompt:
        user_lines.append(f"Slide subject: {spec.slide_prompt.strip()}")
    if style:
        user_lines.append(f"Visual style: {style.strip()}")
    user_lines.extend(_brand_lines(brand))
    palette = _palette_phrase(brand)
    if palette:
        user_lines.append(palette)
    recent = [s.strip() for s in recent_subjects if s and s.strip()][:8]
    if recent:
        user_lines.append("Recent images (vary angle/props, keep locked brief scenes): " + " | ".join(recent))

    from app.providers.llm.metering import metering_metadata

    client, model = _get_llm()
    user_content = "\n".join(user_lines)
    with metering_metadata(stage="art-direction", topic=topic, input_text=user_content[:8000]):
        response = _chat_completion(
            client,
            model=model,
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_content}],
            max_completion_tokens=2000,
            reasoning_effort=None,
        )
    data = _parse_json_content(_message_text(response.choices[0].message))
    concept = replace(_concept_from_data(data), source="llm")
    logger.info(
        "Art direction type=%s from_brief=%s subject=%s",
        concept.concept_type,
        concept.scene_from_brief,
        concept.subject[:200],
    )
    if not wants_copy:
        return concept, OverlayCopy()
    copy = OverlayCopy(
        headline=(spec.headline or str(data.get("headline") or "")).strip("\"'"),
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
        "sceneFromBrief": concept.scene_from_brief,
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
    clean_caption = strip_platform_labels(spec.caption or "")
    directions = _PRODUCT_DIRECTIONS if spec.product_scene else _CONCEPT_DIRECTIONS
    system_prompt = (
        "You are the art director of a top creative agency. Propose exactly 3 clearly different image concepts for one social media post. "
        'Reply with JSON only: {"concepts":[{"title":"2-4 words","conceptType":"...","subject":"...","setting":"...","medium":"...",'
        '"composition":"...","lighting":"...","palette":"...","mood":"...","avoid":["..."],"sceneFromBrief":false}]}. '
        + " ".join(f"Concept {i}: {d}." for i, d in enumerate(directions, 1))
        + f" conceptType: one of {', '.join(CONCEPT_TYPES)}. "
        "If the campaign brief already describes a concrete photographable scene, keep that scene in all three concepts; "
        "vary only camera angle, lighting and minor props; set sceneFromBrief true when copying the brief. "
        "Otherwise invent three different scenes. "
        "Write every field as a positive description; put exclusions only in avoid. "
        "Do not invent product interfaces, statistics, charts, customer identities, testimonials, awards, offers or logos. "
        "The image carries no written words. "
        f"Framing: {_frame(spec)}. "
    )
    if spec.product_scene:
        system_prompt += (
            "The customer's real product photo will be placed in the lower centre of the frame. "
            "Each subject describes the scene around the product. "
        )
    user_lines = []
    if topic.strip():
        user_lines.append(f"Campaign brief (primary): {topic.strip()}")
        if clean_caption:
            user_lines.append(f"Approved caption (context): {clean_caption}")
    else:
        user_lines.append(f"Approved caption (primary): {clean_caption}")
    if style:
        user_lines.append(f"Visual style: {style.strip()}")
    user_lines.extend(_brand_lines(brand))
    palette = _palette_phrase(brand)
    if palette:
        user_lines.append(palette)
    recent = [s.strip() for s in recent_subjects if s and s.strip()][:8]
    if recent:
        user_lines.append("Recent images (vary angle/props, keep locked brief scenes): " + " | ".join(recent))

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
                concept = positive_concept(replace(_concept_from_data(item), source="llm"))
            except ValueError:
                continue
            title = clean_generated_text(str(item.get("title") or ""), include_emojis=False)[:60]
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




def _concept_from_override(value: dict) -> VisualConcept:
    concept = positive_concept(replace(_concept_from_data(value), source="user"))
    if "sceneFromBrief" in value or "scene_from_brief" in value:
        concept = replace(
            concept,
            scene_from_brief=bool(value.get("sceneFromBrief") or value.get("scene_from_brief")),
        )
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
    copy_topic = clean_request(user_prompt) if user_prompt.strip() else topic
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
        concept = _concept_from_override(spec.concept_override)
        if _requests_copy(spec):
            report_image_stage("concept")
            try:
                _, copy = art_direct(
                    copy_topic,
                    spec,
                    policy_brand,
                    style,
                    hint_platform=hint_platform,
                    locked_concept=concept,
                )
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
                concept = _coerce_concept(raw_concept)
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
        copy = _fallback_copy(copy_topic if spec.concept_override else topic, spec, brand)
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

            def make_product() -> bytes:
                data = render_product_scene(cutout, width=gen_w, height=gen_h, prompt=prompt, negative_prompt=negative_prompt)
                validate_image_bytes(data, stage="base")
                return data

            candidates = _generate_candidates(make_product, candidate_count(spec))
            base_image = _select_base_image(candidates, spec=spec, topic=topic, prompt=prompt)
        else:
            # For Gemini banners: generate only the photographic scene.
            # The white left panel + text are composited by the split_banner layout below.
            image_prompt = (
                _banner_scene_prompt(concept, spec, brand if spec.use_brand else {})
                if campaign_ad and concept is not None
                else prompt
            )
            generation_prompt = image_prompt

            def make(img_prompt: str, neg: Optional[str]) -> bytes:
                data = generate_post_image(
                    topic=topic,
                    style=style,
                    size=gen_size,
                    mode="create",
                    prompt_override=img_prompt,
                    negative_prompt=None if campaign_ad else neg,
                )
                raw = data.get("imageB64")
                if not isinstance(raw, (bytes, bytearray)) or not raw:
                    raise RuntimeError("Image provider returned no bytes")
                image = bytes(raw)
                validate_image_bytes(image, stage="base")
                provider_by_image[id(image)] = str(data.get("provider") or "bedrock")
                model_by_image[id(image)] = str(data.get("modelId") or "")
                warn = data.get("warning")
                if isinstance(warn, str) and warn.strip() and warn not in warnings:
                    warnings.append(warn.strip())
                return image

            if not generation_prompt:
                generation_prompt = prompt
            brief_for_qa = spec.slide_prompt.strip() or _brief_core(topic) or strip_platform_labels(spec.caption or "")
            user_locked = concept is not None and concept.source == "user"
            qa_enabled = bool(settings.image_scene_qa)
            qa_round = 0
            first_image: Optional[bytes] = None
            first_issues: list[str] = []

            while True:
                if qa_round == 1:
                    report_image_stage("concept")
                    try:
                        retry_concept, directed = art_direct(
                            topic,
                            spec,
                            policy_brand,
                            style,
                            hint_platform=hint_platform,
                            recent_subjects=recent_subjects,
                            qa_feedback=first_issues,
                        )
                        concept = _coerce_concept(retry_concept)
                        if _requests_copy(spec):
                            copy = directed
                        prompt = compile_image_prompt(concept, spec, brand, style)
                        negative_prompt = build_negative_prompt(concept, style, topic)
                        generation_prompt = (
                            _banner_scene_prompt(concept, spec, brand if spec.use_brand else {})
                            if campaign_ad and concept is not None
                            else prompt
                        )
                    except Exception as exc:
                        logger.warning("Scene QA retry art direction failed type=%s: %s", type(exc).__name__, exc)
                        base_image = first_image
                        break

                img_prompt = (
                    _banner_scene_prompt(concept, spec, brand if spec.use_brand else {})
                    if product_image is None and campaign_ad and concept is not None
                    else generation_prompt or prompt
                )
                candidates = _generate_candidates(lambda: make(img_prompt, negative_prompt), candidate_count(spec))
                chosen = _select_base_image(candidates, spec=spec, topic=topic, prompt=prompt)

                if not qa_enabled:
                    base_image = chosen
                    generation_prompt = img_prompt
                    break

                try:
                    issues = review_image_against_brief(chosen, brief=brief_for_qa, prompt=img_prompt)
                except Exception as exc:
                    logger.warning("Scene QA review failed type=%s: %s", type(exc).__name__, exc)
                    issues = []
                if user_locked:
                    if issues:
                        warnings.extend(f"Image review: {item}" for item in issues[:6])
                    base_image = chosen
                    generation_prompt = img_prompt
                    break

                if qa_round == 0:
                    first_image = chosen
                    first_issues = issues
                    if not issues:
                        base_image = chosen
                        generation_prompt = img_prompt
                        break
                    qa_round = 1
                    continue

                if len(issues) < len(first_issues):
                    base_image = chosen
                    generation_prompt = img_prompt
                else:
                    base_image = first_image or chosen
                    generation_prompt = img_prompt
                    if first_issues:
                        warnings.append("Image review: " + "; ".join(first_issues[:4]))
                break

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
