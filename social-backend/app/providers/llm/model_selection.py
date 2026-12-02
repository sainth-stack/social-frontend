from __future__ import annotations

import hashlib
import time
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from threading import Lock
from typing import Any, Iterator

from fastapi import Header, HTTPException

from app.core.config import settings
from app.providers.llm.metering import provider_error_response


@dataclass(frozen=True)
class ModelSelection:
    text: str | None = None
    image: str | None = None


_selection: ContextVar[ModelSelection] = ContextVar("ai_model_selection", default=ModelSelection())
CATALOG_TTL_SECONDS = 120
_cache: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_cache_lock = Lock()


@dataclass(frozen=True)
class CuratedModel:
    id: str
    label: str
    provider: str
    profiles: tuple[str, ...] = ()
    profile_only: bool = False

    def candidates(self) -> tuple[str, ...]:
        region = settings.resolved_bedrock_region
        preferred = "eu" if region.startswith("eu-") else "us"
        if region in ("ap-southeast-2", "ap-southeast-4", "ap-southeast-6"):
            preferred = "au"
        elif region in ("ap-northeast-1", "ap-northeast-3"):
            preferred = "jp"
        elif region in ("ap-south-1", "ap-south-2"):
            preferred = "in"
        if preferred not in self.profiles and region.startswith("ap-") and "apac" in self.profiles:
            preferred = "apac"
        if region.startswith("ca-") and "ca" in self.profiles:
            preferred = "ca"
        prefixes = sorted(self.profiles, key=lambda p: (p != preferred, p != "global"))
        profiles = tuple(f"{prefix}.{self.id}" for prefix in prefixes)
        return profiles if self.profile_only else (*profiles, self.id)


_TEXT_GROUPS = (
    (
        CuratedModel("anthropic.claude-sonnet-4-6", "Claude Sonnet 4.6", "Anthropic", ("us", "eu", "au", "jp", "global")),
        CuratedModel("anthropic.claude-sonnet-4-5-20250929-v1:0", "Claude Sonnet 4.5", "Anthropic", ("us", "eu", "au", "jp", "global")),
    ),
    (CuratedModel("anthropic.claude-haiku-4-5-20251001-v1:0", "Claude Haiku 4.5", "Anthropic", ("us", "eu", "au", "jp", "in", "global"), True),),
    (CuratedModel("openai.gpt-oss-120b-1:0", "GPT-OSS 120B", "OpenAI"),),
    (CuratedModel("openai.gpt-oss-20b-1:0", "GPT-OSS 20B", "OpenAI"),),
    (CuratedModel("deepseek.r1-v1:0", "DeepSeek R1", "DeepSeek", ("us",)),),
    (CuratedModel("deepseek.v3-v1:0", "DeepSeek V3.1", "DeepSeek"),),
    (CuratedModel("amazon.nova-pro-v1:0", "Nova Pro", "Amazon", ("us", "eu", "apac")),),
    (CuratedModel("amazon.nova-lite-v1:0", "Nova Lite", "Amazon", ("us", "ca", "eu", "apac")),),
)
_IMAGE_MODELS = (
    CuratedModel("stability.stable-image-ultra-v1:1", "Stable Image Ultra", "Stability AI"),
)
_GEMINI_IMAGE_MODELS = (
    CuratedModel("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash-Lite", "Google Gemini"),
)
SUPPORTED_IMAGE_MODEL_IDS = frozenset(model.id for model in _IMAGE_MODELS)
GEMINI_IMAGE_MODEL_IDS = frozenset(model.id for model in _GEMINI_IMAGE_MODELS)
DEFAULT_GEMINI_IMAGE_MODEL_ID = "gemini-3.1-flash-lite-image"


def is_gemini_image_model(model_id: str | None) -> bool:
    return bool(model_id) and model_id in GEMINI_IMAGE_MODEL_IDS


def gemini_image_configured() -> bool:
    return bool((settings.gemini_api_key or "").strip())


def image_provider_mode() -> str:
    """Server default image backend: auto, gemini, or bedrock."""
    return settings.image_provider


