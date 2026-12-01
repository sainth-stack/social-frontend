from __future__ import annotations

from io import BytesIO
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from PIL import Image, ImageDraw

from app.providers.llm import gemini_image
from app.providers.llm.bedrock_image import ImageProviderError
from app.providers.llm.model_selection import ModelSelection, selected_models
from app.social.ai import image_generator
from app.social.ai.creative import CreativeSpec, OverlayCopy, VisualConcept, _banner_scene_prompt
from app.social.ai.compositor import _compose_split_banner


def _png(size=(64, 64), color=(20, 80, 160)) -> bytes:
    out = BytesIO()
    image = Image.new("RGB", size, color)
    ImageDraw.Draw(image).rectangle((8, 8, size[0] // 2, size[1] // 2), fill=(240, 240, 240))
    image.save(out, format="PNG")
    return out.getvalue()


def test_banner_scene_prompt_describes_photo_only():
    """The scene prompt sent to Gemini should describe only the photographic scene."""
    concept = VisualConcept(subject="A founder at a sunlit desk using a laptop", setting="modern office", mood="professional")
    spec = CreativeSpec(visual_treatment="campaign_hero", text_overlay=True)
    prompt = _banner_scene_prompt(concept, spec)
    # Should describe the scene and lock it as the subject
    assert prompt.startswith("Photograph this exact scene:")
    assert "founder" in prompt.lower() or "sunlit" in prompt.lower()
    assert "do not replace the described subjects" in prompt.lower()
    # Must NOT contain left-panel layout instructions (compositor handles that)
    assert "left panel" not in prompt.lower()
    assert "white background" not in prompt.lower()


def test_split_banner_compositor_renders_text_on_white_panel():
    """split_banner layout: left panel has white background + rendered copy."""
    img = _png((400, 300), (60, 100, 180))
    result = _compose_split_banner(
        img, width=800, height=450,
        copy=OverlayCopy(headline="Turn Your Expertise Into Influence", subtext="Create credible content", cta="Book Demo"),
        logo_bytes=None, logo_position="top-left",
        primary_color="#1e1b4b", accent_color="#7c3aed",
    )
    assert result and len(result) > 1000
    # Left panel should be white (check pixel near left edge)
    from PIL import Image as _Img
    from io import BytesIO as _BIO
    out = _Img.open(_BIO(result)).convert("RGB")
    r, g, b = out.getpixel((20, 20))
    assert r > 230 and g > 230 and b > 230, f"Left panel should be near-white, got {r},{g},{b}"


def test_gemini_not_configured_without_key():
    assert gemini_image.configured() is False


def test_generate_post_image_uses_gemini_first(monkeypatch):
    image = _png()
    monkeypatch.setattr(gemini_image, "configured", lambda: True)
    monkeypatch.setattr(gemini_image, "generate_text_to_image", Mock(return_value=image))
    bedrock = Mock(side_effect=AssertionError("Bedrock must not run when Gemini succeeds"))
    monkeypatch.setattr(image_generator, "generate_text_to_image", bedrock)
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    result = image_generator.generate_post_image(topic="Founder at a desk", prompt_override="Founder at a sunlit desk")
    assert result["provider"] == "gemini"
    assert result["imageB64"] == image
    bedrock.assert_not_called()


def test_generate_post_image_uses_selected_bedrock_model(monkeypatch):
    image = _png()
    gemini = Mock(side_effect=AssertionError("Gemini must not run when Bedrock is selected"))
    monkeypatch.setattr(gemini_image, "configured", lambda: True)
    monkeypatch.setattr(gemini_image, "generate_text_to_image", gemini)
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: True)
    monkeypatch.setattr(image_generator, "generate_text_to_image", Mock(return_value=image))
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    with selected_models(ModelSelection(image="stability.stable-image-ultra-v1:1")):
        result = image_generator.generate_post_image(topic="Founder at a desk", prompt_override="Founder at a sunlit desk")
    assert result["provider"] == "bedrock"
    gemini.assert_not_called()


def test_generate_post_image_falls_back_to_bedrock(monkeypatch):
    image = _png()
    monkeypatch.setattr(gemini_image, "configured", lambda: True)
    monkeypatch.setattr(gemini_image, "generate_text_to_image", Mock(side_effect=ImageProviderError("IMAGE_PROVIDER_FAILED", "down")))
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: True)
    monkeypatch.setattr(image_generator, "generate_text_to_image", Mock(return_value=image))
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    result = image_generator.generate_post_image(topic="Founder at a desk", prompt_override="Founder at a sunlit desk")
    assert result["provider"] == "bedrock"
    assert result["imageB64"] == image


