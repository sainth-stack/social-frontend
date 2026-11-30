from pydantic import ValidationError
import pytest

from app.social.ai.creative import CreativeSpec, VisualConcept, compile_image_prompt
from app.social.ai.style_presets import STYLE_PRESETS, style_guidance
from app.social.schemas import GenerateImageRequest


def test_all_public_style_presets_have_generation_guidance():
    assert len(STYLE_PRESETS) == 6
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
