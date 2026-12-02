from __future__ import annotations

from unittest.mock import Mock

import pytest

from app.core.config import settings
from app.providers.llm import model_selection as selection
from app.social.ai import image_generator


@pytest.fixture(autouse=True)
def _clear_catalog_cache():
    selection._cache.clear()
    yield
    selection._cache.clear()


def test_bedrock_mode_hides_gemini_from_catalog(monkeypatch):
    monkeypatch.setattr(settings, "image_provider", "bedrock")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    catalog = selection.get_model_catalog()
    assert catalog["imageProvider"] == "bedrock"
    assert {m["id"] for m in catalog["imageModels"]} == {"stability.stable-image-ultra-v1:1"}
    assert catalog["defaultImageModelId"] == settings.bedrock_image_model_id


def test_gemini_mode_hides_bedrock_from_catalog(monkeypatch):
    monkeypatch.setattr(settings, "image_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    catalog = selection.get_model_catalog()
    assert catalog["imageProvider"] == "gemini"
    assert {m["id"] for m in catalog["imageModels"]} == {"gemini-3.1-flash-lite-image"}
    assert catalog["defaultImageModelId"] == "gemini-3.1-flash-lite-image"


def test_bedrock_mode_routes_without_header_even_if_gemini_configured(monkeypatch):
    monkeypatch.setattr(settings, "image_provider", "bedrock")
    monkeypatch.setattr(image_generator, "_selected_image_model", lambda: "")
    monkeypatch.setattr(image_generator.gemini_image, "configured", lambda: True)
    monkeypatch.setattr(image_generator.gemini_image, "generate_text_to_image", Mock(side_effect=AssertionError("gemini")))
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: True)
    monkeypatch.setattr(image_generator, "generate_text_to_image", lambda **kw: b"aws")

    image, provider, model = image_generator._generate_image(
        mode="create", prompt="test", size="1024x1024", quality="premium"
    )
    assert (provider, image) == ("bedrock", b"aws")