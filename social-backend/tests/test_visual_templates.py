import json
from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.core.config import settings
from app.social.ai import image_director
from app.social.ai.creative import CreativeSpec
from app.social.ai.compositor import OverlayCopy
from app.social.ai.image_director import ImagePipelineError, Verdict
from app.social.ai.visual_templates import VISUAL_TEMPLATES
from app.social.schemas import GenerateCreativeSetRequest, GenerateImageRequest
from tests.test_image_director import _llm, _vision, _png, Rig, GOOD

REAL_JUDGE = image_director.judge_images


def test_catalog_is_six_choices_and_unknown_ids_fail_validation():
    assert len(VISUAL_TEMPLATES) == 6
    assert len({item["id"] for item in VISUAL_TEMPLATES}) == 6
    with pytest.raises(ValidationError):
        GenerateImageRequest(topic="A useful post", visualTemplate="old-preset")
    with pytest.raises(ValidationError):
        GenerateImageRequest(topic="A useful post", scene="x" * 601)


@pytest.mark.real_director
def test_template_scene_caption_and_no_people_rules_reach_director(monkeypatch):
    prompt = "A ceramic desk lamp beside a closed notebook, warm directional light, ochre palette and generous negative space."
    calls = _llm(monkeypatch, [json.dumps({"imagePrompt": prompt, "subject": "Desk lamp", "look": "Editorial still life", "avoid": []})])
    spec = CreativeSpec(visual_template="editorial-still-life", scene="A ceramic lamp on a stone plinth", caption="Our current message", text_overlay=False)
    direction = image_director.direct_image(topic="Original brief", spec=spec, brand={}, policy_brand={}, style=None, hint_platform=None)
    system, user = [message["content"] for message in calls[0]]
    assert "Never include people" in system
    assert "approved caption is the final message" in system
    assert "Editorial still life" in user and spec.scene in user and spec.caption in user
    assert direction.copy == OverlayCopy()
    assert "faces" in direction.negative and "human figures" in direction.negative


@pytest.mark.real_director
def test_vision_rejects_people_even_if_model_calls_them_acceptable(monkeypatch):
    _vision(monkeypatch, json.dumps({"images": [{"acceptable": True, "peoplePresent": True, "issues": [], "relevance": 10, "quality": 10}]}))
    verdicts = REAL_JUDGE([_png()], brief="A product", prompt="Objects only", text_added_later=False)
    assert verdicts[0].acceptable is False


@pytest.mark.parametrize("row", [
    {"acceptable": True, "peoplePresent": True, "issues": []},
    {"acceptable": False, "peoplePresent": False, "issues": ["headline clipped"]},
])
def test_final_exports_reject_people_or_clipped_text(monkeypatch, row):
    _vision(monkeypatch, json.dumps({"images": [row]}))
    with pytest.raises(ImagePipelineError, match="final image") as failure:
        image_director.review_exports([_png()], brief="A useful post", expected_copy=OverlayCopy(headline="Exact headline"), wants_text=True)
    assert failure.value.code == "IMAGE_EXPORT_REVIEW_FAILED"


def test_final_export_review_unavailable_is_not_a_pass(monkeypatch):
    _vision(monkeypatch, RuntimeError("offline"))
    with pytest.raises(ImagePipelineError) as failure:
        image_director.review_exports([_png()], brief="A post", expected_copy=OverlayCopy(), wants_text=False)
    assert failure.value.code == "IMAGE_EXPORT_REVIEW_UNAVAILABLE"


def test_final_export_accepts_readable_people_free_artwork(monkeypatch):
    seen = _vision(monkeypatch, json.dumps({"images": [{"acceptable": True, "peoplePresent": False, "issues": []}]}))
    image_director.review_exports([_png()], brief="Our lamp", expected_copy=OverlayCopy(headline="Exact wording"), wants_text=True)
    assert "Exact wording" in seen["content"][0]["text"]


def test_template_never_silently_enables_quote_text():
    from app.social.ai.creative import _wants_copy

    assert _wants_copy(CreativeSpec(format="quote", visual_template="quote-insight", text_overlay=False)) is False
    assert _wants_copy(CreativeSpec(format="quote", visual_template="quote-insight", text_overlay=True)) is True


def test_template_recipe_and_final_exports_are_checked(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD])
    review = Mock()
    monkeypatch.setattr(image_director, "review_exports", review)
    rig.run(CreativeSpec(visual_template="brand-led", scene="Geometric ceramic forms"))
    assert rig.recipes[0]["visualTemplate"] == "brand-led"
    assert rig.recipes[0]["scene"] == "Geometric ceramic forms"
    assert len(review.call_args.args[0]) == 2


def test_product_spotlight_never_invents_a_product(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD])
    with pytest.raises(ImagePipelineError) as failure:
        rig.run(CreativeSpec(visual_template="product-spotlight"))
    assert failure.value.code == "PRODUCT_PHOTO_REQUIRED"
    assert rig.generated == []


def _session(client):
    registered = client.post(f"{settings.api_v1_prefix}/auth/register", json={"email": "visual-template@example.com", "password": "s3cret-pass"}).json()
    return f"{settings.api_v1_prefix}/workspaces/{registered['workspace']['id']}/social", {"Authorization": f"Bearer {registered['access_token']}"}


def test_scene_api_catalog_permissions_and_usage(client, db, monkeypatch):
    base, headers = _session(client)
    assert client.get(f"{base}/image-templates").status_code == 401
    catalog = client.get(f"{base}/image-templates", headers=headers)
    assert len(catalog.json()["items"]) == 6 and "direction" not in catalog.json()["items"][0]
    direction = Mock(return_value=image_director.Direction(prompt="A desk lamp on a stone plinth, thoughtful lighting and an uncluttered warm palette."))
    monkeypatch.setattr(image_director, "direct_image", direction)
    result = client.post(f"{base}/image-scene", headers=headers, json={"topic": "Lighting that lasts", "caption": "Our ceramic lamp", "visualTemplate": "editorial-still-life"})
    assert result.status_code == 200, result.text
    assert result.json()["scene"] == direction.return_value.prompt
    assert db["plans_ai_usage"].count_documents({}) == 1
    assert direction.call_args.kwargs["spec"].caption == "Our ceramic lamp"
    invalid = client.post(f"{base}/image-scene", headers=headers, json={"topic": "Product", "visualTemplate": "product-spotlight"})
    assert invalid.status_code == 422 and invalid.json()["detail"]["code"] == "PRODUCT_PHOTO_REQUIRED"


def test_scene_failure_has_no_usage_or_default_scene(client, db, monkeypatch):
    base, headers = _session(client)
    monkeypatch.setattr(image_director, "direct_image", Mock(side_effect=ImagePipelineError("IMAGE_DIRECTION_FAILED", "concept", "Please retry.")))
    result = client.post(f"{base}/image-scene", headers=headers, json={"topic": "A post", "visualTemplate": "brand-led"})
    assert result.status_code == 502 and result.json()["detail"]["code"] == "IMAGE_DIRECTION_FAILED"
    assert db["plans_ai_usage"].count_documents({}) == 0