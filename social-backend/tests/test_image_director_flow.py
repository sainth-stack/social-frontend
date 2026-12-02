from __future__ import annotations

from io import BytesIO
from unittest.mock import Mock

import pytest
from PIL import Image, ImageDraw

from app.core.config import settings
from app.social.ai import creative, image_director
from app.social.ai.image_director import Direction, ImagePipelineError, Verdict
from app.social.service import SocialMediaService
from tests.test_creative_sets import _generate, creative_sets  # noqa: F401


def _png(seed: int = 1) -> bytes:
    image = Image.new("RGB", (256, 256), (30 + seed, 110, 150))
    ImageDraw.Draw(image).rectangle((64, 64, 160, 160), fill=(240, 240, 240))
    out = BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


@pytest.fixture()
def v3(creative_sets, monkeypatch):
    service, workspace, payload, *_ = creative_sets
    monkeypatch.setattr(settings, "image_candidates", 1)
    monkeypatch.setattr(service, "render_brand_creative_variants", SocialMediaService.render_brand_creative_variants.__get__(service))
    rig = type("Rig", (), {})()
    rig.directions = Mock(side_effect=lambda **kw: Direction(prompt="A bright clinic scene with a dentist and a child, natural light.", subject="Dentist", look="warm"))
    rig.images = Mock(side_effect=lambda **kw: {"imageB64": _png(), "provider": "bedrock", "modelId": "image-model-1"})
    rig.judge = Mock(return_value=[Verdict(True, 9.0, [])])
    monkeypatch.setattr(image_director, "direct_image", rig.directions)
    monkeypatch.setattr(image_director, "generate_post_image", rig.images)
    monkeypatch.setattr(image_director, "judge_images", rig.judge)
    rig.request = payload.model_copy(update={"autoCopy": False, "platforms": payload.platforms[:2], "slides": payload.slides[:1], "format": "post"})
    return creative_sets, rig


def test_success_saves_one_base_charges_once_and_exports_each_platform(v3):
    fixture, rig = v3
    service = fixture[0]
    result = _generate(fixture, rig.request)
    assert result.status == "completed" and not result.errors and len(result.items) == 2
    assert service.db["plans_ai_usage"].count_documents({}) == 1
    assert rig.directions.call_count == 1 and rig.images.call_count == 1 and rig.judge.call_count == 1
    assert "allow_provider_fallback" not in rig.images.call_args.kwargs
    assert service.db["social_creative_sets"].find_one()["recipes"][rig.request.slides[0].id]["prompt"].startswith("A bright clinic")


def test_rejected_images_report_the_review_step_charge_nothing_and_save_nothing(v3):
    fixture, rig = v3
    service, _, _, _, _, uploads, _ = fixture
    rig.judge.return_value = [Verdict(False, 4.0, ["visible text on a sign"])]
    result = _generate(fixture, rig.request)
    assert result.status == "failed" and not result.items
    assert {error["stage"] for error in result.errors} == {"review"} and {error["code"] for error in result.errors} == {"IMAGE_REVIEW_FAILED"}
    assert all("visible text on a sign" in error["message"] and "try again" in error["message"].lower() for error in result.errors)
    assert not uploads and service.db["plans_ai_usage"].count_documents({}) == 0
    assert service.db["social_creative_quota"].find_one()["reserved"] == 0
    assert service.db["social_creative_sets"].find_one()["bases"] == {}


def test_retry_with_the_same_request_runs_again_after_a_review_failure(v3):
    fixture, rig = v3
    service = fixture[0]
    rig.judge.return_value = [Verdict(False, 4.0, ["wrong scene"])]
    first = _generate(fixture, rig.request)
    assert first.status == "failed"
    calls_after_first = rig.images.call_count
    rig.judge.return_value = [Verdict(True, 9.0, [])]
    retry = _generate(fixture, rig.request)
    assert retry.status == "completed" and len(retry.items) == 2 and not retry.errors
    assert rig.images.call_count > calls_after_first
    assert service.db["plans_ai_usage"].count_documents({}) == 1
    assert service.db["social_creative_quota"].find_one()["reserved"] == 0


def test_planning_failure_names_the_concept_step_and_the_retry_succeeds(v3):
    fixture, rig = v3
    service = fixture[0]
    rig.directions.side_effect = ImagePipelineError("IMAGE_DIRECTION_FAILED", "concept", "We couldn't plan the image. Please try again.")
    failed = _generate(fixture, rig.request)
    assert failed.status == "failed" and {error["stage"] for error in failed.errors} == {"concept"}
    assert rig.images.call_count == 0 and service.db["plans_ai_usage"].count_documents({}) == 0
    rig.directions.side_effect = lambda **kw: Direction(prompt="A bright clinic scene with a dentist and a child, natural light.", subject="Dentist")
    retry = _generate(fixture, rig.request)
    assert retry.status == "completed" and rig.images.call_count == 1


def test_provider_failure_keeps_the_existing_never_repay_rule(v3):
    fixture, rig = v3
    rig.images.side_effect = RuntimeError("provider down")
    first = _generate(fixture, rig.request)
    count = rig.images.call_count
    second = _generate(fixture, rig.request)
    assert first.status == second.status == "failed"
    assert rig.images.call_count == count
    assert any("new requestId" in error["message"] for error in second.errors)


def test_single_image_route_returns_the_step_error_not_a_simplified_image(client, v3, monkeypatch):
    from tests.test_ai_studio import _setup

    fixture, rig = v3
    rig.judge.return_value = [Verdict(False, 3.0, ["wrong scene"])]
    monkeypatch.setattr("app.social.limits.enforce_ai_image_limit", lambda *args, **kwargs: None)
    ws, headers = _setup(client)
    response = client.post(f"{settings.api_v1_prefix}/workspaces/{ws}/social/generate-image", headers=headers, json={"topic": "Brush twice a day", "mode": "create", "format": "post", "platform": "instagram"})
    assert response.status_code == 502, response.text
    detail = response.json()["detail"]
    assert detail["stage"] == "review" and detail["code"] == "IMAGE_REVIEW_FAILED"
    assert "simplified" not in response.text.lower()
