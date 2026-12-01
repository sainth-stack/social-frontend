"""run_pipeline — entry point for IMAGE_PIPELINE_VERSION=v2.

Handles all pre-graph paths (ad_mode, recipe, pre-supplied base_image)
then delegates to the LangGraph StateGraph for the standard pipeline.

The fallback calls `render_creative_variants(..., _force_v1=True)` which
bypasses the v2 flag check — preventing infinite recursion.
"""
from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any, Callable, Optional, Sequence

logger = logging.getLogger(__name__)


def _v1_fallback(
    *,
    topic: str,
    style: Optional[str],
    spec: Any,
    platforms: list,
    brand: dict,
    logo_bytes: Optional[bytes],
    base_image: Optional[bytes],
    on_base_ready: Optional[Callable],
    recent_subjects: Sequence[str],
    product_image: Optional[bytes],
    user_prompt: str,
    screenshot_bytes: Optional[bytes],
) -> dict:
    """Call the v1 monolithic pipeline directly, bypassing the v2 feature flag."""
    from app.social.ai.creative import render_creative_variants
    # _force_v1=True (via the internal kwarg) makes render_creative_variants skip the
    # IMAGE_PIPELINE_VERSION check so we don't recurse back into this function.
    return render_creative_variants(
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
        _force_v1=True,  # bypasses v2 flag → no recursion
    )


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
        VisualConcept,
        _is_campaign_hero,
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
    if spec.style_preset in ("", "auto"):
        spec = replace(spec, style_preset=str(effective_brand.get("visual_style_preset") or "clean_professional"))
    effective_style = (style or "").strip() or (effective_brand.get("visual_style") or None)

    _common_kwargs = dict(
        topic=topic, style=style, spec=spec, platforms=platforms_list, brand=brand,
        logo_bytes=logo_bytes, base_image=base_image, on_base_ready=on_base_ready,
        recent_subjects=recent_subjects, product_image=product_image,
        user_prompt=user_prompt, screenshot_bytes=screenshot_bytes,
    )

    # ── Path 1: Gemini ad one-pass (campaign hero + no base) ─────────────────
    ad_mode = (
        base_image is None
        and not spec.render_recipe
        and not spec.product_scene
        and fmt == "post"
        and _is_campaign_hero(spec)
        and _wants_copy(spec)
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
                    sizes={p: target_size(fmt, p) for p in platforms_list},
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
                    from app.providers.llm.gemini_image import _model_id as _ad_model_id
                    ad_model = _ad_model_id()
                    logger.info("v2 pipeline: ad one-pass succeeded platforms=%s", list(ads))
                    return {
                        platform: CreativeResult(
                            image=a.image, width=a.width, height=a.height,
                            copy=OverlayCopy(headline=a.copy.headline, subtext=a.copy.subtext, cta=a.copy.cta),
                            prompt=a.prompt, logo_applied=bool(logo_bytes),
                            concept=VisualConcept(concept_type="place", subject=f"[{a.scene_key}] {a.copy.core_message}", source="ad"),
                            warnings=[], one_pass=True, model_id=ad_model,
                        )
                        for platform, a in ads.items()
                    }
        except Exception as exc:
            logger.warning("v2 pipeline: ad one-pass failed (%s); continuing to graph", exc)

    # ── Path 2: Recipe re-render / Path 3: pre-supplied base → delegate to v1 ─
    # These paths are complex (recipe prompt loading, skip-generation logic) and
    # already work correctly in the v1 monolith. The LangGraph graph handles the
    # standard new-generation path; recipe + base_image re-renders go to v1.
    if spec.render_recipe or base_image is not None:
        logger.info("v2 pipeline: recipe/pre-base path → delegating to v1")
        return _v1_fallback(**_common_kwargs)

    # ── Path 4: Standard pipeline via LangGraph StateGraph ───────────────────
    from app.social.ai.pipeline.graph import get_compiled_graph
    from app.social.ai.creative import clean_request

    initial_state: dict = {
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
        "clean_topic": clean_request(topic),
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
            "v2 pipeline failed (%s: %s); falling back to v1 monolithic path",
            type(exc).__name__, exc,
        )
        # Use _v1_fallback (not render_creative_variants directly) to avoid
        # re-entering this function through the IMAGE_PIPELINE_VERSION=v2 check.
        return _v1_fallback(**_common_kwargs)
