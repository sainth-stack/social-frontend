"""run_pipeline — entry point for IMAGE_PIPELINE_VERSION=v2.

Handles all pre-graph paths (ad_mode / recipe / pre-supplied base_image)
then delegates to the LangGraph StateGraph for the standard pipeline.
"""
from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any, Callable, Optional, Sequence

logger = logging.getLogger(__name__)


def run_pipeline(
    *,
    topic: str,
    style: Optional[str],
    spec: Any,                          # CreativeSpec
    platforms: Sequence[str],
    brand: dict,
    logo_bytes: Optional[bytes] = None,
    base_image: Optional[bytes] = None,
    on_base_ready: Optional[Callable] = None,
    recent_subjects: Sequence[str] = (),
    product_image: Optional[bytes] = None,
    user_prompt: str = "",
    screenshot_bytes: Optional[bytes] = None,
) -> dict:
    """Run the v2 LangGraph creative pipeline.

    Returns a dict of { platform_key: CreativeResult }.
    Falls back to the v1 monolithic pipeline on any unrecoverable error.
    """
    from app.social.ai.creative import (
        FORMATS,
        CreativeResult,
        _is_campaign_hero,
        _requests_copy,
        _wants_copy,
        clean_request,
        is_brand_promo,
        target_size,
    )
    from app.social.ai.compositor import OverlayCopy

    # ── Normalise inputs ──────────────────────────────────────────────────────
    platforms_list = list(dict.fromkeys(platforms))
    if not platforms_list:
        raise ValueError("At least one export platform is required")
    if base_image is not None and (not isinstance(base_image, bytes) or not base_image):
        raise ValueError("base_image must contain nonempty image bytes")

    fmt = spec.format if spec.format in FORMATS else "post"
    policy_brand = brand

    # Canonicalise spec (mirrors render_creative_variants logic)
    spec = replace(
        spec,
        format=fmt,
        platform=(platforms_list[0] or None) if len(platforms_list) == 1 else None,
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

    effective_brand = brand if spec.use_brand else {}
    effective_style = (style or "").strip() or (effective_brand.get("visual_style") or None)

    # ── Path 1: Gemini ad one-pass (campaign hero + no base) ─────────────────
    ad_mode = (
        base_image is None
        and not spec.render_recipe
        and not spec.product_scene
        and fmt == "post"
        and _is_campaign_hero(spec)
        and _wants_copy(spec)
        and spec.use_brand
    )
    if ad_mode:
        try:
            from app.providers.llm.gemini_image import configured as gemini_ready
            from app.social.ai import ad_creative

            if gemini_ready():
                raw_user = (user_prompt or topic).strip()
                manual_headline = spec.headline if spec.headline and len(spec.headline.split()) <= 8 else ""
                ads = ad_creative.render_ad_variants(
                    user_prompt=raw_user,
                    caption=spec.caption or "",
                    brand=policy_brand,
                    sizes={p: target_size(fmt, p) for p in platforms_list},
                    logo_bytes=logo_bytes if spec.include_logo else None,
                    screenshot_bytes=screenshot_bytes,
                    recent_scene_keys=recent_subjects,
                    manual_headline=manual_headline,
                    manual_cta=spec.cta,
                    manual_subtext=spec.subtext,
                )
                if ads:
                    from app.providers.llm.gemini_image import _model_id as _ad_model_id

                    ad_model = _ad_model_id()
                    logger.info("v2 pipeline: ad one-pass succeeded platforms=%s", list(ads))
                    from app.social.ai.creative import VisualConcept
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
            logger.warning("v2 pipeline: ad one-pass failed (%s); continuing to graph", exc)

    # ── Path 2: Recipe re-render (no new generation needed) ───────────────────
    if spec.render_recipe:
        from app.social.ai.creative import (
            _fallback_copy,
            _sanitize_copy,
            render_creative_variants as _legacy,
        )
        # Delegate recipe re-renders to the legacy path; it handles recipe copy
        # loading and no concept/prompt building is needed.
        logger.info("v2 pipeline: recipe path → delegating to legacy render")
        return _legacy(
            topic=topic,
            style=style,
            spec=spec,
            platforms=platforms_list,
            brand=brand,
            logo_bytes=logo_bytes,
            base_image=base_image,
            on_base_ready=on_base_ready,
            recent_subjects=recent_subjects,
            product_image=product_image,
            user_prompt=user_prompt,
            screenshot_bytes=screenshot_bytes,
        )

    # ── Path 3: Pre-supplied base_image (re-compose only) ────────────────────
    if base_image is not None:
        from app.social.ai.creative import render_creative_variants as _legacy
        logger.info("v2 pipeline: pre-supplied base_image → delegating to legacy render")
        return _legacy(
            topic=topic,
            style=style,
            spec=spec,
            platforms=platforms_list,
            brand=brand,
            logo_bytes=logo_bytes,
            base_image=base_image,
            on_base_ready=on_base_ready,
            recent_subjects=recent_subjects,
            product_image=product_image,
            user_prompt=user_prompt,
            screenshot_bytes=screenshot_bytes,
        )

    # ── Path 4: Standard pipeline via LangGraph StateGraph ───────────────────
    from app.social.ai.pipeline.graph import get_compiled_graph

    clean_topic = clean_request(topic)

    initial_state: dict = {
        # Inputs
        "topic": topic,
        "spec": spec,
        "brand": effective_brand,
        "policy_brand": policy_brand,
        "style": effective_style,
        "recent_subjects": list(recent_subjects),
        "logo_bytes": logo_bytes,
        "product_image": product_image,
        "screenshot_bytes": screenshot_bytes,
        "user_prompt": user_prompt,
        "platforms": platforms_list,
        "base_image_in": None,
        "on_base_ready": on_base_ready,
        # Pre-fill with defaults (nodes overwrite)
        "clean_topic": clean_topic,
        "campaign_intent": "general",
        "allow_people": False,
        "is_saas": False,
        "concept": None,
        "copy": OverlayCopy(),
        "image_prompt": "",
        "negative_prompt": None,
        "generation_prompt": "",
        "base_image": None,
        "provider": "bedrock",
        "model_id": "",
        "qa_feedback": [],
        "qa_passed": False,
        "iteration": 0,
        "results": {},
        "warnings": [],
    }

    try:
        pipeline = get_compiled_graph()
        final_state = pipeline.invoke(initial_state)
        results = final_state.get("results") or {}
        if not results:
            raise RuntimeError("Pipeline produced no results")
        logger.info("v2 pipeline completed platforms=%s", list(results))
        return results
    except Exception as exc:
        logger.warning(
            "v2 pipeline failed (%s: %s); falling back to legacy path",
            type(exc).__name__, exc,
        )
        # Fall back to the legacy monolithic path so we always serve something
        from app.social.ai.creative import render_creative_variants as _legacy
        return _legacy(
            topic=topic,
            style=style,
            spec=spec,
            platforms=platforms_list,
            brand=brand,
            logo_bytes=logo_bytes,
            base_image=base_image,
            on_base_ready=on_base_ready,
            recent_subjects=recent_subjects,
            product_image=product_image,
            user_prompt=user_prompt,
            screenshot_bytes=screenshot_bytes,
        )
