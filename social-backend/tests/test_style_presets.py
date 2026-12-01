from pydantic import ValidationError
import pytest

from app.social.ai.creative import CreativeSpec, VisualConcept, compile_image_prompt
from app.social.ai.style_presets import STYLE_PRESETS, style_guidance, style_profile
from app.social.schemas import BrandVoiceUpdateRequest, GenerateCreativeSetRequest, GenerateImageRequest


def test_all_public_style_presets_have_generation_guidance():
    assert len(STYLE_PRESETS) == 16
    for preset_id, profile in STYLE_PRESETS.items():
        assert profile["label"]
        assert profile["preview"].endswith(".jpg")
        assert profile["guidance"] in style_guidance(preset_id)


def test_selected_style_changes_execution_not_subject():
    concept = VisualConcept(concept_type="place", subject="A neighborhood bakery opening its doors at sunrise")
    prompt = compile_image_prompt(
        concept,
        CreativeSpec(platform="linkedin", style_preset="warm_organic"),
        {},
        None,
    )
    assert prompt.startswith(concept.subject)
    assert "warm organic art direction" in prompt
    assert "laptop" not in prompt.lower()


def test_generate_image_rejects_unknown_style_preset():
    with pytest.raises(ValidationError):
        GenerateImageRequest(topic="A valid social post topic", stylePreset="random_template")


@pytest.mark.parametrize("preset_id,label", [
    ("clean_professional", "Marketing Hero Banner"),
    ("bold_vibrant", "Social Promo & Announcement"),
    ("minimal_elegant", "Brand Story & Editorial"),
])
def test_banner_directions_preserve_content_and_adapt_to_format(preset_id, label):
    profile = style_profile(preset_id)
    guidance = style_guidance(preset_id)
    assert profile["label"] == label
    assert "requested format" in guidance
    assert "preserve approved copy" in guidance
    assert "never invent" in guidance
    assert "preview content" in guidance
    assert len(profile["guidance"]) <= 500
    assert "50%" not in guidance
    assert "EarnedVoice" not in guidance


@pytest.mark.parametrize("preset_id", list(STYLE_PRESETS))
def test_all_templates_are_accepted_by_brand_and_generation(preset_id):
    assert BrandVoiceUpdateRequest(visualStylePreset=preset_id).visualStylePreset == preset_id
    assert GenerateImageRequest(topic="A bakery opening a new store", stylePreset=preset_id).stylePreset == preset_id
    assert GenerateCreativeSetRequest(topic="A bakery opening a new store", stylePreset=preset_id, platforms=["linkedin"], requestId="template-validation").stylePreset == preset_id
    guidance = style_guidance(preset_id)
    assert "prompt, approved content and supplied assets" in guidance
    assert "Never copy sample objects or wording" in guidance


def test_auto_is_generation_only():
    assert GenerateImageRequest(topic="A new product collection", stylePreset="auto").stylePreset == "auto"
    with pytest.raises(ValidationError):
        BrandVoiceUpdateRequest(visualStylePreset="auto")


@pytest.mark.parametrize("preset_id", list(STYLE_PRESETS))
def test_compiled_prompt_retains_entire_template_guidance(preset_id):
    concept = VisualConcept(concept_type="place", subject="A founder opening a neighborhood business")
    prompt = compile_image_prompt(concept, CreativeSpec(style_preset=preset_id), {}, None)
    assert style_guidance(preset_id).rstrip(".") in prompt


@pytest.mark.parametrize("preset_id", list(STYLE_PRESETS))
def test_v2_compositor_uses_same_theme_as_v1(monkeypatch, preset_id):
    from app.social.ai import compositor, image_quality
    from app.social.ai.compositor import OverlayCopy
    from app.social.ai.pipeline.nodes.compositor import compositor_node
    calls = []
    monkeypatch.setattr(compositor, "compose_creative", lambda image, **kwargs: calls.append(kwargs) or b"export")
    monkeypatch.setattr(image_quality, "validate_image_bytes", lambda *args, **kwargs: None)
    compositor_node({
        "spec": CreativeSpec(style_preset=preset_id), "brand": {},
        "concept": VisualConcept(concept_type="place", subject="A business opening"),
        "copy": OverlayCopy(), "base_image": b"base", "logo_bytes": None,
        "platforms": ["linkedin"],
    })
    assert calls[0]["theme"] == style_profile(preset_id)["theme"]
