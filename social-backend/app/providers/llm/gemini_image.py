from __future__ import annotations

import base64
import logging
import math
from typing import Any, Optional

from app.core.config import settings
from app.providers.llm.bedrock_image import ImageProviderError
from app.providers.llm.metering import record_provider_usage, set_metering_metadata
from app.providers.llm.model_selection import (
    DEFAULT_GEMINI_IMAGE_MODEL_ID,
    GEMINI_IMAGE_MODEL_IDS,
    current_models,
)

logger = logging.getLogger(__name__)

GEMINI_IMAGE_REGION = "global"
_GEMINI_RATIOS = (
    "1:1", "4:5", "5:4", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "9:21", "21:9",
)


def configured() -> bool:
    return bool((settings.gemini_api_key or "").strip())


def _model_id() -> str:
    selected = (current_models().image or "").strip()
    if selected in GEMINI_IMAGE_MODEL_IDS:
        return selected
    return (settings.gemini_image_model_id or DEFAULT_GEMINI_IMAGE_MODEL_ID).strip() or DEFAULT_GEMINI_IMAGE_MODEL_ID


def _image_size() -> str:
    raw = (settings.gemini_image_size or "1K").strip().upper()
    return raw if raw in {"1K", "2K", "4K"} else "1K"


_IMAGE_SIZE_PX: dict[str, int] = {"1K": 1024, "2K": 2048, "4K": 4096}


def _downscale_to_target(image_bytes: bytes) -> bytes:
    """Downscale an image so its longest side ≤ the configured GEMINI_IMAGE_SIZE.

    Gemini sometimes ignores ``image_size`` in ``ImageConfig`` and returns a
    larger image (e.g. 2 048 px when 1 K was requested).  This guarantees the
    output never exceeds the configured ceiling.
    """
    from io import BytesIO

    from PIL import Image

    target_px = _IMAGE_SIZE_PX.get(_image_size(), 1024)
    img = Image.open(BytesIO(image_bytes))
    longest = max(img.width, img.height)
    if longest <= target_px:
        return image_bytes  # already within budget
    scale = target_px / longest
    new_w = max(1, round(img.width * scale))
    new_h = max(1, round(img.height * scale))
    img = img.resize((new_w, new_h), Image.LANCZOS)
    out = BytesIO()
    fmt = img.format or "PNG"
    img.save(out, format=fmt if fmt in {"PNG", "JPEG", "WEBP"} else "PNG")
    logger.debug("Gemini image downscaled %dx%d → %dx%d (target %dK)", longest, longest, new_w, new_h, target_px // 1024)
    return out.getvalue()


def _parse_size(size: str) -> tuple[int, int]:
    raw = (size or "1024x1024").lower().replace(" ", "")
    if "x" in raw:
        w, h = raw.split("x", 1)
        try:
            return max(512, min(4096, int(w))), max(512, min(4096, int(h)))
        except ValueError:
            pass
    return 1024, 1024


def _aspect_ratio(width: int, height: int) -> str:
    target = math.log(width / height)
    return min(
        _GEMINI_RATIOS,
        key=lambda r: abs(math.log(int(r.split(":")[0]) / int(r.split(":")[1])) - target),
    )


def _client_kwargs(api_key: str) -> dict[str, Any]:
    """Call the Gemini API. An AQ. key restricted to Gemini API must not be sent to Vertex."""
    return {"api_key": (api_key or "").strip()}


def _make_client():
    """Return a new genai.Client.  Always use inside ``with _make_client() as client:``."""
    try:
        from google import genai
    except ImportError as exc:
        raise ImageProviderError("IMAGE_PROVIDER_FAILED", "google-genai is not installed") from exc
    return genai.Client(**_client_kwargs(settings.gemini_api_key))


def _image_config(width: int, height: int):
    from google.genai import types

    kwargs: dict[str, Any] = {"aspect_ratio": _aspect_ratio(width, height), "image_size": _image_size()}
    try:
        return types.ImageConfig(**kwargs)
    except TypeError:
        return types.ImageConfig(aspect_ratio=kwargs["aspect_ratio"])


def _extract_image_bytes(response: Any) -> bytes:
    parts = getattr(response, "parts", None) or []
    for part in parts:
        inline = getattr(part, "inline_data", None)
        if inline is None:
            continue
        data = getattr(inline, "data", None)
        if isinstance(data, (bytes, bytearray)) and data:
            return bytes(data)
        if isinstance(data, str) and data:
            try:
                return base64.b64decode(data, validate=True)
            except (ValueError, TypeError):
                continue
        as_image = getattr(part, "as_image", None)
        if callable(as_image):
            image = as_image()
            from io import BytesIO
            from PIL import Image

            if isinstance(image, Image.Image):
                out = BytesIO()
                image.save(out, format="PNG")
                return out.getvalue()
    raise ImageProviderError("IMAGE_PROVIDER_EMPTY", "Gemini returned no image bytes")


def _prompt_with_negatives(prompt: str, negative_prompt: Optional[str] = None) -> str:
    text = (prompt or "").strip()[:12000]
    avoid = " ".join((negative_prompt or "").split())[:2000]
    if avoid:
        text = f"{text}\n\nDo not include: {avoid}."
    return text


def generate_text_to_image(
    *,
    prompt: str,
    size: str = "1024x1024",
    quality: str | None = None,
    negative_prompt: str | None = None,
) -> bytes:
    if not configured():
        raise ImageProviderError("IMAGE_NOT_CONFIGURED", "GEMINI_API_KEY is not set")
    width, height = _parse_size(size)
    model_id = _model_id()
    from google.genai import types

    full_prompt = _prompt_with_negatives(prompt, negative_prompt)
    set_metering_metadata(input_text=full_prompt)

    try:
        with _make_client() as client:
            response = client.models.generate_content(
                model=model_id,
                contents=full_prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["IMAGE"],
                    image_config=_image_config(width, height),
                ),
            )
    except ImageProviderError:
        raise
    except Exception as exc:
        set_metering_metadata(output_text=str(exc)[:12000])
        record_provider_usage(
            kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="error",
            quantity=0, provider="gemini",
        )
        message = str(exc).lower()
        logger.warning("Gemini text-to-image failed model=%s error=%s: %s", model_id, type(exc).__name__, exc)
        if "api_key_service_blocked" in message or "generativelanguage.googleapis.com" in message and "blocked" in message:
            raise ImageProviderError(
                "IMAGE_PROVIDER_FAILED",
                "Gemini API key cannot call Generative Language API — enable the API on your GCP project "
                "and allow it on the key, or create a new key in AI Studio.",
            ) from exc
        if "outstanding balance" in message or ("403" in message and "permission_denied" in message):
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED",
                "Gemini API key billing hold — the account has a pending balance. "
                "Resolve at https://aistudio.google.com/billing or use a GCP project key (AIzaSy...) instead of an Express key (AQ.).") from exc
        if "402" in message or "prepayment" in message or "credits are depleted" in message:
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED", "Gemini prepaid credits depleted. Add credits at https://aistudio.google.com/projects") from exc
        if "429" in message or "quota" in message or "resource_exhausted" in message:
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED", f"Gemini quota exceeded for {model_id}. Add credits at https://aistudio.google.com/projects") from exc
        if "404" in message or "not found" in message or "not_found" in message:
            raise ImageProviderError("IMAGE_PROVIDER_FAILED", f"Gemini model '{model_id}' not found — check GEMINI_IMAGE_MODEL_ID in .env") from exc
        if "safety" in message or "filter" in message or ("blocked" in message and "content" in message):
            raise ImageProviderError("IMAGE_PROVIDER_FILTERED", "Gemini blocked this image prompt") from exc
        raise ImageProviderError("IMAGE_PROVIDER_FAILED", f"Gemini image generation failed: {exc}") from exc

    try:
        image = _extract_image_bytes(response)
    except ImageProviderError as exc:
        set_metering_metadata(output_text=str(exc)[:12000])
        record_provider_usage(
            kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="filtered" if exc.code == "IMAGE_PROVIDER_FILTERED" else "error",
            quantity=0, provider="gemini",
        )
        raise
    set_metering_metadata(output_text=f"Image generated ({len(image)} bytes)")
    record_provider_usage(
        kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="success",
        quantity=1, provider="gemini",
    )
    return _downscale_to_target(image)


