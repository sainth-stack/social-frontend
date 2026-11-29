"""ImageGenerator node — IO-heavy.

Generates 1-N candidates in parallel, picks the best via vision/heuristic judge,
and fires the on_base_ready callback so creative_sets.py can persist the recipe.
"""
from __future__ import annotations

import contextvars
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)


def image_generator_node(state: "CreativePipelineState") -> dict:
    from app.social.ai.creative import (
        _select_base_image,
        candidate_count,
        generation_size,
        series_signature,
        target_size,
    )
    from app.social.ai.image_generator import generate_post_image
    from app.social.ai.image_progress import report_image_stage
    from app.social.ai.image_quality import validate_image_bytes

    spec = state["spec"]
    brand = state["brand"]
    generation_prompt = state["generation_prompt"]
    negative_prompt = state["negative_prompt"]
    clean_topic = state["clean_topic"]
    concept = state["concept"]
    copy = state["copy"]
    on_base_ready = state["on_base_ready"]
    platforms = state["platforms"]

    # Product-scene path
    if state.get("product_image") is not None:
        from app.social.ai.product_scene import product_cutout, render_product_scene
        from app.social.ai.creative import image_prompt  # noqa — handled below

    width, height = target_size(spec.format, spec.platform)
    gen_size = generation_size(width, height)

    base_image_in = state.get("base_image_in")
    if base_image_in is not None:
        # Pre-supplied base image (recipe re-render with existing base, or re-compose).
        # Skip generation entirely and use the caller-supplied bytes.
        logger.info("ImageGenerator: using pre-supplied base_image, skipping generation")
        return {
            "base_image": base_image_in,
            "provider": "bedrock",
            "model_id": "",
        }

    report_image_stage("generate")

    provider_map: dict[int, str] = {}
    model_map: dict[int, str] = {}

    if state.get("product_image") is not None:
        from app.social.ai.product_scene import product_cutout, render_product_scene
        cutout = product_cutout(state["product_image"])
        gen_w, gen_h = (int(v) for v in gen_size.split("x"))

        def make() -> bytes:
            data = render_product_scene(
                cutout, width=gen_w, height=gen_h,
                prompt=generation_prompt, negative_prompt=negative_prompt,
            )
            validate_image_bytes(data, stage="base")
            return data
    else:
        def make() -> bytes:  # type: ignore[misc]
            data = generate_post_image(
                topic=clean_topic,
                style=state["style"],
                size=gen_size,
                mode="create",
                prompt_override=generation_prompt,
                negative_prompt=negative_prompt,
            )
            raw = data.get("imageB64")
            if not isinstance(raw, (bytes, bytearray)) or not raw:
                raise RuntimeError("Image provider returned no bytes")
            image = bytes(raw)
            validate_image_bytes(image, stage="base")
            provider_map[id(image)] = str(data.get("provider") or "bedrock")
            model_map[id(image)] = str(data.get("modelId") or "")
            return image

    count = candidate_count(spec)
    if count <= 1:
        candidates = [make()]
    else:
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
            raise errors[0] if errors else RuntimeError("No candidates produced")
        if errors:
            logger.warning("Candidates partially failed ok=%d failed=%d", len(images), len(errors))
        candidates = images

    base_image = _select_base_image(
        candidates, spec=spec, topic=clean_topic, prompt=generation_prompt
    )
    provider = provider_map.get(id(base_image), "bedrock")
    model_id = model_map.get(id(base_image), "")

    # Fire recipe callback (for creative_sets.py persistence)
    if on_base_ready is not None:
        try:
            on_base_ready.last_model_id = model_id
        except (AttributeError, TypeError):
            pass

        # Save the actual generation_prompt (not compile_image_prompt) so replay is faithful
        recipe: dict = {
            "copy": {key: getattr(copy, key) for key in ("headline", "subtext", "cta")},
            "prompt": generation_prompt or state.get("image_prompt") or "",
        }
        if negative_prompt:
            recipe["negativePrompt"] = negative_prompt
        if concept is not None:
            recipe["series"] = series_signature(concept, spec, brand)

        recipe_callback = getattr(on_base_ready, "on_recipe_ready", None)
        if recipe_callback is not None:
            recipe_callback(recipe)

        on_base_ready(base_image)

    logger.info("ImageGenerator done provider=%s model=%s", provider, model_id)
    return {
        "base_image": base_image,
        "provider": provider,
        "model_id": model_id,
    }
