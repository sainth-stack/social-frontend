from unittest.mock import Mock

import pytest
from botocore.client import BaseClient
from botocore.httpsession import URLLib3Session
from fastapi import HTTPException
from PIL import Image

from app.core.config import settings
from app.providers.llm import bedrock_image
from app.social.ai import creative, image_generator, product_scene
from app.social.ai.compositor import OverlayCopy
from app.social.ai.creative import CreativeSpec, VisualConcept
from app.social.ai.image_quality import ImageReliabilityError
from app.social.ai.image_progress import image_progress, report_image_stage
from tests.test_creative import _png, art_direction_response, fake_storage
from tests.test_creative_sets import _generate, creative_sets


@pytest.fixture()
def pipeline(monkeypatch):
    direction = Mock(return_value=(VisualConcept(concept_type="food", subject="Baker kneading dough beside a stone oven"), OverlayCopy()))
    generate = Mock(return_value={"imageB64": _png()})
    compose = Mock(return_value=_png())
    judge = Mock(return_value=0)
    monkeypatch.setattr(creative, "art_direct", direction)
    monkeypatch.setattr(creative, "generate_post_image", generate)
    monkeypatch.setattr(creative, "compose_creative", compose)
    monkeypatch.setattr(creative, "pick_best_image", judge)
    return direction, generate, compose, judge


def test_aws_sdk_and_transport_are_blocked():
    with pytest.raises(AssertionError, match="Live AWS calls are disabled"):
        BaseClient._make_api_call(None, "InvokeModel", {})
    with pytest.raises(AssertionError, match="Live AWS calls are disabled"):
        URLLib3Session.send(None, None)


@pytest.mark.parametrize("slide", ["", "Baker scoring sourdough loaves on a wooden counter"])
def test_fallback_keeps_brief_or_slide_ahead_of_conflicting_caption(slide):
    spec = CreativeSpec(caption="A corporate team shaking hands in an office", slide_prompt=slide)
    concept = creative.fallback_concept("Baker kneading sourdough dough beside a stone oven", spec, {})
    assert concept.subject.startswith(slide or "Baker kneading sourdough dough")
    assert concept.concept_type == "food"
    assert "shaking hands" not in concept.subject


def test_fallback_uses_caption_only_when_brief_is_empty():
    concept = creative.fallback_concept("  ", CreativeSpec(caption="Baker shaping sourdough loaves"), {})
    assert concept.subject.startswith("Baker shaping sourdough")
    assert concept.concept_type == "food"


def test_art_direction_and_skill_follow_brief_not_caption(art_direction_response):
    creative.art_direct("Fresh sourdough loaves on a bakery counter", CreativeSpec(caption="Join our software team"), {}, None)
    system, user = [message["content"] for message in art_direction_response.call_args.kwargs["messages"]]
    assert "Suggested visual strategy 'food_drink'" in system
    assert user.index("Campaign brief (primary)") < user.index("Approved caption (context)")
    assert "caption is the primary" not in system


def test_slide_direction_controls_skill_and_is_explicitly_prioritized(art_direction_response):
    creative.art_direct("Join our software team", CreativeSpec(slide_prompt="Fresh sourdough bread on a bakery counter"), {}, None)
    system, user = [message["content"] for message in art_direction_response.call_args.kwargs["messages"]]
    assert "Suggested visual strategy 'food_drink'" in system
    assert "takes priority over campaign context" in user


def test_caption_is_primary_when_art_direction_has_no_brief(art_direction_response):
    creative.art_direct("", CreativeSpec(caption="Fresh sourdough loaves on a bakery counter"), {}, None)
    system, user = [message["content"] for message in art_direction_response.call_args.kwargs["messages"]]
    assert "Suggested visual strategy 'food_drink'" in system
    assert "Approved caption (primary; no brief supplied)" in user


def test_direction_retries_twice_then_compiles_brief_fallback(pipeline):
    direction, generate, _, _ = pipeline
    direction.side_effect = ValueError("Invalid art direction JSON")
    result = creative.render_creative(topic="Baker kneading sourdough dough", style="watercolor, no people", spec=CreativeSpec(caption="Join our software team"), brand={})
    assert direction.call_count == 2
    assert result.warnings == [creative.FALLBACK_WARNING]
    assert generate.call_args.kwargs["prompt_override"].startswith("Baker kneading sourdough")
    assert "people" in generate.call_args.kwargs["negative_prompt"]


@pytest.mark.parametrize("raw,code", [(_png(color=(0, 0, 0)), "IMAGE_NEAR_BLACK"), (b"broken", "IMAGE_DECODE_FAILED")])
def test_all_invalid_candidates_fail_before_judge_save_or_compose(pipeline, monkeypatch, raw, code):
    _, generate, compose, judge = pipeline
    monkeypatch.setattr(settings, "image_candidates", 3)
    generate.return_value = {"imageB64": raw}
    saved = Mock()
    with pytest.raises(ImageReliabilityError) as failure:
        creative.render_creative_variants(topic="Bakery", style=None, spec=CreativeSpec(), platforms=["instagram"], brand={}, logo_bytes=None, on_base_ready=saved)
    assert failure.value.code == code and failure.value.stage == "base"
    assert generate.call_count == 3
    compose.assert_not_called()
    judge.assert_not_called()
    saved.assert_not_called()


