"""Compositor node — pure function, no LLM or IO calls.

Applies copy overlay, logo, and layout (split_banner / post / carousel …)
for every export platform, then builds the CreativeResult dict.
"""
from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)


def compositor_node(state: "CreativePipelineState") -> dict:
    from app.social.ai.creative import (
        CreativeResult,
        _is_campaign_hero,
        _wants_copy,
        target_size,
    )
    from app.social.ai.compositor import OverlayCopy, compose_creative, load_logo
    from app.social.ai.image_progress import report_image_stage
    from app.social.ai.image_quality import validate_image_bytes
    from app.social.ai.style_presets import style_profile

    spec = state["spec"]
    brand = state["brand"]
    concept = state["concept"]
    copy = state["copy"]
    base_image = state["base_image"]
    logo_bytes = state["logo_bytes"]
    platforms = state["platforms"]
    warnings = list(state.get("warnings") or [])
    model_id = state.get("model_id", "")

    wants_copy = _wants_copy(spec)
    campaign_ad = wants_copy and _is_campaign_hero(spec) and spec.format == "post"
    compose_layout = spec.format  # full-bleed: text overlaid on photo, no white panel

    logo_ok = bool(
        spec.include_logo
        and logo_bytes
        and load_logo(logo_bytes, 64, 64) is not None
    )
    use_lockup = (
        spec.brand_lockup
        and _is_campaign_hero(spec)
        and spec.use_brand
        and bool(brand.get("brand_name"))
        and not wants_copy
    )

    # Determine slide label for carousels
    slide_label = None
    if spec.format == "carousel" and spec.slide_index and spec.slide_count:
        slide_label = f"{spec.slide_index}/{spec.slide_count}"

    report_image_stage("format")

    results: dict = {}
    for platform in platforms:
        width, height = target_size(spec.format, platform)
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
            theme=style_profile(spec.style_preset)["theme"],
        )
        validate_image_bytes(image, stage="export")
        results[platform] = CreativeResult(
            image=image,
            width=width,
            height=height,
            copy=copy if wants_copy else OverlayCopy(),
            prompt=state.get("generation_prompt") or state.get("image_prompt") or "",
            logo_applied=logo_ok or use_lockup,
            negative_prompt=state.get("negative_prompt") or "",
            concept=concept,
            warnings=list(warnings),
            model_id=model_id,
        )

    logger.info("Compositor done platforms=%s", list(results))
    return {"results": results}
