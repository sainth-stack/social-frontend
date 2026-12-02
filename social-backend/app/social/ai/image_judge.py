from __future__ import annotations

import logging
from io import BytesIO

from PIL import Image

from app.core.config import settings

logger = logging.getLogger(__name__)

_VISION_MARKERS = ("anthropic.claude", "amazon.nova-pro", "amazon.nova-lite", "amazon.nova-premier")
_FALLBACK_VISION = "anthropic.claude-haiku-4-5-20251001-v1:0"


def _thumbnail(data: bytes, edge: int = 512) -> bytes:
    image = Image.open(BytesIO(data)).convert("RGB")
    image.thumbnail((edge, edge))
    out = BytesIO()
    image.save(out, format="JPEG", quality=82)
    return out.getvalue()


def _vision_model() -> str:
    explicit = (settings.bedrock_vision_model_id or "").strip()
    if explicit:
        return explicit
    from app.providers.llm.factory import get_llm_model

    text_model = get_llm_model() or ""
    if any(marker in text_model for marker in _VISION_MARKERS):
        return text_model
    from app.providers.llm.model_selection import CuratedModel

    return CuratedModel(_FALLBACK_VISION, "", "", ("us", "eu", "au", "jp", "in", "global"), True).candidates()[0]


def describe_style(data: bytes) -> str:
    from app.providers.llm.factory import _get_llm_client
    from app.social.ai.caption_sanitize import normalize_generated_text
    from app.social.ai.generator import _message_text

    model = _vision_model()
    content = [
        {"text": (
            "Describe the visual style of this brand image so an image generator can reproduce the look for new social posts. "
            "Write one paragraph of 25-60 words covering medium (photo, illustration, 3D), lighting, colour grading, "
            "composition habits, textures and mood. Describe only the style, never the specific objects, people, words or logos. "
            "Reply with the paragraph only."
        )},
        {"image": {"format": "jpeg", "source": {"bytes": _thumbnail(data, 768)}}},
    ]
    client = _get_llm_client(model, settings.resolved_bedrock_region)
    response = client.chat.completions.create(model=model, messages=[{"role": "user", "content": content}], max_completion_tokens=300)
    text = " ".join(normalize_generated_text(_message_text(response.choices[0].message), include_emojis=False).split())
    if len(text) < 20:
        raise ValueError("Vision model returned no style description")
    return text[:600]
