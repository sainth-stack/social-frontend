from __future__ import annotations

import contextvars
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Optional, Sequence

from app.social.ai import creative as c
from app.social.ai.caption_sanitize import normalize_generated_text as clean_text
from app.social.ai.compositor import OverlayCopy, compose_creative, load_logo
from app.social.ai.image_generator import generate_post_image
from app.social.ai.image_progress import report_image_stage
from app.social.ai.image_quality import ImageReliabilityError, validate_image_bytes
from app.social.ai.visual_prompt import compact_context, strip_platform_labels

logger = logging.getLogger(__name__)

TECHNICAL_NEGATIVE = "people, person, faces, hands, human figures, silhouettes, portraits, text, letters, words, numbers, watermark, logo, signature, blurry, low quality, jpeg artifacts, distorted, cropped subject"
MAX_ROUNDS = 2


class ImagePipelineError(ImageReliabilityError):
    retryable = True


@dataclass
class Direction:
    prompt: str
    subject: str = ""
    look: str = ""
    avoid: list[str] = field(default_factory=list)
    copy: OverlayCopy = field(default_factory=OverlayCopy)

    @property
    def negative(self) -> str:
        return ", ".join(part for part in (TECHNICAL_NEGATIVE, ", ".join(self.avoid)) if part)[:1200]


@dataclass
class Verdict:
    acceptable: bool
    score: float
    issues: list[str]


def _text(value: Any, limit: int) -> str:
    if not isinstance(value, (str, int, float)):
        return ""
    return " ".join(clean_text(str(value), include_emojis=False).split())[:limit]


def _brand_context(brand: dict) -> list[str]:
    lines = c._brand_lines(brand)
    palette = c._palette_phrase(brand)
    if palette:
        lines.append(palette)
    override = str(brand.get("system_prompt_override") or "")
    site = re.search(r"^Website:[ \t]*([^\n]*)", override, flags=re.MULTILINE)
    if site and site.group(1).strip():
        lines.append(f"Website: {site.group(1).strip()[:200]}")
    notes = re.sub(r"^Website:[^\n]*(?:\n|$)", "", override, flags=re.MULTILINE).strip()
    if notes:
        lines.append(f"Brand notes (context only): {compact_context(notes, 500)}")
    return lines


def _wants_text(spec: c.CreativeSpec) -> bool:
    return c._wants_copy(spec)


def _user_copy_wins(spec: c.CreativeSpec, written: OverlayCopy) -> OverlayCopy:
    return OverlayCopy(
        headline=spec.headline or written.headline,
        subtext=spec.subtext or written.subtext,
        cta=spec.cta or written.cta,
    )


