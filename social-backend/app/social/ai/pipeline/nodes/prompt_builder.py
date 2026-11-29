"""PromptBuilder node — pure function, no LLM or IO calls.

Builds:
  image_prompt      — compile_image_prompt output (full structured concept)
  negative_prompt   — base negatives + concept.avoid + style exclusions
  generation_prompt — the string actually sent to the image provider
                      (== _banner_scene_prompt for campaign banners,
                       == image_prompt for everything else)
"""
from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)


def prompt_builder_node(state: "CreativePipelineState") -> dict:
    from app.social.ai.creative import (
        _banner_scene_prompt,
        _is_campaign_hero,
        _requests_copy,
        _wants_copy,
        build_negative_prompt,
        compile_image_prompt,
    )

    spec = state["spec"]
    concept = state["concept"]
    brand = state["brand"]          # already filtered by spec.use_brand in run.py
    style = state["style"]
    clean_topic = state["clean_topic"]

    if spec.render_recipe:
        # Recipe re-render: use the prompts saved from the original generation.
        recipe = spec.render_recipe
        return {
            "image_prompt": "",
            "negative_prompt": recipe.get("negativePrompt") or None,
            "generation_prompt": recipe["prompt"],
        }

    if concept is None:
        return {
            "image_prompt": "",
            "negative_prompt": None,
            "generation_prompt": "",
        }

    image_prompt = compile_image_prompt(concept, spec, brand, style)
    negative_prompt = build_negative_prompt(concept, style, clean_topic)

    wants_copy = _wants_copy(spec)
    campaign_ad = wants_copy and _is_campaign_hero(spec) and spec.format == "post"

    if campaign_ad:
        # Campaign banners: generate only the photographic scene;
        # the white left panel + text are composited by split_banner.
        generation_prompt = _banner_scene_prompt(
            concept, spec, brand if spec.use_brand else {}
        )
        # Campaign banners pass negative prompt too (Bug 4 fix: was None)
        effective_negative = negative_prompt
    else:
        generation_prompt = image_prompt
        effective_negative = negative_prompt

    logger.info(
        "PromptBuilder campaign_ad=%s prompt_chars=%d neg_chars=%d",
        campaign_ad, len(generation_prompt), len(effective_negative or ""),
    )

    return {
        "image_prompt": image_prompt,
        "negative_prompt": effective_negative,
        "generation_prompt": generation_prompt,
    }
