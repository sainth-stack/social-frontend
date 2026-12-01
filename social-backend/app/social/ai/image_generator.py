"""AI image transport: Gemini Nano Banana 2.1 first, Bedrock Stability as fallback."""

from __future__ import annotations

import logging
from typing import Literal, Optional

import httpx
from fastapi import HTTPException, status

from app.core.config import settings
from app.providers.llm.bedrock_image import (
    DEFAULT_IMAGE_MODEL_ID,
    ImageProviderError,
    generate_image_variation,
    generate_text_to_image,
    image_generation_configured as bedrock_image_generation_configured,
)
from app.providers.llm import gemini_image
from app.providers.llm.model_selection import current_models, image_region, is_gemini_image_model
from app.social.ai.image_quality import ImageReliabilityError, validate_image_bytes
from app.providers.llm.metering import metering_metadata
from app.social.ai.visual_prompt import compact_context

logger = logging.getLogger(__name__)

ImageGenerationMode = Literal["create", "edit"]


def image_generation_configured() -> bool:
    return gemini_image.configured() or bedrock_image_generation_configured()


def _selected_image_model() -> str:
    return (current_models().image or "").strip()


def _generate_with_fallback(
    *,
    mode: ImageGenerationMode,
    prompt: str,
    size: str,
    quality: str,
    negative_prompt: Optional[str] = None,
    source_image_bytes: Optional[bytes] = None,
) -> tuple[bytes, str, str, Optional[str]]:
    """Return (image_bytes, provider, model_id, optional_user_warning)."""
    from app.providers.llm.bedrock_image import _requested_bedrock_model

    selected = _selected_image_model()
    gemini_requested = is_gemini_image_model(selected)
    force_bedrock = bool(selected) and not gemini_requested
    gemini_error: Optional[Exception] = None
    user_warning: Optional[str] = None
    gemini_model = ""
    if gemini_requested and not gemini_image.configured():
        raise ImageProviderError(
            "IMAGE_NOT_CONFIGURED",
            "GEMINI_API_KEY is not loaded in this process. Restart the API after updating .env.",
        )
    if not force_bedrock and gemini_image.configured():
        try:
            gemini_model = gemini_image._model_id()
            if mode == "edit":
                return (
                    gemini_image.generate_image_variation(
                        prompt=prompt, source_image_bytes=source_image_bytes or b"", size=size, quality=quality,
                    ),
                    "gemini",
                    gemini_model,
                    None,
                )
            return (
                gemini_image.generate_text_to_image(
                    prompt=prompt, size=size, quality=quality, negative_prompt=negative_prompt,
                ),
                "gemini",
                gemini_model,
                None,
            )
        except Exception as exc:
            gemini_error = exc
            if gemini_requested:
                if bedrock_image_generation_configured():
                    logger.warning(
                        "Gemini image %s failed (%s: %s); Gemini was selected but falling back to "
                        "Bedrock so the generation can still complete. Check GEMINI_API_KEY.",
                        mode, type(exc).__name__, exc,
                    )
                    user_warning = (
                        f"Selected image model {gemini_model or selected} was unavailable "
                        f"({type(exc).__name__}); generated with Bedrock instead."
                    )
                    # fall through to Bedrock — do NOT raise here
                else:
                    logger.warning(
                        "Gemini image %s failed (%s) and Bedrock is not configured; raising.",
                        mode, type(exc).__name__,
                    )
                    raise
            else:
                logger.warning("Gemini image %s failed (%s); falling back to Bedrock", mode, type(exc).__name__)
                if not bedrock_image_generation_configured():
                    raise
    elif not force_bedrock:
        logger.warning("Gemini image skipped: GEMINI_API_KEY not loaded in this process; using Bedrock")
        if gemini_requested:
            user_warning = (
                f"Selected image model {selected} requires GEMINI_API_KEY; "
                "generated with Bedrock instead. Restart the API after updating .env."
            )
    bedrock_model = _requested_bedrock_model()
    if mode == "edit":
        return (
            generate_image_variation(
                prompt=prompt, source_image_bytes=source_image_bytes or b"", size=size, quality=quality,
            ),
            "bedrock",
            bedrock_model,
            user_warning,
        )
    if gemini_error is not None and not bedrock_image_generation_configured():
        raise gemini_error
    return (
        generate_text_to_image(
            prompt=prompt, size=size, quality=quality, negative_prompt=negative_prompt,
        ),
        "bedrock",
        bedrock_model,
        user_warning,
    )


def _build_create_prompt(topic: str, style: Optional[str]) -> str:
    parts = [
        compact_context(topic, 600),
        f"Style: {compact_context(style, 400)}" if style else "Medium: the photography or editorial illustration style that best fits this subject",
        "Single clear focal subject, generic models rather than identifiable real people",
        "No text, letters, numbers, logos or watermarks anywhere in the image",
        "High detail, professional finish",
    ]
    return ". ".join(part.rstrip(". ") for part in parts if part) + "."


def _build_edit_prompt(topic: str, style: Optional[str]) -> str:
    return (
        "Refine this social marketing image with a premium commercial finish. "
        f"Change: {compact_context(topic, 4000)}. "
        f"Style: {compact_context(style or 'modern, minimal, professional, high-end lighting', 900)}. "
        "Keep composition brand-safe. No watermarks, no garbled text."
    )