def direct_image(
    *,
    topic: str,
    spec: c.CreativeSpec,
    brand: dict,
    policy_brand: dict,
    style: Optional[str],
    hint_platform: Optional[str],
    recent_subjects: Sequence[str] = (),
    feedback: Sequence[str] = (),
) -> Direction:
    from app.providers.llm.metering import metering_metadata
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content

    wants_text = _wants_text(spec)
    language = brand.get("primary_language") or policy_brand.get("primary_language") or "en"
    emojis = spec.include_emojis and str(policy_brand.get("emoji_usage") or "").strip().casefold() != "never"
    locked = spec.scene.strip() or str((spec.concept_override or {}).get("subject") or "").strip()
    brief = (topic or "").strip()
    caption = strip_platform_labels(spec.caption) if spec.caption else ""

    schema = '{"imagePrompt":"...","subject":"...","look":"...","avoid":["..."]'
    schema += ',"headline":"...","subtext":"...","cta":"..."}' if wants_text else "}"
    system = (
        "You are the art director for one social media post image. The brand profile and the post brief are your only sources of truth.\n"
        f"Reply with JSON only: {schema}\n"
        "imagePrompt: 50 to 85 words, at most 600 characters, written for an image generator. Describe one specific scene: what is in frame, "
        "what is happening, the setting, camera angle, lighting, colour palette and mood. Choose photography, illustration or another "
        "medium to suit the brief and this brand. Follow the brand's image style and colours when given. "
        "The approved caption is the final message; the brief supplies intent and explicit requirements. Resolve obsolete brief details in favour of the current caption. "
        "If the user confirms a scene, preserve its subject and composition, including during corrections. "
        "Never include people, faces, hands, body parts, silhouettes or human figures, even in illustrations or reflections. "
        "For posts about people, communicate the idea using relevant objects or environments instead. "
        "Use publication-quality art direction: clear focal hierarchy, intentional lighting, material detail, considered palette and balanced negative space. "
        "Do not substitute generic offices, laptops or stock business symbols unless the post specifically calls for them.\n"
        "Describe only what should appear. Put anything to exclude in avoid (up to 8 short items).\n"
        "subject: a short phrase for what is pictured. look: one sentence naming the medium, lighting and palette, so a series of images can match.\n"
        "The picture must contain no written words, letters, numbers, logos or interface text. "
        "Never invent products, prices, people's identities, statistics, awards or testimonials that the brief does not state.\n"
        f"Framing: {c._frame(spec)}.\n"
    )
    if wants_text:
        system += (
            "Keep calm open space for text that is added afterwards. "
            "headline: 3 to 7 words from the brief's promise. subtext: optional, under 14 words. "
            f"cta: 1 to 3 words, taken from the brand's call-to-action phrases when they fit. Copy language: {language}. "
            + ("Emojis allowed sparingly." if emojis else "No emojis.")
            + "\n"
        )
    else:
        system += "Do not write a headline, subtext or cta.\n"
    if spec.series_style:
        system += "Match the supplied series look and vary only the subject.\n"
    if feedback:
        system += "The previous image was rejected for these reasons. Fix them in the new prompt: " + "; ".join(str(item) for item in feedback if item) + ".\n"

    lines: list[str] = []
    if spec.visual_template:
        from app.social.ai.visual_templates import visual_template

        template = visual_template(spec.visual_template)
        lines.append(f"User-selected template: {template['name']}. {template['direction']}")
    if locked:
        lines.append(f"Locked scene chosen by the user (keep it, add camera, lighting and palette): {locked}")
    if brief:
        lines.append(f"Post brief: {brief}")
    if caption:
        lines.append(f"Approved caption (context): {caption}")
    if spec.slide_prompt:
        lines.append(f"Slide subject: {spec.slide_prompt.strip()}")
        if locked:
            lines.append("For this carousel slide, keep the confirmed scene's visual treatment and adapt its objects to this slide's subject. Do not repeat the same picture on every slide.")
    if spec.series_style:
        lines.append(f"Series look: {spec.series_style}")
    lines.append(f"Format: {spec.format} for {spec.platform or hint_platform or 'social media'}")
    if style:
        lines.append(f"Visual style direction: {style.strip()}")
    lines.extend(_brand_context(brand))
    recent = [item.strip() for item in recent_subjects if item and item.strip()][:8]
    if recent:
        lines.append("Recent images (choose a different scene unless the scene is locked): " + " | ".join(recent))
    user = "\n".join(lines)

    try:
        client, model = _get_llm()
        with metering_metadata(stage="image-director", topic=topic, input_text=f"[system]\n{system}\n\n[user]\n{user}"[:8000]):
            response = _chat_completion(
                client,
                model=model,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                max_completion_tokens=1600,
                reasoning_effort=None,
            )
        data = _parse_json_content(_message_text(response.choices[0].message))
    except Exception as exc:
        logger.warning("Image direction failed type=%s", type(exc).__name__)
        raise ImagePipelineError("IMAGE_DIRECTION_FAILED", "concept", "We couldn't plan the image. Please try again.") from exc

    prompt = _text(data.get("imagePrompt"), 1400) if isinstance(data, dict) else ""
    if len(prompt) < 20:
        raise ImagePipelineError("IMAGE_DIRECTION_INVALID", "concept", "We couldn't plan the image. Please try again.")
    avoid = data.get("avoid")
    if isinstance(avoid, str):
        avoid = avoid.split(",")
    avoid_items = [_text(item, 60) for item in (avoid if isinstance(avoid, list) else [])]
    copy = OverlayCopy()
    if wants_text:
        copy = OverlayCopy(
            headline=(spec.headline or _text(data.get("headline"), 120)).strip("\"'"),
            subtext=spec.subtext or _text(data.get("subtext"), 160),
            cta=spec.cta or _text(data.get("cta"), 60),
        )
    return Direction(
        prompt=prompt,
        subject=_text(data.get("subject"), 200) or prompt[:200],
        look=_text(data.get("look"), 240),
        avoid=[item for item in avoid_items if item][:8],
        copy=copy,
    )