def include_gemini_image_catalog() -> bool:
    if image_provider_mode() == "bedrock":
        return False
    return gemini_image_configured()


def include_bedrock_image_catalog() -> bool:
    return image_provider_mode() in ("auto", "bedrock")


def resolve_use_gemini_for_request(selected_model_id: str) -> bool:
    """Pick Gemini vs Bedrock when X-AI-Image-Model is absent or names a provider."""
    selected = (selected_model_id or "").strip()
    if selected:
        return is_gemini_image_model(selected)
    mode = image_provider_mode()
    if mode == "gemini":
        return True
    if mode == "bedrock":
        return False
    return gemini_image_configured()


def default_image_model_id() -> str:
    bedrock_default = (settings.bedrock_image_model_id or "stability.stable-image-ultra-v1:1").strip()
    gemini_default = (settings.gemini_image_model_id or DEFAULT_GEMINI_IMAGE_MODEL_ID).strip()
    mode = image_provider_mode()
    if mode == "bedrock":
        return bedrock_default
    if mode == "gemini":
        return gemini_default if gemini_default in GEMINI_IMAGE_MODEL_IDS else DEFAULT_GEMINI_IMAGE_MODEL_ID
    if gemini_image_configured() and gemini_default in GEMINI_IMAGE_MODEL_IDS:
        return gemini_default
    return bedrock_default


def current_models() -> ModelSelection:
    return _selection.get()


@contextmanager
def selected_models(selection: ModelSelection) -> Iterator[None]:
    token = _selection.set(selection)
    try:
        yield
    finally:
        _selection.reset(token)


def image_region(model_id: str) -> str:
    explicit = (settings.bedrock_image_region or "").strip()
    if explicit:
        return explicit
    if model_id.startswith("stability.") or model_id.split(".", 1)[-1].startswith("stability."):
        return "us-west-2"
    return settings.resolved_bedrock_image_region


def _control_client(region: str) -> Any:
    import boto3
    from botocore.config import Config

    access = settings.resolved_bedrock_access_key_id
    secret = settings.resolved_bedrock_secret_access_key
    if not access or not secret:
        raise RuntimeError("Bedrock credentials are not configured")
    return boto3.client(
        "bedrock",
        region_name=region,
        aws_access_key_id=access,
        aws_secret_access_key=secret,
        config=Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 0}),
    )


def _discovery_error(exc: Exception) -> str:
    code = provider_error_response(exc).get("Error", {}).get("Code", "")
    return "access_denied" if code in ("AccessDeniedException", "UnauthorizedException") else "unavailable"


def _load_region(region: str) -> dict[str, Any]:
    result: dict[str, Any] = {"models": None, "profiles": None, "foundationModels": "unavailable", "inferenceProfiles": "unavailable"}
    try:
        client = _control_client(region)
    except Exception:
        return result
    try:
        response = client.list_foundation_models()
        result["models"] = {
            m["modelId"]: m
            for m in response.get("modelSummaries", [])
            if m.get("modelLifecycle", {}).get("status") in ("ACTIVE", "LEGACY")
            and "ON_DEMAND" in m.get("inferenceTypesSupported", [])
        }
        result["foundationModels"] = "ok"
    except Exception as exc:
        result["foundationModels"] = _discovery_error(exc)
    try:
        profiles = {}
        token = None
        while True:
            response = client.list_inference_profiles(**({"nextToken": token} if token else {}))
            profiles.update({
                p["inferenceProfileId"]: p
                for p in response.get("inferenceProfileSummaries", [])
                if p.get("status") == "ACTIVE" and p.get("type") == "SYSTEM_DEFINED"
            })
            token = response.get("nextToken")
            if not token:
                break
        result["profiles"] = profiles
        result["inferenceProfiles"] = "ok"
    except Exception as exc:
        result["inferenceProfiles"] = _discovery_error(exc)
    return result