def generate_image_variation(
    *,
    prompt: str,
    source_image_bytes: bytes,
    size: str = "1024x1024",
    quality: str | None = None,
) -> bytes:
    if not configured():
        raise ImageProviderError("IMAGE_NOT_CONFIGURED", "GEMINI_API_KEY is not set")
    if not source_image_bytes:
        raise ImageProviderError("IMAGE_PROVIDER_FAILED", "Source image is required for Gemini edit")
    width, height = _parse_size(size)
    model_id = _model_id()
    from google.genai import types

    mime = "image/png" if source_image_bytes[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    image_part = types.Part.from_bytes(data=source_image_bytes, mime_type=mime)
    set_metering_metadata(
        input_text=f"[source image {len(source_image_bytes)} bytes]\n\n{prompt[:12000]}",
        mode="edit",
    )
    try:
        with _make_client() as client:
            response = client.models.generate_content(
                model=model_id,
                contents=[image_part, prompt[:12000]],
                config=types.GenerateContentConfig(
                    response_modalities=["IMAGE"],
                    image_config=_image_config(width, height),
                ),
            )
    except ImageProviderError:
        raise
    except Exception as exc:
        set_metering_metadata(output_text=str(exc)[:12000])
        record_provider_usage(
            kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="error",
            quantity=0, provider="gemini",
        )
        message = str(exc).lower()
        logger.warning("Gemini image-variation failed model=%s error=%s: %s", model_id, type(exc).__name__, exc)
        if "outstanding balance" in message or ("403" in message and "permission_denied" in message):
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED",
                "Gemini API key billing hold — the account has a pending balance. "
                "Resolve at https://aistudio.google.com/billing or use a GCP project key.") from exc
        if "402" in message or "prepayment" in message or "credits are depleted" in message:
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED", "Gemini prepaid credits depleted. Add credits at https://aistudio.google.com/projects") from exc
        if "429" in message or "quota" in message or "resource_exhausted" in message:
            raise ImageProviderError("IMAGE_PROVIDER_RATE_LIMITED", f"Gemini quota exceeded for {model_id}") from exc
        raise ImageProviderError("IMAGE_PROVIDER_FAILED", f"Gemini image edit failed: {exc}") from exc
    try:
        image = _extract_image_bytes(response)
    except ImageProviderError as exc:
        set_metering_metadata(output_text=str(exc)[:12000])
        record_provider_usage(
            kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="error",
            quantity=0, provider="gemini",
        )
        raise
    set_metering_metadata(output_text=f"Image generated ({len(image)} bytes)")
    record_provider_usage(
        kind="image", model_id=model_id, region=GEMINI_IMAGE_REGION, status="success",
        quantity=1, provider="gemini",
    )
    return _downscale_to_target(image)