def _thumb(data: bytes) -> bytes:
    from app.social.ai.image_judge import _thumbnail

    return _thumbnail(data)


def judge_images(candidates: Sequence[bytes], *, brief: str, prompt: str, text_added_later: bool) -> list[Verdict]:
    from app.providers.llm.factory import _get_llm_client
    from app.providers.llm.metering import metering_metadata, set_provider_io_metadata
    from app.core.config import settings
    from app.social.ai.generator import _message_text, _parse_json_content
    from app.social.ai.image_judge import _vision_model

    rules = (
        "1. It shows the scene the brief asks for (same cast, action and setting) and fits the intended image.\n"
        "2. No visible text, letters, numbers, logos or interface labels"
        + (" (text is added later by the tool)." if text_added_later else ".")
        + "\n3. No malformed anatomy, warped objects or unreadable composition.\n"
        "4. It is not a generic stock cliche unrelated to the brief.\n"
        "5. No people, faces, hands, body parts, human silhouettes or human figures, including illustrations and reflections.\n"
        "6. Intentional composition, refined lighting and material detail; no clutter, cheap clip art or irrelevant decorative objects.\n"
        "7. It follows the user-selected template and confirmed scene described in the intended image."
    )
    instruction = (
        "You are a strict creative director reviewing images for one social media post.\n"
        f"Post brief: {brief[:1200]}\nIntended image: {prompt[:800]}\n"
        f"An image is acceptable only if all of these hold:\n{rules}\n"
        f"Review each of the {len(candidates)} images in order. "
        'Reply with JSON only: {"images":[{"relevance":0,"quality":0,"acceptable":true,"peoplePresent":false,"issues":["short problem, max 15 words"]}]}. '
        "relevance and quality are 0 to 10. Include peoplePresent as a boolean for every image. Use an empty issues list when acceptable."
    )
    content: list[dict] = [{"text": instruction}]
    for index, data in enumerate(candidates):
        content.append({"text": f"Image {index + 1}:"})
        content.append({"image": {"format": "jpeg", "source": {"bytes": _thumb(data)}}})
    try:
        model = _vision_model()
        client = _get_llm_client(model, settings.resolved_bedrock_region)
        with metering_metadata(stage="image-judge", input_text=f"[user]\n{instruction}\n\n[image attachments: {len(candidates)}]"):
            set_provider_io_metadata(input_text=f"[user]\n{instruction}\n\n[image attachments: {len(candidates)}]")
            response = client.chat.completions.create(model=model, messages=[{"role": "user", "content": content}], max_completion_tokens=700)
        data = _parse_json_content(_message_text(response.choices[0].message))
        rows = data.get("images") if isinstance(data, dict) else None
        if not isinstance(rows, list) or len(rows) != len(candidates) or not all(isinstance(row, dict) for row in rows):
            raise ValueError("review reply did not match the candidates")
        verdicts: list[Verdict] = []
        for row in rows:
            if not isinstance(row.get("peoplePresent"), bool) or not isinstance(row.get("acceptable"), bool) or not isinstance(row.get("issues"), list):
                raise ValueError("review did not verify human presence and issues")
            issues = [_text(item, 120) for item in (row.get("issues") if isinstance(row.get("issues"), list) else [])]
            issues = [item for item in issues if item][:5]
            acceptable = row.get("acceptable") is True and not issues and row.get("peoplePresent") is not True
            if row["peoplePresent"]:
                issues.insert(0, "People or human figures are visible")
            relevance, quality = float(row.get("relevance") or 0), float(row.get("quality") or 0)
            if not 0 <= relevance <= 10 or not 0 <= quality <= 10:
                raise ValueError("Invalid image review score")
            if relevance < 7 or quality < 7:
                acceptable = False
                issues.append("Relevance and visual quality must both score at least 7 out of 10")
            score = 0.6 * relevance + 0.4 * quality
            verdicts.append(Verdict(acceptable=acceptable, score=score, issues=issues))
        return verdicts
    except Exception as exc:
        logger.warning("Image review failed type=%s", type(exc).__name__)
        raise ImagePipelineError("IMAGE_REVIEW_UNAVAILABLE", "review", "We couldn't check the image quality. Please try again.") from exc


