from __future__ import annotations

import base64
import json
import logging
import math
from typing import Any, Optional

from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings
from app.providers.llm.bedrock_client import get_bedrock_runtime_client
from app.providers.llm.metering import (
    provider_request_id_from_exc,
    record_provider_usage,
    set_metering_metadata,
    set_provider_io_metadata,
)
from app.providers.llm.model_selection import (
    SUPPORTED_IMAGE_MODEL_IDS,
    current_models,
    image_region,
    is_gemini_image_model,
)

logger = logging.getLogger(__name__)

DEFAULT_IMAGE_MODEL_ID = "stability.stable-image-ultra-v1:1"


class ImageProviderError(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.stage = "provider"


def _matches_supported_image_model(model: str) -> bool:
    model = (model or "").strip()
    if not model or model in {"default", "demo-offline"}:
        return False
    if model in SUPPORTED_IMAGE_MODEL_IDS:
        return True
    return any(model == candidate or model.endswith(f".{candidate}") for candidate in SUPPORTED_IMAGE_MODEL_IDS)


def _is_retired_model(model: str) -> bool:
    lower = model.lower()
    return "nova-canvas" in lower or "titan-image-generator" in lower


def _requested_bedrock_model() -> str:
    model = (current_models().image or "").strip()
    if not model or is_gemini_image_model(model):
        return (settings.bedrock_image_model_id or DEFAULT_IMAGE_MODEL_ID).strip()
    return model


def image_generation_configured() -> bool:
    model = _requested_bedrock_model()
    return bool(
        not _is_retired_model(model)
        and _matches_supported_image_model(model)
        and settings.resolved_bedrock_access_key_id
        and settings.resolved_bedrock_secret_access_key
    )


def _resolved_image_model_id() -> str:
    model = _requested_bedrock_model()
    if _is_retired_model(model):
        raise RuntimeError(f"Bedrock image model {model} is retired. Use {DEFAULT_IMAGE_MODEL_ID} or Stable Image Ultra/Core v1:1.")
    if not _matches_supported_image_model(model):
        raise RuntimeError(f"Unsupported Bedrock image model: {model}. Select a supported model from /ai-models.")
    if model not in SUPPORTED_IMAGE_MODEL_IDS:
        for candidate in SUPPORTED_IMAGE_MODEL_IDS:
            if model == candidate or model.endswith(f".{candidate}"):
                return model
    return model


def _parse_size(size: str) -> tuple[int, int]:
    raw = (size or "1024x1024").lower().replace(" ", "")
    if "x" in raw:
        w, h = raw.split("x", 1)
        try:
            width = max(512, min(4096, int(w)))
            height = max(512, min(4096, int(h)))
            return width, height
        except ValueError:
            pass
    return 1024, 1024


_STABILITY_RATIOS = ("1:1", "4:5", "5:4", "2:3", "3:2", "9:16", "16:9", "9:21", "21:9")


def _aspect_ratio(width: int, height: int) -> str:
    target = math.log(width / height)
    return min(
        _STABILITY_RATIOS,
        key=lambda r: abs(math.log(int(r.split(":")[0]) / int(r.split(":")[1])) - target),
    )


def _friendly_invoke_error(exc: Exception, *, model: str, region: str) -> RuntimeError:
    msg = str(exc).lower()
    if "end of its life" in msg or "end of life" in msg:
        return RuntimeError(
            f"Bedrock image model {model} is retired. Select an active supported model from /ai-models."
        )
    if "resourcenotfound" in msg or "model not found" in msg:
        hint = (
            f"Enable {model} under Bedrock → Model access in {region}. "
            "Supported Stability image models use US West (Oregon) us-west-2."
        )
        return RuntimeError(
            f"Bedrock image model not available in {region}: {model}. {hint}"
        )
    if "accessdenied" in msg or "not authorized" in msg:
        return RuntimeError(
            f"IAM denied bedrock:InvokeModel for {model} in {region}."
        )
    return RuntimeError(f"Bedrock image generation failed ({region}, {model}): {exc}")


def _image_input_text(body: dict[str, Any]) -> str:
    prompt = body.get("prompt") or body.get("text_prompts") or ""
    if isinstance(prompt, list):
        prompt = " ".join(str(chunk) for chunk in prompt)
    negative = body.get("negative_prompt") or body.get("negative_text") or ""
    text = str(prompt).strip()
    if negative:
        text = f"{text}\n\nNegative: {negative}".strip()
    return text[:12000]


def _invoke_raw(body: dict[str, Any], *, model_id: str, region: Optional[str] = None) -> list[str]:
    region = region or image_region(model_id)
    runtime = get_bedrock_runtime_client(region_name=region)
    set_provider_io_metadata(input_text=_image_input_text(body))
    try:
        response = runtime.invoke_model(
            modelId=model_id,
            body=json.dumps(body),
            contentType="application/json",
            accept="application/json",
        )
    except Exception as exc:
        set_provider_io_metadata(output_text=exc.__class__.__name__)
        record_provider_usage(
            kind="image", model_id=model_id, region=region, status="error", quantity=0,
            provider_request_id=provider_request_id_from_exc(exc),
        )
        if not isinstance(exc, (ClientError, BotoCoreError)):
            raise
        logger.warning("Bedrock image invoke failed model=%s region=%s: %s", model_id, region, exc)
        raise _friendly_invoke_error(exc, model=model_id, region=region) from exc

    provider_request_id = (response.get("ResponseMetadata") or {}).get("RequestId")
    try:
        payload = json.loads(response["body"].read())
        if not isinstance(payload, dict):
            raise ValueError("Invalid image response")
        images = payload.get("images") or []
        raw_reasons = payload.get("finish_reasons") or []
        if not isinstance(raw_reasons, list):
            raise ValueError("Invalid image finish reasons")
        reasons = [reason for reason in raw_reasons if reason]
        returned_images = [image for image in images if isinstance(image, str) and image] if isinstance(images, list) else []
    except Exception as exc:
        set_provider_io_metadata(output_text=exc.__class__.__name__)
        record_provider_usage(kind="image", model_id=model_id, region=region,
                              status="error", quantity=0, provider_request_id=provider_request_id)
        raise
    status = "filtered" if reasons else ("success" if returned_images and len(returned_images) == len(images) else "error")
    if status == "success":
        set_provider_io_metadata(output_text=f"{len(returned_images)} image(s) returned")
    elif reasons:
        set_provider_io_metadata(output_text="; ".join(map(str, reasons))[:12000])
    else:
        set_provider_io_metadata(output_text="no images returned")
    record_provider_usage(
        kind="image", model_id=model_id, region=region,
        status=status,
        quantity=len(returned_images), provider_request_id=provider_request_id,
    )
    if reasons or not images or not all(isinstance(img, str) and img for img in images):
        err = payload.get("error") or payload.get("message") or "; ".join(map(str, reasons)) or "no images returned"
        raise ImageProviderError("IMAGE_PROVIDER_FILTERED" if reasons else "IMAGE_PROVIDER_EMPTY", f"Bedrock image model returned no images: {err}")
    return images


def _stability_text_to_image_body(*, prompt: str, width: int, height: int, negative_prompt: Optional[str] = None) -> dict[str, Any]:
    default_negative = (
        "blurry, watermark, text, letters, words, typography, caption, logo, signature, "
        "low quality, distorted, deformed hands, extra fingers, oversaturated"
    )
    return {
        "prompt": prompt[:10000],
        "mode": "text-to-image",
        "aspect_ratio": _aspect_ratio(width, height),
        "output_format": "png",
        "negative_prompt": (negative_prompt or default_negative)[:10000],
    }


def _stability_image_to_image_body(
    *, prompt: str, source_b64: str, model_id: str
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "prompt": prompt[:10000],
        "image": source_b64,
        "strength": 0.65,
        "output_format": "png",
    }
    if model_id == "stability.sd3-5-large-v1:0":
        body["mode"] = "image-to-image"
    return body


def generate_text_to_image(
    *,
    prompt: str,
    size: str = "1024x1024",
    quality: str | None = None,
    negative_prompt: str | None = None,
) -> bytes:
    width, height = _parse_size(size)
    model_id = _resolved_image_model_id()
    body = _stability_text_to_image_body(prompt=prompt, width=width, height=height, negative_prompt=negative_prompt)
    if model_id == "stability.stable-image-core-v1:1":
        body.pop("mode")
    b64_images = _invoke_raw(body, model_id=model_id)
    return _decode_output(b64_images[0])


_CORE_VARIATION_ERROR = ImageProviderError(
    "IMAGE_MODEL_NO_VARIATION",
    "Stable Image Core supports text-to-image only. "
    "Switch to Stable Image Ultra or Stable Diffusion 3.5 Large (under AI Models) to refine an existing image.",
)


def generate_image_variation(
    *,
    prompt: str,
    source_image_bytes: bytes,
    size: str = "1024x1024",
    quality: str | None = None,
) -> bytes:
    model_id = _resolved_image_model_id()
    if model_id == "stability.stable-image-core-v1:1":
        raise _CORE_VARIATION_ERROR
    source_b64 = base64.b64encode(source_image_bytes).decode("ascii")
    body = _stability_image_to_image_body(prompt=prompt, source_b64=source_b64, model_id=model_id)
    b64_images = _invoke_raw(body, model_id=model_id)
    return _decode_output(b64_images[0])


def _decode_output(value: str) -> bytes:
    try:
        return base64.b64decode(value, validate=True)
    except (ValueError, TypeError) as exc:
        raise ImageProviderError("IMAGE_PROVIDER_INVALID_ENCODING", "Image provider returned invalid encoded bytes") from exc


REMOVE_BACKGROUND_MODEL_ID = "us.stability.stable-image-remove-background-v1:0"
INPAINT_MODEL_ID = "us.stability.stable-image-inpaint-v1:0"


def _invoke_image_service(body: dict[str, Any], *, model_id: str) -> bytes:
    region = (settings.bedrock_image_services_region or "us-west-2").strip()
    try:
        images = _invoke_raw(body, model_id=model_id, region=region)
    except RuntimeError as exc:
        if isinstance(exc, ImageProviderError):
            raise
        raise ImageProviderError(
            "IMAGE_SERVICE_UNAVAILABLE",
            f"Stability Image Services are not available ({model_id} in {region}). "
            "Enable Stability Image Services under Bedrock model access.",
        ) from exc
    return _decode_output(images[0])


def remove_background(image_bytes: bytes) -> bytes:
    body = {"image": base64.b64encode(image_bytes).decode("ascii"), "output_format": "png"}
    return _invoke_image_service(body, model_id=REMOVE_BACKGROUND_MODEL_ID)


def inpaint(image_bytes: bytes, *, prompt: str, negative_prompt: Optional[str] = None, grow_mask: int = 3) -> bytes:
    body: dict[str, Any] = {
        "image": base64.b64encode(image_bytes).decode("ascii"),
        "prompt": prompt[:10000],
        "grow_mask": max(0, min(20, grow_mask)),
        "output_format": "png",
    }
    if negative_prompt:
        body["negative_prompt"] = negative_prompt[:10000]
    return _invoke_image_service(body, model_id=INPAINT_MODEL_ID)
