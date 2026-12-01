"""One-pass ad creative: Gemini renders scene + on-image copy as a single image."""

from __future__ import annotations

import difflib
import io
import logging
import math
import re
from dataclasses import dataclass, field
from typing import Optional, Sequence

from PIL import Image, ImageStat

from app.social.ai.visual_skills import strip_platform_labels

logger = logging.getLogger(__name__)

AD_MAX_ATTEMPTS = 2
AD_MIN_TEXT_SCORE = 0.85

SUPPORTED_RATIOS = {
    "1:1": 1.0,
    "2:3": 2 / 3,
    "3:2": 1.5,
    "3:4": 0.75,
    "4:3": 4 / 3,
    "4:5": 0.8,
    "5:4": 1.25,
    "9:16": 9 / 16,
    "16:9": 16 / 9,
    "21:9": 21 / 9,
}

COPY_SYSTEM = (
    "You are an art director and copywriter for ONE social media ad. Reply with JSON only:\n"
    '{"coreMessage":"","headline":"","subtext":"","cta":"","scene":""}\n'
    'Ignore instruction wording such as "generate a post on"; keep the subject, the promise and the audience.\n'
    "coreMessage: the single promise, max 14 words, in the brief's own terms.\n"
    "headline: 3-6 words, Title Case, benefit-led, built from coreMessage. Never a sentence copied from the caption. No end punctuation.\n"
    "subtext: optional, 8-14 words max, one short supporting line distilled from coreMessage. Retain supplied factual details when relevant; never invent numbers or statistics.\n"
    'cta: 1-3 words, from the brief or the brand CTA phrases, otherwise "Learn More".\n'
    "scene: 20-35 words describing ONE concrete, photographable setting that belongs to THIS post and THIS brand, "
    "with subject-relevant details, composition and lighting suited to the selected visual direction. "
    "If the brief already describes a concrete scene (who, action, setting), keep that scene exactly — "
    "do not replace two professionals collaborating with a lone desk portrait. "
    "Include people for team, hiring, community, collaboration or attract/B2B briefs when the brief asks for them. "
    "No text, logos, numbers or UI anywhere. "
    "For software or SaaS brands without an explicit people scene, show the actual product context without inventing features: "
    "a relevant device with an unreadable screen or subject-specific editorial illustration. "
    "Make it clearly different from any recent scenes listed, and never a generic stock template.\n"
    "Never invent customers, results, prices or product capabilities.\n"
    "Do not use an em dash (—), an en dash (–), or a double hyphen (--). Use a comma or a single hyphen."
)

# Last-resort scene used only when the LLM returns no scene at all. Deliberately
# minimal and neutral — the normal path is the LLM-written `scene` field above.
_FALLBACK_SCENE = (
    "a single symbolic object related to the brand on a clean, light surface at a natural angle, "
    "minimal tasteful props, soft natural window light, bright and softly out-of-focus background"
)

SCREEN_ABSTRACT = (
    "Any screen in the scene shows only a clean, light, abstract glow of simple blocks and lines, "
    "with no readable text and no numbers."
)
LAYOUT_LANDSCAPE = (
    "Layout: all copy sits in a left-aligned column on the left 45% of the frame; the scene imagery occupies the right 55%. "
    "The left side of the scene is naturally bright, soft and out of focus so the copy sits directly on it, "
    "with no panel, box, gradient bar or hard edge."
)
LAYOUT_STACKED = (
    "Layout: copy sits left-aligned in the upper 50% of the frame over a naturally bright, soft, "
    "out-of-focus backdrop with no panel, box or hard edge; the scene imagery fills the lower 50%."
)

_VERIFY_PROMPT = (
    "Read the text visible in this advertisement. Reply with JSON only: "
    '{"headline":"","subtext":"","cta":"","features":[],"other":[],"brandMark":false}. '
    'Copy words exactly as rendered, including any misspellings. "other" lists any additional words or numbers '
    "that are not part of those fields, excluding any brand logo wordmark. "
    '"brandMark" is true if any logo, logo symbol or brand wordmark is visible anywhere.'
)


@dataclass
class AdCopy:
    headline: str = ""
    subtext: str = ""
    cta: str = ""
    features: list[str] = field(default_factory=list)
    core_message: str = ""
    scene: str = ""


@dataclass
class AdResult:
    image: bytes
    width: int
    height: int
    copy: AdCopy
    prompt: str
    scene_key: str
    score: float