def test_single_entry_maps_invalid_candidates_to_safe_502(pipeline, monkeypatch):
    _, generate, compose, judge = pipeline
    monkeypatch.setattr(settings, "image_candidates", 2)
    generate.return_value = {"imageB64": _png(color=(0, 0, 0))}
    with pytest.raises(HTTPException) as failure:
        creative.render_creative(topic="Bakery", style=None, spec=CreativeSpec(), brand={})
    assert failure.value.status_code == 502
    assert failure.value.detail["code"] == "IMAGE_NEAR_BLACK"
    assert failure.value.detail["stage"] == "base"
    compose.assert_not_called()
    judge.assert_not_called()


def test_judge_receives_only_valid_candidates_and_uses_slide_brief(pipeline, monkeypatch):
    _, generate, compose, judge = pipeline
    monkeypatch.setattr(settings, "image_candidates", 3)
    generate.side_effect = [{"imageB64": _png(color=(0, 0, 0))}, {"imageB64": _png()}, {"imageB64": _png((512, 512))}]
    creative.render_creative(topic="Bakery opening", style=None, spec=CreativeSpec(slide_prompt="Baker shaping dough", caption="Join our software team"), brand={})
    assert len(judge.call_args.args[0]) == 2
    assert judge.call_args.kwargs["brief"].startswith("Baker shaping dough | Intended image:")
    assert "software" not in judge.call_args.kwargs["brief"]
    compose.assert_called_once()


def test_product_cutout_runs_once_for_all_candidates_and_exports(pipeline, monkeypatch):
    _, generate, compose, judge = pipeline
    monkeypatch.setattr(settings, "image_candidates", 3)
    cutout = Mock(return_value=Image.new("RGBA", (40, 80), "red"))
    scene = Mock(return_value=_png())
    monkeypatch.setattr(product_scene, "product_cutout", cutout)
    monkeypatch.setattr(product_scene, "render_product_scene", scene)
    result = creative.render_creative_variants(topic="Our real product on a counter", style=None, spec=CreativeSpec(), platforms=["instagram", "linkedin"], brand={}, logo_bytes=None, product_image=b"owned-photo")
    cutout.assert_called_once_with(b"owned-photo")
    assert scene.call_count == 3 and compose.call_count == 2
    assert len(judge.call_args.args[0]) == 3
    assert set(result) == {"instagram", "linkedin"}
    assert all(call.kwargs["prompt"] and call.kwargs["negative_prompt"] for call in scene.call_args_list)
    generate.assert_not_called()


def test_product_cutout_failure_never_substitutes_text_to_image(pipeline, monkeypatch):
    _, generate, compose, judge = pipeline
    monkeypatch.setattr(settings, "image_candidates", 3)
    monkeypatch.setattr(product_scene, "product_cutout", Mock(side_effect=bedrock_image.ImageProviderError("PRODUCT_NOT_FOUND", "Use a clear product shot")))
    scene = Mock()
    monkeypatch.setattr(product_scene, "render_product_scene", scene)
    with pytest.raises(bedrock_image.ImageProviderError) as failure:
        creative.render_creative(topic="Our speaker", style=None, spec=CreativeSpec(), brand={}, product_image=b"owned-photo")
    assert failure.value.code == "PRODUCT_NOT_FOUND"
    generate.assert_not_called()
    compose.assert_not_called()
    judge.assert_not_called()
    scene.assert_not_called()


def test_invalid_export_is_rejected_after_valid_base(pipeline):
    _, _, compose, _ = pipeline
    compose.return_value = _png(color=(0, 0, 0))
    with pytest.raises(HTTPException) as failure:
        creative.render_creative(topic="Bakery", style=None, spec=CreativeSpec(), brand={})
    assert failure.value.status_code == 502
    assert failure.value.detail["stage"] == "export"


def test_creative_set_preserves_specific_direction_before_plan_context(creative_sets):
    _, _, payload, renderer, calls, *_ = creative_sets
    request = payload.model_copy(update={"topic": "Show a baker kneading dough beside the oven", "brief": "Grand opening of our bakery", "caption": "Visit us this weekend"})
    assert _generate(creative_sets, request).status == "completed"
    assert all(call["topic"].startswith(request.topic) and request.brief in call["topic"] for call in calls)
    assert renderer.call_args.args[3].caption == request.caption


def test_create_without_compiled_override_logs_warning(monkeypatch, caplog):
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    transport = Mock(return_value=_png())
    monkeypatch.setattr(image_generator, "generate_text_to_image", transport)
    image_generator.generate_post_image(topic="Baker shaping dough")
    assert "create without prompt_override" in caplog.text
    assert transport.call_args.kwargs["prompt"].startswith("Baker shaping dough")