def _generate(
    *,
    prompt: str,
    negative: Optional[str],
    topic: str,
    style: Optional[str],
    size: str,
    spec: c.CreativeSpec,
    product_image: Optional[bytes],
    models: dict[int, str],
    warnings: list[str],
) -> list[bytes]:
    if product_image is not None:
        from app.social.ai.product_scene import product_cutout, render_product_scene

        cutout = product_cutout(product_image)
        gen_w, gen_h = (int(v) for v in size.split("x"))

        def make() -> bytes:
            data = render_product_scene(cutout, width=gen_w, height=gen_h, prompt=prompt, negative_prompt=negative)
            validate_image_bytes(data, stage="base")
            return data
    else:
        def make() -> bytes:
            data = generate_post_image(
                topic=topic, style=style, size=size, mode="create", prompt_override=prompt,
                negative_prompt=negative,
            )
            raw = data.get("imageB64")
            if not isinstance(raw, (bytes, bytearray)) or not raw:
                raise ImagePipelineError("IMAGE_PROVIDER_EMPTY", "provider", "The image service returned no picture. Please try again.")
            image = bytes(raw)
            validate_image_bytes(image, stage="base")
            models[id(image)] = str(data.get("modelId") or "")
            warning = data.get("warning")
            if isinstance(warning, str) and warning.strip() and warning not in warnings:
                warnings.append(warning.strip())
            return image

    count = c.candidate_count(spec)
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
        raise errors[0]
    if errors:
        logger.warning("Image candidates partially failed ok=%d failed=%d", len(images), len(errors))
    return images


def _choose(candidates: Sequence[bytes], verdicts: Sequence[Verdict]) -> Optional[int]:
    passing = [index for index, verdict in enumerate(verdicts) if verdict.acceptable]
    if not passing:
        return None
    return max(passing, key=lambda index: verdicts[index].score)


def _failure_issues(verdicts: Sequence[Verdict]) -> list[str]:
    best = max(verdicts, key=lambda verdict: verdict.score)
    return best.issues or ["The image did not match the brief"]