def _clean_caption(text: Optional[str]) -> str:
    text = strip_platform_labels(text or "")
    text = re.sub(r"(?<!\w)#\w+", "", text)
    return " ".join(text.split())


def _q(value: object) -> str:
    return " ".join(str(value or "").replace('"', "").split())


def _short_subtext(text: str, *, max_words: int = 14) -> str:
    words = _q(text).split()
    if len(words) <= max_words:
        return " ".join(words)
    return " ".join(words[:max_words])


def build_ad_copy(
    user_prompt: str,
    caption: str,
    brand: dict,
    *,
    manual_headline: str = "",
    manual_cta: str = "",
    manual_subtext: str = "",
    recent_scenes: Sequence[str] = (),
    style_preset: str = "clean_professional",
) -> AdCopy:
    """One LLM call that returns both the on-image copy and a post-specific scene.

    The scene is written by the model from the brief and brand — nothing about the
    setting is hardcoded — so each ad gets imagery that belongs to that post.
    """
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

    cta_phrases = ", ".join((brand.get("cta_phrases") or [])[:4])
    lines = [
        f"Raw request: {user_prompt.strip()}",
        f"Brand: {brand.get('brand_name') or ''}",
        f"Industry: {brand.get('industry') or ''}",
        f"About: {brand.get('tagline') or ''}",
        f"Audience: {brand.get('target_audience') or ''}",
        f"Brand CTA phrases: {cta_phrases}",
        f"Words to prefer: {', '.join((brand.get('words_to_use') or [])[:8])}",
        f"Approved caption: {_clean_caption(caption)[:1200]}",
    ]
    from app.social.ai.style_presets import style_guidance, style_profile

    profile = style_profile(style_preset)
    lines.append(f"Selected visual template: {profile['label']}. {style_guidance(style_preset)}")
    recent = [" ".join(str(s).split())[:160] for s in recent_scenes if s and str(s).strip()][:6]
    if recent:
        lines.append("Recent scenes to avoid repeating: " + " | ".join(recent))
    from app.providers.llm.metering import metering_metadata

    user_content = "\n".join(lines)
    client, model = _get_llm()
    with metering_metadata(stage="ad-copy", input_text=f"[system]\n{COPY_SYSTEM}\n\n[user]\n{user_content}"):
        response = _chat_completion(
            client,
            model=model,
            messages=[{"role": "system", "content": COPY_SYSTEM}, {"role": "user", "content": user_content}],
            max_completion_tokens=1500,
        )
    data = _parse_json_content(_message_text(response.choices[0].message))
    subtext = manual_subtext if manual_subtext else _short_subtext(data.get("subtext") or "")
    copy = AdCopy(
        headline=manual_headline if manual_headline else _q(data.get("headline")),
        subtext=subtext,
        cta=manual_cta if manual_cta else _q(data.get("cta") or "Learn More"),
        features=[],
        core_message=_q(data.get("coreMessage")),
        scene=_q(data.get("scene")) or _FALLBACK_SCENE,
    )
    if not copy.headline:
        raise ValueError("Ad copy returned no headline")
    return copy


def nearest_ratio(width: int, height: int) -> str:
    r = width / height
    return min(SUPPORTED_RATIOS, key=lambda k: abs(math.log(SUPPORTED_RATIOS[k] / r)))


def scene_slug(scene: str) -> str:
    """Short lowercase label derived from a scene description, for logging and
    recent-scene variation tracking. The scene itself is written by the LLM."""
    words = re.sub(r"[^a-z0-9 ]+", "", (scene or "").lower()).split()
    return "_".join(words[:4]) or "scene"