def test_edit_stays_thin_img2img_and_never_uses_compiled_create_prompt(monkeypatch):
    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    source = _png()
    variation = Mock(return_value=source)
    create = Mock(side_effect=AssertionError("Create must not run for edit"))
    monkeypatch.setattr(image_generator, "generate_image_variation", variation)
    monkeypatch.setattr(image_generator, "generate_text_to_image", create)
    download = Mock(return_value=source)
    monkeypatch.setattr(image_generator, "_download_source_image", download)
    result = image_generator.generate_post_image_from_url(topic="Make the lighting warmer", mode="edit", source_image_url="https://cdn.test/owned.png")
    assert result["imageB64"] == source
    download.assert_called_once()
    assert variation.call_args.kwargs["source_image_bytes"] == source
    assert "Make the lighting warmer" in variation.call_args.kwargs["prompt"]
    create.assert_not_called()


@pytest.mark.parametrize("fmt,platform,size", [
    ("post", "instagram", (1080, 1350)), ("post", "facebook", (1080, 1350)),
    ("post", "linkedin", (1200, 1200)), ("post", "x", (1600, 900)),
    ("banner", "linkedin", (1200, 627)), ("banner", "facebook", (1200, 630)),
    ("banner", "youtube", (1280, 720)), ("carousel", "linkedin", (1080, 1080)),
    ("post", "pinterest", (1000, 1500)), ("story", None, (1080, 1920)),
    ("post", "unknown", (1080, 1080)), ("banner", "unknown", (1200, 628)),
    ("carousel", None, (1080, 1350)), ("quote", None, (1080, 1080)),
    ("product", None, (1080, 1080)), ("unknown", None, (1080, 1080)),
])
def test_platform_dimensions_and_stability_ratio(fmt, platform, size):
    assert creative.target_size(fmt, platform) == size
    width, height = map(int, creative.generation_size(*size).split("x"))
    assert max(width, height) == 1280
    assert width % 16 == height % 16 == 0
    body = bedrock_image._stability_text_to_image_body(prompt="A specific subject", width=width, height=height)
    assert body["aspect_ratio"] in bedrock_image._STABILITY_RATIOS


def test_default_model_remains_stable_image_ultra():
    assert bedrock_image.DEFAULT_IMAGE_MODEL_ID == "stability.stable-image-ultra-v1:1"


def test_nested_progress_reaches_parent_and_restores_context():
    outer, inner = Mock(), Mock()
    with image_progress(outer):
        report_image_stage("concept")
        with image_progress(inner):
            report_image_stage("generate")
            report_image_stage("save")
        report_image_stage("format")
    report_image_stage("save")
    assert [call.args[0] for call in outer.call_args_list] == ["concept", "generate", "save", "format"]
    assert [call.args[0] for call in inner.call_args_list] == ["generate", "save"]


def test_nested_progress_does_not_swallow_parent_claim_loss():
    outer = Mock(side_effect=HTTPException(409, "Image claim lost"))
    inner = Mock()
    with pytest.raises(HTTPException):
        with image_progress(outer):
            with image_progress(inner):
                report_image_stage("generate")
    inner.assert_not_called()
    report_image_stage("save")
    outer.assert_called_once()


def test_product_not_found_is_safe_422_from_brand_service(pipeline, db, monkeypatch):
    from app.social.service import SocialMediaService

    service = SocialMediaService(db)
    monkeypatch.setattr(service, "_creative_context", lambda *args: {"product_image": b"owned-photo"})
    monkeypatch.setattr(product_scene, "product_cutout", Mock(side_effect=bedrock_image.ImageProviderError("PRODUCT_NOT_FOUND", "Use a clear product shot")))
    with pytest.raises(HTTPException) as failure:
        service.render_brand_creative({"id": "workspace"}, "Our real product", None, CreativeSpec(include_logo=False, use_brand=False))
    assert failure.value.status_code == 422
    assert failure.value.detail["code"] == "PRODUCT_NOT_FOUND"
    assert failure.value.detail["stage"] == "product"
    pipeline[1].assert_not_called()


def test_topic_only_http_create_uses_full_pipeline(client, fake_storage, pipeline, monkeypatch):
    monkeypatch.setattr("app.social.limits.enforce_ai_image_limit", lambda *args: None)
    registered = client.post(f"{settings.api_v1_prefix}/auth/register", json={"email": "unified@example.com", "password": "s3cret-pass"}).json()
    workspace_id = registered["workspace"]["id"]
    response = client.post(f"{settings.api_v1_prefix}/workspaces/{workspace_id}/social/generate-image",
                           headers={"Authorization": f"Bearer {registered['access_token']}"},
                           json={"topic": "Baker kneading dough beside a stone oven"})
    assert response.status_code == 200, response.text
    assert (response.json()["width"], response.json()["height"]) == (1080, 1080)
    pipeline[0].assert_called_once()
    pipeline[2].assert_called_once()
    assert pipeline[1].call_args.kwargs["prompt_override"].startswith("Baker kneading dough")
    assert pipeline[1].call_args.kwargs["negative_prompt"]
    assert fake_storage.objects