def _download_source_image(url: str) -> bytes:
    try:
        with httpx.Client(timeout=60.0, follow_redirects=True) as client:
            resp = client.get(url.strip())
            resp.raise_for_status()
            return resp.content
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not download source image for editing",
        ) from exc


def generate_post_image(
    *,
    topic: str,
    style: Optional[str] = None,
    size: str = "1024x1024",
    mode: ImageGenerationMode = "create",
    source_image_bytes: Optional[bytes] = None,
    prompt_override: Optional[str] = None,
    negative_prompt: Optional[str] = None,
) -> dict[str, str | bytes]:
    if not image_generation_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "IMAGE_NOT_CONFIGURED",
                "stage": "provider",
                "message": (
                    "AI image generation is not configured. Set GEMINI_API_KEY or "
                    "BEDROCK_IMAGE_MODEL_ID and Bedrock credentials, or upload an image instead."
                ),
            },
        )

    if mode == "edit" and not source_image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Source image is required to refine an existing image",
        )

    model_id = (
        _selected_image_model()
        or (settings.gemini_image_model_id if gemini_image.configured() else "")
        or settings.bedrock_image_model_id
        or DEFAULT_IMAGE_MODEL_ID
    )
    quality = settings.bedrock_image_quality or "premium"
    provider = "bedrock"

    try:
        if mode == "edit":
            prompt = _build_edit_prompt(topic, style)
            with metering_metadata(stage="image-generate", mode=mode, input_text=prompt, size=size, topic=topic):
                image_bytes, provider, actual_model_id, fallback_warning = _generate_with_fallback(
                    mode="edit",
                    prompt=prompt,
                    size=size,
                    quality=quality,
                    source_image_bytes=source_image_bytes,
                )
        else:
            if not prompt_override:
                logger.warning(
                    "generate_post_image create without prompt_override; use render_creative with a compiled prompt"
                )
            prompt = prompt_override or _build_create_prompt(topic, style)
            with metering_metadata(
                stage="image-generate",
                mode=mode,
                input_text=prompt,
                negative_prompt=negative_prompt,
                size=size,
                topic=topic,
            ):
                image_bytes, provider, actual_model_id, fallback_warning = _generate_with_fallback(
                    mode="create",
                    prompt=prompt,
                    size=size,
                    quality=quality,
                    negative_prompt=negative_prompt,
                )
        validate_image_bytes(image_bytes, stage="base")
        out: dict[str, str | bytes] = {
            "imageB64": image_bytes,
            "source": "ai_generated",
            "provider": provider,
            "modelId": actual_model_id,
        }
        if fallback_warning:
            out["warning"] = fallback_warning
        if selected := _selected_image_model():
            out["requestedModelId"] = selected
        return out

    except HTTPException:
        raise
    except ImageReliabilityError as exc:
        raise HTTPException(status_code=502, detail={"code": exc.code, "stage": exc.stage, "message": str(exc)}) from exc
    except ImageProviderError as exc:
        # IMAGE_MODEL_NO_VARIATION: caller chose a model that cannot do image variations — 400
        if exc.code == "IMAGE_MODEL_NO_VARIATION":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": exc.code, "stage": "provider", "message": str(exc)},
            ) from exc
        # Filtered / empty responses: use a safe canned message so raw provider output never leaks
        logger.warning("Image provider error model=%s code=%s", model_id, exc.code)
        _SAFE_MESSAGES = {
            "IMAGE_PROVIDER_FILTERED": "Image generation was blocked by the content filter. Revise the prompt and try again.",
            "IMAGE_PROVIDER_EMPTY": "Image provider returned no images. Try a different prompt or upload an image instead.",
        }
        safe_message = _SAFE_MESSAGES.get(exc.code, "Image provider could not return usable artwork; upload an image or explicitly request new artwork.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={"code": exc.code, "stage": "provider", "message": safe_message},
        ) from exc
    except RuntimeError as exc:
        logger.warning("Image generation failed model=%s code=%s", model_id, getattr(exc, "code", "IMAGE_PROVIDER_FAILED"))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": getattr(exc, "code", "IMAGE_PROVIDER_FAILED"), "stage": "provider", "message": "Image provider could not return usable artwork; upload an image or explicitly request new artwork"},
        ) from exc
    except Exception as exc:
        logger.warning(
            "Image generation failed model=%s type=%s error=%s",
            model_id, type(exc).__name__, exc,
        )
        action = "refinement" if mode == "edit" else "generation"
        if is_gemini_image_model(model_id):
            detail = (
                f"Gemini image {action} failed (model={model_id}, error={type(exc).__name__}). "
                "Check GEMINI_API_KEY and GEMINI_IMAGE_MODEL_ID, then restart the API."
            )
        else:
            detail = (
                f"Image {action} failed (model={model_id}). Enable the model in Bedrock "
                f"({image_region(model_id)}) or upload an image instead."
            )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "IMAGE_PROVIDER_FAILED", "stage": "provider", "message": detail},
        ) from exc


def generate_post_image_from_url(
    *,
    topic: str,
    style: Optional[str] = None,
    size: str = "1024x1024",
    mode: ImageGenerationMode = "create",
    source_image_url: Optional[str] = None,
) -> dict[str, str | bytes]:
    source_bytes: Optional[bytes] = None
    if mode == "edit" and source_image_url:
        source_bytes = _download_source_image(source_image_url)
    return generate_post_image(
        topic=topic,
        style=style,
        size=size,
        mode=mode,
        source_image_bytes=source_bytes,
    )