def review_exports(images: Sequence[bytes], *, brief: str, expected_copy: OverlayCopy, wants_text: bool) -> None:
    from app.providers.llm.factory import _get_llm_client
    from app.providers.llm.metering import metering_metadata
    from app.core.config import settings
    from app.social.ai.generator import _message_text, _parse_json_content
    from app.social.ai.image_judge import _vision_model

    expected = " | ".join(value for value in (expected_copy.headline, expected_copy.subtext, expected_copy.cta) if value) if wants_text else "No headline or CTA requested. A brand logo or slide number may be present."
    instruction = (
        "Review final platform-sized social images. Reject any people, faces, hands, silhouettes or human figures. "
        "Check that the main subject survives cropping and the composition remains readable and balanced. "
        "Check all requested overlay text is fully visible, accurate and readable, without truncation, overlap or spelling changes. "
        "Do not reject legitimate brand logos or carousel slide numbers. "
        f"Post content: {brief[:1500]}\nExpected overlay text: {expected}\n"
        f'Return JSON only: {{"images":[{{"acceptable":true,"peoplePresent":false,"issues":[]}}]}} with exactly {len(images)} entries.'
    )
    content = [{"text": instruction}]
    for image in images:
        from app.social.ai.image_judge import _thumbnail

        content.append({"image": {"format": "jpeg", "source": {"bytes": _thumbnail(image, edge=1280)}}})
    try:
        model = _vision_model()
        client = _get_llm_client(model, settings.resolved_bedrock_region)
        with metering_metadata(stage="image-export-review", input_text=instruction):
            response = client.chat.completions.create(model=model, messages=[{"role": "user", "content": content}], max_completion_tokens=900)
        data = _parse_json_content(_message_text(response.choices[0].message))
        rows = data.get("images") if isinstance(data, dict) else None
        if not isinstance(rows, list) or len(rows) != len(images) or not all(isinstance(row, dict) and isinstance(row.get("issues"), list) and isinstance(row.get("peoplePresent"), bool) for row in rows):
            raise ValueError("Invalid export review")
    except Exception as exc:
        raise ImagePipelineError("IMAGE_EXPORT_REVIEW_UNAVAILABLE", "export_validation", "We couldn't check the final image. Please try again.") from exc
    if any(row.get("acceptable") is not True or row["peoplePresent"] or row["issues"] for row in rows):
        raise ImagePipelineError("IMAGE_EXPORT_REVIEW_FAILED", "export_validation", "The final image has a crop, text or visual issue. Please edit the scene or generate a new image.")