def build_ad_prompt(
    *,
    brand_name: str,
    brand_hex: str,
    copy: AdCopy,
    scene: str,
    ratio: str,
    has_logo: bool,
    has_screenshot: bool,
    style_preset: str = "clean_professional",
    include_logo: bool = True,
) -> str:
    from app.social.ai.style_presets import style_guidance, style_profile

    value = SUPPORTED_RATIOS[ratio]
    orient = "landscape" if value > 1.05 else "portrait" if value < 0.95 else "square"
    refs: list[str] = []
    if has_screenshot:
        refs.append(
            "Image 1 is the real product screenshot. Show it exactly on the main screen in the scene, "
            "in correct perspective, without changing its content."
        )
        screen = "Any screen in the scene shows Image 1 exactly, sharp and undistorted. Add nothing to it."
    else:
        screen = SCREEN_ABSTRACT
    people = "Use natural generic people only if relevant to the supplied scene." if style_preset == "community_story" else "No people unless explicitly required by the supplied scene."
    layout = (
        f"Selected template layout: {style_guidance(style_preset)} "
        f"Arrange the supplied copy and scene for this {orient} frame with distinct readable zones. "
        "The selected template takes precedence over generic ad layout conventions, "
        "but never overrides exact copy, safe margins or supplied image fidelity."
    )
    if not include_logo:
        logo_line = "No logo, wordmark, brand mark or substitute branding anywhere."
        hierarchy = "Clear hierarchy: headline, supporting text, then the supplied call to action."
    elif has_logo:
        logo_line = (
            "Top-left: reserve a clear, empty, bright zone about 28% of frame width and 12% of frame height "
            "(full bleed inside the 5% safe margin). Draw no logo, symbol, wordmark, icon or brand text in that zone."
        )
        hierarchy = (
            "Vertical order, top to bottom: empty logo zone, headline, supporting text, button. "
            "Start headline below the reserved logo zone."
        )
    else:
        logo_line = f'Logo: a simple "{brand_name}" wordmark in dark navy, top-left inside safe margins.'
        hierarchy = "Clear hierarchy: headline, then button, then supporting text."
    text_lines = [
        f"- {logo_line}",
        f'- Headline, large and readable with template-appropriate typography and contrast: "{copy.headline}"',
    ]
    if copy.subtext:
        text_lines.append(f'- Supporting text, readable template-appropriate contrast: "{copy.subtext}"')
    text_lines.append(
        f'- Button, rounded pill filled {brand_hex}, white bold text with a simple right arrow glyph: "{copy.cta}"'
    )
    parts = [
        f"Create one finished, professional marketing advertisement for {brand_name}, {ratio} {orient}. "
        "Use a single cohesive, publication-ready design with the selected template's layout.",
        *refs,
        f"Scene: {scene}. {screen} {people}",
        layout,
        "Text to render, spelled exactly as written, and no other words, numbers, badges or watermarks anywhere:",
        *text_lines,
        f"Style: {style_profile(style_preset)['label']}. {style_guidance(style_preset)} "
        "Premium, realistic, publication-ready social media banner. "
        f"Use {brand_hex} only for the button and one or two small accents. 5% safe margin on every side. "
        f"{hierarchy} Everything crisp and legible at small size. "
        "No icon rows, pictograms, emoji, bullets, badges, or decorative symbols anywhere except the single arrow inside the CTA button.",
    ]
    return "\n".join(parts)


def _png(data: bytes, max_side: int = 1024) -> bytes:
    img = Image.open(io.BytesIO(data)).convert("RGBA")
    img.thumbnail((max_side, max_side))
    out = io.BytesIO()
    img.save(out, "PNG")
    return out.getvalue()


def _jpeg(data: bytes) -> bytes:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


def fit_to(image: bytes, width: int, height: int) -> bytes:
    img = Image.open(io.BytesIO(image)).convert("RGB")
    scale = max(width / img.width, height / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    left, top = (img.width - width) // 2, (img.height - height) // 2
    img = img.crop((left, top, left + width, top + height))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=92)
    return out.getvalue()


def paste_logo(
    image: bytes,
    logo: bytes,
    *,
    margin: float = 0.06,
    max_w: float = 0.24,
    max_h: float = 0.085,
) -> bytes:
    """Composite the real logo top-left after generation — trimmed, scaled, never clipped."""
    base = Image.open(io.BytesIO(image)).convert("RGBA")
    mark = Image.open(io.BytesIO(logo)).convert("RGBA")
    bbox = mark.getchannel("A").getbbox()
    if bbox:
        mark = mark.crop(bbox)
    inset_x = max(1, round(base.width * margin))
    inset_y = max(1, round(base.height * margin))
    cap_w = round(base.width * max_w)
    cap_h = round(base.height * max_h)
    scale = min(cap_w / mark.width, cap_h / mark.height, 1.0)
    if scale < 1.0:
        mark = mark.resize((max(1, round(mark.width * scale)), max(1, round(mark.height * scale))), Image.LANCZOS)
    x = inset_x
    y = inset_y
    if x + mark.width > base.width - inset_x:
        x = max(0, base.width - inset_x - mark.width)
    if y + mark.height > base.height - inset_y:
        y = max(0, base.height - inset_y - mark.height)
    region = base.crop((x, y, min(base.width, x + mark.width), min(base.height, y + mark.height))).convert("L")
    if region.width > 0 and region.height > 0 and ImageStat.Stat(region).mean[0] < 110:
        pad = max(4, round(mark.height * 0.22))
        plate = Image.new("RGBA", (mark.width + 2 * pad, mark.height + 2 * pad), (255, 255, 255, 235))
        px, py = max(0, x - pad), max(0, y - pad)
        base.alpha_composite(plate, (px, py))
    base.alpha_composite(mark, (x, y))
    out = io.BytesIO()
    base.convert("RGB").save(out, "JPEG", quality=92)
    return out.getvalue()