def test_selected_gemini_falls_back_to_bedrock_when_configured(monkeypatch):
    """When the user selects Gemini and it fails, Bedrock fallback should still run
    so the generation succeeds rather than returning IMAGE_PROVIDER_FAILED."""
    image = _png()
    gemini = Mock(side_effect=ImageProviderError("IMAGE_PROVIDER_FAILED", "down"))
    bedrock = Mock(return_value=image)
    monkeypatch.setattr(gemini_image, "configured", lambda: True)
    monkeypatch.setattr(gemini_image, "generate_text_to_image", gemini)
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: True)
    monkeypatch.setattr(image_generator, "generate_text_to_image", bedrock)
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    with selected_models(ModelSelection(image="gemini-2.5-flash-image")):
        result = image_generator.generate_post_image(
            topic="Founder at a desk", prompt_override="Founder at a sunlit desk"
        )
    assert result["provider"] == "bedrock"
    assert result["imageB64"] == image
    assert result.get("warning")
    assert "gemini" in str(result.get("warning")).lower()
    bedrock.assert_called_once()


def test_selected_gemini_raises_when_bedrock_not_configured(monkeypatch):
    """When the user selects Gemini, it fails, AND Bedrock is not configured,
    we have no option — raise so the caller gets IMAGE_PROVIDER_FAILED."""
    gemini = Mock(side_effect=ImageProviderError("IMAGE_PROVIDER_FAILED", "down"))
    monkeypatch.setattr(gemini_image, "configured", lambda: True)
    monkeypatch.setattr(gemini_image, "generate_text_to_image", gemini)
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: False)
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    with selected_models(ModelSelection(image="gemini-2.5-flash-image")):
        with pytest.raises(Exception) as exc:
            image_generator.generate_post_image(
                topic="Founder at a desk", prompt_override="Founder at a sunlit desk"
            )
    assert exc.value.status_code == 502
    assert exc.value.detail["code"] == "IMAGE_PROVIDER_FAILED"


def test_gemini_key_uses_gemini_api_not_vertex():
    assert gemini_image._client_kwargs("AQ.express-mode-key") == {"api_key": "AQ.express-mode-key"}
    assert gemini_image._client_kwargs("AIzaSyDeveloperKey") == {"api_key": "AIzaSyDeveloperKey"}


def test_gemini_extracts_inline_image_bytes():
    png = _png()
    response = SimpleNamespace(parts=[SimpleNamespace(inline_data=SimpleNamespace(data=png), as_image=None)])
    assert gemini_image._extract_image_bytes(response) == png


def test_campaign_gemini_uses_full_bleed_layout(monkeypatch):
    """Campaign hero posts use full-bleed post layout regardless of image provider.
    The photo fills the whole frame; copy is overlaid on top — no white panel."""
    from app.social.ai import creative

    captured: dict = {}

    def fake_compose(*args, **kwargs):
        captured.update(kwargs)
        return _png((1200, 1200))

    monkeypatch.setattr(creative, "compose_creative", fake_compose)
    monkeypatch.setattr(creative, "generate_post_image", Mock(return_value={"imageB64": _png(), "provider": "gemini"}))
    monkeypatch.setattr(
        creative,
        "art_direct",
        Mock(return_value=(
            creative.VisualConcept(concept_type="place", subject="Laptop on a sunlit desk"),
            OverlayCopy(headline="Turn your expertise into influence", subtext="Create credible content", cta="Book Demo"),
        )),
    )
    creative.render_creative(
        topic="EarnedVoice desk",
        style=None,
        spec=creative.CreativeSpec(text_overlay=True, visual_treatment="campaign_hero", auto_copy=True, platform="linkedin"),
        brand={"brand_name": "EarnedVoice", "primary_color": "#1e1b4b", "accent_color": "#7c3aed"},
    )
    # Full-bleed: layout must be "post" (not "split_banner" — no white panel)
    assert captured.get("layout") == "post"
    # Copy is still passed so compositor overlays it on the photo
    assert captured.get("copy") is not None
    assert captured["copy"].headline == "Turn your expertise into influence"