def run_llm_pipeline(
    *,
    topic: str,
    style: Optional[str],
    spec: c.CreativeSpec,
    platforms: Sequence[str],
    brand: dict,
    logo_bytes: Optional[bytes],
    base_image: Optional[bytes] = None,
    on_base_ready: Optional[Callable[[bytes], None]] = None,
    recent_subjects: Sequence[str] = (),
    product_image: Optional[bytes] = None,
    **_unused: Any,
) -> dict[str, c.CreativeResult]:
    platforms = list(dict.fromkeys(platforms))
    if not platforms:
        raise ValueError("At least one export platform is required")
    if base_image is not None and (not isinstance(base_image, bytes) or not base_image):
        raise ValueError("base_image must contain nonempty image bytes")

    fmt = spec.format if spec.format in c.FORMATS else "post"
    policy_brand = brand
    topic = (topic or "").strip()
    spec = replace(
        spec, format=fmt, platform=(platforms[0] or None) if len(platforms) == 1 else None,
        product_scene=spec.product_scene or product_image is not None,
    )
    effective_brand = brand if spec.use_brand else {}
    style = (style or "").strip() or c._clean(effective_brand.get("visual_style"), 400) or None
    hint_platform = platforms[0] or None
    wants_text = _wants_text(spec)
    brief_for_review = "\n".join(value for value in (spec.slide_prompt.strip(), strip_platform_labels(spec.caption or ""), topic) if value)[:8000]
    if spec.visual_template == "product-spotlight" and product_image is None and base_image is None:
        raise ImagePipelineError("PRODUCT_PHOTO_REQUIRED", "product", "Add a product photo to use Product spotlight.")

    copy = OverlayCopy(headline=spec.headline, subtext=spec.subtext, cta=spec.cta)
    direction: Optional[Direction] = None
    prompt = ""
    negative: Optional[str] = None
    models: dict[int, str] = {}
    warnings: list[str] = []
    chosen_model = ""
    recipe_callback = getattr(on_base_ready, "on_recipe_ready", None)
    series = ""

    if spec.render_recipe:
        copy = OverlayCopy(**spec.render_recipe["copy"])
        prompt = spec.render_recipe["prompt"]
        negative = spec.render_recipe.get("negativePrompt") or None
        series = str(spec.render_recipe.get("series") or "")
    elif base_image is None or (wants_text and not (copy.headline or copy.subtext or copy.cta)):
        report_image_stage("concept")
        direction = direct_image(
            topic=topic, spec=spec, brand=effective_brand, policy_brand=policy_brand, style=style,
            hint_platform=hint_platform, recent_subjects=recent_subjects,
        )
        prompt, negative, series = direction.prompt, direction.negative, direction.look
        if wants_text:
            copy = _user_copy_wins(spec, direction.copy)

    if base_image is None:
        width, height = c.target_size(fmt, spec.platform)
        size = c.generation_size(width, height)
        rounds = 1 if spec.render_recipe else MAX_ROUNDS
        for attempt in range(rounds):
            report_image_stage("generate")
            candidates = _generate(
                prompt=prompt, negative=negative, topic=topic, style=style, size=size, spec=spec,
                product_image=product_image, models=models, warnings=warnings,
            )
            report_image_stage("review")
            verdicts = judge_images(candidates, brief=brief_for_review, prompt=prompt, text_added_later=wants_text)
            picked = _choose(candidates, verdicts)
            if picked is not None:
                base_image = candidates[picked]
                chosen_model = models.get(id(base_image), "")
                break
            issues = _failure_issues(verdicts)
            logger.info("Image rejected attempt=%d issues=%s", attempt + 1, issues)
            if attempt + 1 >= rounds:
                raise ImagePipelineError(
                    "IMAGE_REVIEW_FAILED", "review",
                    "The image didn't match your brief: " + "; ".join(issues[:3]) + ". Please try again.",
                )
            report_image_stage("concept")
            direction = direct_image(
                topic=topic, spec=spec, brand=effective_brand, policy_brand=policy_brand, style=style,
                hint_platform=hint_platform, recent_subjects=recent_subjects, feedback=issues,
            )
            prompt, negative, series = direction.prompt, direction.negative, direction.look
            if wants_text:
                copy = _user_copy_wins(spec, direction.copy)

        if recipe_callback is not None:
            recipe: dict[str, Any] = {"copy": {key: getattr(copy, key) for key in ("headline", "subtext", "cta")}, "prompt": prompt}
            if spec.visual_template:
                recipe.update(visualTemplate=spec.visual_template, scene=spec.scene)
            if negative:
                recipe["negativePrompt"] = negative
            if series:
                recipe["series"] = series
            recipe_callback(recipe)

    validate_image_bytes(base_image, stage="base")
    if on_base_ready is not None:
        try:
            on_base_ready.last_model_id = chosen_model
        except (AttributeError, TypeError):
            pass
        on_base_ready(base_image)

    copy = c._sanitize_copy(copy, spec, policy_brand)
    slide_label = f"{spec.slide_index}/{spec.slide_count}" if fmt == "carousel" and spec.slide_index and spec.slide_count else None
    logo_ok = bool(spec.include_logo and logo_bytes and load_logo(logo_bytes, 64, 64) is not None)
    use_lockup = spec.brand_lockup and c._is_campaign_hero(spec) and spec.use_brand and bool(effective_brand.get("brand_name")) and not wants_text

    concept = c.VisualConcept(concept_type="abstract", subject=direction.subject if direction else prompt[:200], source="llm")
    results: dict[str, c.CreativeResult] = {}
    report_image_stage("format")
    for platform in platforms:
        width, height = c.target_size(fmt, platform)
        image = compose_creative(
            base_image, width=width, height=height, layout=fmt,
            copy=copy if wants_text else None,
            logo_bytes=logo_bytes if logo_ok else None, logo_position=spec.logo_position,
            primary_color=effective_brand.get("primary_color"), accent_color=effective_brand.get("accent_color"),
            slide_label=slide_label, brand_lockup=use_lockup,
            brand_name=str(effective_brand.get("brand_name") or "").strip() or None,
            brand_tagline=str(effective_brand.get("tagline") or "").strip() or None,
            lockup_logo=logo_ok, theme="dark",
        )
        validate_image_bytes(image, stage="export")
        results[platform] = c.CreativeResult(
            image=image, width=width, height=height, copy=copy if wants_text else OverlayCopy(),
            prompt=prompt, logo_applied=logo_ok or use_lockup, negative_prompt=negative or "",
            concept=concept, warnings=list(warnings), model_id=chosen_model,
        )
    if spec.visual_template:
        report_image_stage("export_validation")
        review_exports([result.image for result in results.values()], brief=brief_for_review, expected_copy=copy, wants_text=wants_text)
    return results