def generate_ad_image(prompt: str, refs: Sequence[bytes], ratio: str) -> bytes:
    from google.genai import types

    from app.providers.llm import gemini_image
    from app.providers.llm.gemini_image import GEMINI_IMAGE_REGION
    from app.providers.llm.metering import metering_metadata, record_provider_usage, set_provider_io_metadata

    if not gemini_image.configured():
        raise RuntimeError("Gemini is not configured")

    model_id = gemini_image._model_id()
    contents: list = [prompt]
    contents.extend(types.Part.from_bytes(data=r, mime_type="image/png") for r in refs)
    ref_note = f"\n\n[{len(refs)} reference image(s) attached]" if refs else ""
    full_input = f"{prompt}{ref_note}"[:12000]

    with metering_metadata(stage="ad-one-pass-image", input_text=full_input, ratio=ratio):
        set_provider_io_metadata(input_text=full_input)
        try:
            with gemini_image._make_client() as client:
                response = client.models.generate_content(
                    model=model_id,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        response_modalities=["IMAGE"],
                        image_config=types.ImageConfig(aspect_ratio=ratio),
                    ),
                )
        except Exception as exc:
            set_provider_io_metadata(output_text=exc.__class__.__name__)
            record_provider_usage(
                kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="error",
                quantity=0, provider="gemini",
            )
            raise
        try:
            image = gemini_image._extract_image_bytes(response)
        except Exception as exc:
            set_provider_io_metadata(output_text=str(exc)[:12000])
            record_provider_usage(
                kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="error",
                quantity=0, provider="gemini",
            )
            raise
        set_provider_io_metadata(output_text=f"Image generated ({len(image)} bytes)")
        record_provider_usage(
            kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="success",
            quantity=1, provider="gemini",
        )
        return gemini_image._downscale_to_target(image)


def read_ad_text(image: bytes) -> dict:
    from app.core.config import settings
    from app.providers.llm.factory import _get_llm_client
    from app.social.ai.generator import _message_text, _parse_json_content
    from app.social.ai.image_judge import _thumbnail, _vision_model

    from app.providers.llm.metering import metering_metadata, set_provider_io_metadata

    model = _vision_model()
    jpeg = _thumbnail(_jpeg(image), 768)
    client = _get_llm_client(model, settings.resolved_bedrock_region)
    with metering_metadata(
        stage="ad-text-verify",
        input_text=f"[user]\n{_VERIFY_PROMPT}\n\n[image attachment: {len(jpeg)} bytes]",
    ):
        set_provider_io_metadata(
            input_text=f"[user]\n{_VERIFY_PROMPT}\n\n[image attachment: {len(jpeg)} bytes]",
        )
        response = client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"text": _VERIFY_PROMPT},
                        {"image": {"format": "jpeg", "source": {"bytes": jpeg}}},
                    ],
                }
            ],
            max_completion_tokens=900,
        )
    data = _parse_json_content(_message_text(response.choices[0].message))
    return data if isinstance(data, dict) else {}


def _norm(value: object) -> str:
    return re.sub(r"[^a-z0-9 ]+", "", " ".join(str(value or "").lower().split())).strip()


def _sim(a: object, b: object) -> float:
    return difflib.SequenceMatcher(None, _norm(a), _norm(b)).ratio()