def _discover_region(region: str) -> dict[str, Any]:
    credentials = f"{settings.resolved_bedrock_access_key_id}:{settings.resolved_bedrock_secret_access_key}"
    key = (region, hashlib.sha256(credentials.encode()).hexdigest())
    with _cache_lock:
        cached = _cache.get(key)
        if cached and cached[0] > time.monotonic():
            return cached[1]
        result = _load_region(region)
        if len(_cache) >= 16:
            _cache.clear()
        _cache[key] = (time.monotonic() + CATALOG_TTL_SECONDS, result)
        return result


def _option(model: CuratedModel, model_id: str, region: str, status: str) -> dict[str, Any]:
    return {"id": model_id, "label": model.label, "provider": model.provider, "region": region, "availability": status, "invokeAccessVerified": False}


def get_model_catalog() -> dict[str, Any]:
    text_region = settings.resolved_bedrock_region
    regions = {text_region, *(image_region(m.id) for m in _IMAGE_MODELS)}
    discovery = {region: _discover_region(region) for region in sorted(regions)}
    text = []
    for group in _TEXT_GROUPS:
        options = []
        for model in group:
            for model_id in model.candidates():
                source = "models" if model_id == model.id else "profiles"
                found = discovery[text_region][source]
                if found is not None and model_id not in found:
                    continue
                if source == "models" and found is not None and "TEXT" not in found[model_id].get("outputModalities", []):
                    continue
                options.append(_option(model, model_id, text_region, "unknown" if found is None else "catalogued"))
        if options:
            text.append(next((o for o in options if o["availability"] == "catalogued"), options[0]))
    images = []
    if include_gemini_image_catalog():
        gemini_size = (settings.gemini_image_size or "1K").strip().upper() or "1K"
        for model in _GEMINI_IMAGE_MODELS:
            option = _option(model, model.id, "global", "catalogued")
            option["supportsImageVariation"] = True
            option["imageSize"] = gemini_size
            images.append(option)
    if include_bedrock_image_catalog():
        for model in _IMAGE_MODELS:
            region = image_region(model.id)
            found = discovery[region]["models"]
            if found is None or (model.id in found and "IMAGE" in found[model.id].get("outputModalities", [])):
                option = _option(model, model.id, region, "unknown" if found is None else "catalogued")
                option["supportsImageVariation"] = True
                images.append(option)
    mode = image_provider_mode()
    return {
        "textModels": text,
        "imageModels": images,
        "defaultTextModelId": settings.bedrock_model_id or None,
        "defaultImageModelId": default_image_model_id(),
        "imageProvider": mode,
        "imageProviderOptions": ["auto", "gemini", "bedrock"],
        "discovery": [{"region": region, "foundationModels": data["foundationModels"], "inferenceProfiles": data["inferenceProfiles"]} for region, data in discovery.items()],
        "cacheTtlSeconds": CATALOG_TTL_SECONDS,
        "invokeAccessVerified": False,
        "message": "Catalog presence does not verify account invoke access. Unknown means discovery was unavailable or not permitted. Inference profile IDs may route across regions. No model invocations were made.",
    }


def validate_model_selection(
    text: str | None = Header(default=None, alias="X-AI-Text-Model"),
    image: str | None = Header(default=None, alias="X-AI-Image-Model"),
) -> ModelSelection:
    selection = ModelSelection(text=text, image=image)
    if text is None and image is None:
        return selection
    allowed_text = {candidate for group in _TEXT_GROUPS for model in group for candidate in model.candidates()}
    allowed_image = {model.id for model in _IMAGE_MODELS} | GEMINI_IMAGE_MODEL_IDS
    for value, allowed, kind in ((text, allowed_text, "text"), (image, allowed_image, "image")):
        if value is not None and value not in allowed:
            raise HTTPException(status_code=422, detail=f"Unsupported AI {kind} model. Select an ID from /ai-models.")
    catalog = get_model_catalog()
    for value, key, kind in ((text, "textModels", "text"), (image, "imageModels", "image")):
        if value is not None and value not in {option["id"] for option in catalog[key]}:
            raise HTTPException(status_code=422, detail=f"AI {kind} model is not in the current regional catalog. Refresh /ai-models.")
    return selection