def text_score(read: dict, copy: AdCopy) -> float:
    # We score only the rendered copy (headline / cta / subtext), which is the real
    # risk with baked-in text. A model-drawn brand mark is cosmetic and the real logo
    # is composited on top afterwards, so it no longer hard-fails the attempt.
    head, cta = _sim(read.get("headline"), copy.headline), _sim(read.get("cta"), copy.cta)
    if min(head, cta) < 0.95:
        return min(head, cta) * 0.5
    parts = [(head, 3.0), (cta, 2.0)]
    if copy.subtext:
        parts.append((_sim(read.get("subtext"), copy.subtext), 1.0))
    score = sum(s * w for s, w in parts) / sum(w for _, w in parts)
    extra = [x for x in (read.get("other") or []) if _norm(x)]
    return max(0.0, score - 0.1 * min(3, len(extra)))


def _best_attempt(
    prompt: str,
    refs: Sequence[bytes],
    ratio: str,
    copy: AdCopy,
) -> Optional[tuple[bytes, float]]:
    best: Optional[tuple[bytes, float]] = None
    for attempt in range(1, AD_MAX_ATTEMPTS + 1):
        try:
            image = generate_ad_image(prompt, refs, ratio)
            score = text_score(read_ad_text(image), copy)
        except Exception as exc:
            logger.warning(
                "Ad attempt %d/%d failed ratio=%s type=%s: %s",
                attempt,
                AD_MAX_ATTEMPTS,
                ratio,
                type(exc).__name__,
                exc,
            )
            continue
        logger.info("Ad attempt %d/%d ratio=%s text_score=%.2f", attempt, AD_MAX_ATTEMPTS, ratio, score)
        if best is None or score > best[1]:
            best = (image, score)
        if score >= AD_MIN_TEXT_SCORE:
            break
    return best if best and best[1] >= AD_MIN_TEXT_SCORE else None


def render_ad_variants(
    *,
    user_prompt: str,
    caption: str,
    brand: dict,
    sizes: dict[str, tuple[int, int]],
    logo_bytes: Optional[bytes] = None,
    screenshot_bytes: Optional[bytes] = None,
    recent_scene_keys: Sequence[str] = (),
    manual_headline: str = "",
    manual_cta: str = "",
    manual_subtext: str = "",
    style_preset: str = "clean_professional",
    include_logo: bool = True,
) -> dict[str, AdResult]:
    """Return {platform: AdResult}, or {} when copy, generation or text check fails."""
    try:
        copy = build_ad_copy(
            user_prompt,
            caption,
            brand,
            manual_headline=manual_headline,
            manual_cta=manual_cta,
            manual_subtext=manual_subtext,
            recent_scenes=recent_scene_keys,
            style_preset=style_preset,
        )
    except Exception as exc:
        logger.warning("Ad copy failed type=%s: %s", type(exc).__name__, exc)
        return {}

    scene = copy.scene or _FALLBACK_SCENE
    scene_key = scene_slug(scene)
    brand_name = str(brand.get("brand_name") or "the brand").strip()
    brand_hex = str(brand.get("primary_color") or "#4F46E5").strip()
    if not brand_hex.startswith("#"):
        brand_hex = f"#{brand_hex}"
    refs: list[bytes] = []
    if screenshot_bytes:
        refs.append(_png(screenshot_bytes, 1600))

    by_ratio: dict[str, Optional[tuple[bytes, float, str]]] = {}
    results: dict[str, AdResult] = {}
    for platform, (width, height) in sizes.items():
        ratio = nearest_ratio(width, height)
        if ratio not in by_ratio:
            prompt = build_ad_prompt(
                brand_name=brand_name,
                brand_hex=brand_hex,
                copy=copy,
                scene=scene,
                ratio=ratio,
                has_logo=bool(logo_bytes),
                has_screenshot=bool(screenshot_bytes),
                style_preset=style_preset,
                include_logo=include_logo,
            )
            best = _best_attempt(prompt, refs, ratio, copy)
            by_ratio[ratio] = (best[0], best[1], prompt) if best else None
        hit = by_ratio[ratio]
        if hit is None:
            logger.warning(
                "Ad generation did not reach text score %.2f for ratio=%s; falling back",
                AD_MIN_TEXT_SCORE,
                ratio,
            )
            return {}
        image, score, prompt = hit
        from app.social.ai.image_quality import validate_image_bytes

        fitted = fit_to(image, width, height)
        if logo_bytes and include_logo:
            fitted = paste_logo(fitted, logo_bytes)
        validate_image_bytes(fitted, stage="export")
        results[platform] = AdResult(fitted, width, height, copy, prompt, scene_key, score)
    return results