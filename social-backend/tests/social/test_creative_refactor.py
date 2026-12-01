from __future__ import annotations

import json
import re
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import Mock, call

import pytest
from PIL import Image, ImageDraw

from app.core.config import settings
from app.social.ai import creative
from app.social.ai.compositor import OverlayCopy
from app.social.ai.creative import (
    CreativeSpec,
    FALLBACK_WARNING,
    VisualConcept,
    _banner_scene_prompt,
    art_direct,
    build_negative_prompt,
    clean_request,
    compile_image_prompt,
    explore_concepts,
    fallback_concept,
    generation_size,
    render_creative_variants,
    split_negations,
    target_size,
)


def _png(size=(64, 64), color=(40, 90, 160)) -> bytes:
    out = BytesIO()
    image = Image.new("RGB", size, color)
    ImageDraw.Draw(image).rectangle((8, 8, 24, 24), fill=(60, 120, 180))
    image.save(out, format="PNG")
    return out.getvalue()


def _long_subject() -> str:
    filler = (
        "A navigator studies a brass compass beside a chess board under a glowing lightbulb, "
        "mapping routes across paper charts without a laptop in the frame, "
    )
    return (filler * 12).strip()[:700]


@pytest.fixture
def render_pipeline(monkeypatch):
    generate = Mock(return_value={"imageB64": _png(), "provider": "test", "modelId": "img-model"})
    compose = Mock(return_value=_png())
    judge = Mock(return_value=0)
    monkeypatch.setattr(creative, "generate_post_image", generate)
    monkeypatch.setattr(creative, "compose_creative", compose)
    monkeypatch.setattr(creative, "pick_best_image", judge)
    return generate, compose, judge


@pytest.fixture
def llm_completion(monkeypatch):
    from app.social.ai import generator

    completion = Mock()
    monkeypatch.setattr(generator, "_get_llm", lambda: (object(), "test-model"))
    monkeypatch.setattr(generator, "_chat_completion", completion)
    return completion


def _concept_payload(subject: str, **extra) -> dict:
    payload = {
        "conceptType": "people",
        "subject": subject,
        "setting": "conference room",
        "medium": "editorial photography",
        "composition": "wide",
        "lighting": "soft window light",
        "palette": "neutral",
        "mood": "focused",
        "avoid": [],
        "sceneFromBrief": extra.get("sceneFromBrief", False),
    }
    payload.update(extra)
    return payload


# --- Scene is never altered ---


def test_override_scene_used_verbatim(render_pipeline, llm_completion, monkeypatch):
    subject = _long_subject()
    assert "compass" in subject and "chess" in subject and "lightbulb" in subject
    assert "without a laptop" in subject
    generate, _, _ = render_pipeline
    scene_calls = []

    def track_art_direct(*args, **kwargs):
        scene_calls.append(kwargs)
        raise AssertionError("scene art direction should not run")

    monkeypatch.setattr(creative, "art_direct", track_art_direct)
    spec = CreativeSpec(
        platform="linkedin",
        concept_override=_concept_payload(subject, sceneFromBrief=True),
        visual_treatment="campaign_hero",
        text_overlay=False,
    )
    render_creative_variants(
        topic="ignored when override present",
        style=None,
        spec=spec,
        platforms=["linkedin"],
        brand={"brand_name": "EarnedVoice", "industry": "SaaS"},
        logo_bytes=None,
    )
    prompt = generate.call_args.kwargs["prompt_override"]
    assert subject in prompt
    assert "without a laptop" in prompt
    assert len(subject) > 500
    assert scene_calls == []


def test_override_people_scene_not_discarded(render_pipeline, monkeypatch):
    subject = "two professionals collaborating at a conference table"
    monkeypatch.setattr(
        creative,
        "art_direct",
        Mock(side_effect=AssertionError("should not replace override")),
    )
    spec = CreativeSpec(concept_override=_concept_payload(subject), text_overlay=False)
    result = render_creative_variants(
        topic=subject,
        style=None,
        spec=spec,
        platforms=["linkedin"],
        brand={"brand_name": "EarnedVoice", "industry": "SaaS software platform"},
        logo_bytes=None,
    )["linkedin"]
    assert result.concept is not None
    assert result.concept.subject == subject
    assert result.concept.source == "user"


def test_no_people_negative_injected(render_pipeline, monkeypatch):
    subject = "two professionals collaborating at a conference table"
    monkeypatch.setattr(creative, "art_direct", Mock(side_effect=AssertionError("no scene call")))
    generate, _, _ = render_pipeline
    spec = CreativeSpec(concept_override=_concept_payload(subject))
    render_creative_variants(
        topic=subject,
        style=None,
        spec=spec,
        platforms=["linkedin"],
        brand={"industry": "SaaS software platform"},
        logo_bytes=None,
    )
    neg = generate.call_args.kwargs.get("negative_prompt") or ""
    assert "people, faces, human figures, founders" not in neg


def test_long_brief_scene_preserved(llm_completion):
    subject = ("Two colleagues review analytics printouts beside a window " * 18)[:600]
    llm_completion.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(
                    content=json.dumps(_concept_payload(subject, sceneFromBrief=True))
                )
            )
        ]
    )
    concept, _ = art_direct(subject, CreativeSpec(style_preset="clean_professional"), {}, None)
    assert concept.scene_from_brief is True
    prompt = compile_image_prompt(concept, CreativeSpec(style_preset="clean_professional"), {}, None)
    banner = _banner_scene_prompt(
        concept, CreativeSpec(visual_treatment="campaign_hero", text_overlay=True, style_preset="clean_professional"), {}
    )
    assert subject in prompt
    assert subject in banner


# --- LLM decides ---


def test_art_direct_prompt_has_no_hardcoded_scenes(llm_completion):
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload("A scene"))))]
    )
    art_direct(
        "Launch day at the bakery",
        CreativeSpec(style_preset="clean_professional", text_overlay=True),
        {"brand_name": "Crumb", "industry": "Bakery"},
        None,
    )
    system = llm_completion.call_args.kwargs["messages"][0]["content"]
    banned = (
        "hero_device",
        "analytics_workspace",
        "people_collab",
        "person at a desk",
        "PEOPLE RULE",
        "dark stage",
        "laptop at a three-quarter angle",
    )
    for token in banned:
        assert token not in system
    assert "copy that scene faithfully" in system
    assert "SELECTED VISUAL TEMPLATE" in system


def test_template_does_not_change_subject(llm_completion):
    subject = "Fresh sourdough loaves cooling on racks"
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload(subject))))]
    )
    c1, _ = art_direct("bakery", CreativeSpec(style_preset="clean_professional"), {}, None)
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload(subject))))]
    )
    c2, _ = art_direct("bakery", CreativeSpec(style_preset="community_story"), {}, None)
    assert c1.subject == c2.subject == subject
    p1 = llm_completion.call_args_list[-2].kwargs["messages"][0]["content"]
    p2 = llm_completion.call_args_list[-1].kwargs["messages"][0]["content"]
    assert "clean professional" in p1.lower()
    assert "people" in p2.lower() and "community" in p2.lower()


def test_explore_concepts_no_person_swap(llm_completion):
    subjects = [
        "A founder speaking into a microphone on a small stage",
        "Close-up of server rack LEDs in a dim data hall",
        "Two professionals collaborating at a conference table",
    ]
    concepts = [
        {**_concept_payload(s), "title": f"Idea {i}"}
        for i, s in enumerate(subjects, 1)
    ]
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps({"concepts": concepts})))]
    )
    out = explore_concepts(
        "SaaS hiring update",
        CreativeSpec(platform="linkedin"),
        {"industry": "SaaS software platform"},
        None,
    )
    returned = [item["subject"] for item in out]
    assert returned == subjects


# --- Fallback ---


def test_fallback_is_brief_only(llm_completion, render_pipeline, monkeypatch):
    from app.social.ai import generator

    llm_completion.side_effect = RuntimeError("llm down")
    topic = "Handmade ceramic mugs on a studio shelf"
    result = render_creative_variants(
        topic=topic,
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )["linkedin"]
    assert result.concept.source == "fallback"
    assert topic in result.concept.subject
    assert FALLBACK_WARNING in result.warnings
    assert "founder at a sunlit" not in result.concept.subject.lower()
    assert llm_completion.call_count >= 2


def test_fallback_empty_brief_uses_caption(render_pipeline, llm_completion, monkeypatch):
    from app.social.ai import generator

    llm_completion.side_effect = RuntimeError("llm down")
    caption = "Sourdough boules on opening day"
    concept = fallback_concept("", CreativeSpec(caption=caption), {})
    assert caption in concept.subject


# --- Prompt hygiene ---


def test_clean_request_and_brief_core():
    from app.social.ai.creative import _brief_core

    raw = (
        "Brief: Two chefs plating pasta\n"
        "Tone: Warm\nTarget audience: diners\n"
        "#openingnight #pasta"
    )
    core = _brief_core(raw)
    assert "Two chefs plating pasta" in core
    assert "Tone:" not in core
    assert "Target audience" not in core
    assert "sourdough openings" in clean_request("Generate a post on sourdough openings")


def test_negative_prompt_contains_technical_negatives():
    concept = VisualConcept(concept_type="people", subject="Runner at dawn", avoid=["crowd"])
    photo = build_negative_prompt(concept)
    assert "text" in photo.lower()
    assert "watermark" in photo.lower()
    assert "malformed hands" in photo.lower()
    assert "crowd" in photo
    illustrated = build_negative_prompt(
        VisualConcept(concept_type="abstract", subject="Icons", medium="flat vector illustration"),
        "flat vector illustration",
    )
    assert "photorealistic" in illustrated.lower() or "cartoon" not in illustrated


def test_split_negations():
    kept, dropped = split_negations("warm light, no clutter, without text")
    assert "warm light" in kept
    assert "clutter" in dropped
    assert "text" in dropped


# --- Vision review retry ---


def test_scene_qa_off_by_default(render_pipeline, monkeypatch):
    review = Mock(return_value=["issue"])
    monkeypatch.setattr(creative, "review_image_against_brief", review)
    monkeypatch.setattr(settings, "image_scene_qa", False)
    generate, _, _ = render_pipeline
    art = Mock(
        return_value=(
            VisualConcept(subject="Desk with notebook", source="llm"),
            OverlayCopy(),
        )
    )
    monkeypatch.setattr(creative, "art_direct", art)
    render_creative_variants(
        topic="Notebook on a desk",
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )
    review.assert_not_called()
    assert generate.call_count == 1
    assert art.call_count == 1


def test_scene_qa_retry_improves(render_pipeline, monkeypatch, llm_completion):
    monkeypatch.setattr(settings, "image_scene_qa", True)
    review = Mock(side_effect=[["wrong count", "generic stock"], []])
    monkeypatch.setattr(creative, "review_image_against_brief", review)
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload("Scene A"))))]
    )
    art = creative.art_direct
    calls = []

    def wrapped(*args, **kwargs):
        calls.append(kwargs.get("qa_feedback"))
        return art(*args, **kwargs)

    monkeypatch.setattr(creative, "art_direct", wrapped)
    generate, _, _ = render_pipeline
    render_creative_variants(
        topic="Two people at a table",
        style=None,
        spec=CreativeSpec(platform="linkedin", text_overlay=False),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )
    assert review.call_count == 2
    assert generate.call_count == 2
    assert calls[1] == ["wrong count", "generic stock"]


def test_scene_qa_retry_not_better(render_pipeline, monkeypatch, llm_completion):
    monkeypatch.setattr(settings, "image_scene_qa", True)
    review = Mock(side_effect=[["one issue"], ["a", "b"]])
    monkeypatch.setattr(creative, "review_image_against_brief", review)
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload("Scene"))))]
    )
    result = render_creative_variants(
        topic="Scene",
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )["linkedin"]
    assert any("Image review:" in w for w in result.warnings)


def test_scene_qa_user_override_no_retry(render_pipeline, monkeypatch):
    monkeypatch.setattr(settings, "image_scene_qa", True)
    review = Mock(return_value=["mismatch"])
    monkeypatch.setattr(creative, "review_image_against_brief", review)
    monkeypatch.setattr(creative, "art_direct", Mock(side_effect=AssertionError("no art_direct")))
    generate, _, _ = render_pipeline
    subject = "Two professionals collaborating"
    result = render_creative_variants(
        topic=subject,
        style=None,
        spec=CreativeSpec(concept_override=_concept_payload(subject)),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )["linkedin"]
    assert generate.call_count == 1
    assert any("Image review:" in w for w in result.warnings)


def test_scene_qa_failure_is_silent(render_pipeline, monkeypatch, llm_completion):
    monkeypatch.setattr(settings, "image_scene_qa", True)
    review = Mock(side_effect=RuntimeError("vision down"))
    monkeypatch.setattr(creative, "review_image_against_brief", review)
    llm_completion.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(_concept_payload("Bakery scene"))))]
    )
    result = render_creative_variants(
        topic="Bakery",
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )["linkedin"]
    assert result.image


# --- Unchanged behaviour ---


def test_ad_one_pass_path_unchanged(monkeypatch):
    from app.social.ai.ad_creative import AdCopy, AdResult

    ads = {
        "linkedin": AdResult(
            image=_png(),
            width=1080,
            height=1080,
            copy=AdCopy(headline="H", subtext="S", cta="C", core_message="core"),
            prompt="ad prompt",
            scene_key="scene_a",
            score=9.0,
        )
    }
    render = Mock(return_value=ads)
    monkeypatch.setattr("app.providers.llm.gemini_image.configured", lambda: True)
    monkeypatch.setattr("app.social.ai.ad_creative.render_ad_variants", render)
    monkeypatch.setattr(creative, "generate_post_image", Mock(side_effect=AssertionError("v1 generate")))
    spec = CreativeSpec(
        platform="linkedin",
        visual_treatment="campaign_hero",
        text_overlay=True,
        auto_copy=True,
        use_brand=True,
        logo_position="top_left",
        format="post",
        art_direction=True,
    )
    out = render_creative_variants(
        topic="EarnedVoice helps teams grow pipeline",
        style=None,
        spec=spec,
        platforms=["linkedin"],
        brand={"brand_name": "EarnedVoice"},
        logo_bytes=_png(),
    )["linkedin"]
    render.assert_called_once()
    assert out.one_pass is True
    assert out.prompt == "ad prompt"


def test_v2_flag_routes_to_pipeline(monkeypatch, render_pipeline):
    from app.social.ai.creative import CreativeResult

    routed = Mock(
        return_value={
            "linkedin": CreativeResult(
                image=_png(), width=1, height=1, copy=OverlayCopy(), prompt="", warnings=[]
            )
        }
    )
    monkeypatch.setattr("app.social.ai.pipeline.run.run_pipeline", routed)
    monkeypatch.setattr(settings, "image_pipeline_version", "v2")
    creative.render_creative_variants(
        topic="Brief",
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
    )
    routed.assert_called_once()
    routed.reset_mock()
    monkeypatch.setattr(settings, "image_pipeline_version", "v2")
    creative.render_creative_variants(
        topic="Brief",
        style=None,
        spec=CreativeSpec(platform="linkedin"),
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
        _force_v1=True,
    )
    routed.assert_not_called()


@pytest.mark.parametrize(
    "fmt,platform,expected",
    [
        ("post", "instagram", (1080, 1350)),
        ("post", "linkedin", (1200, 1200)),
        ("banner", "linkedin", (1200, 627)),
        ("story", None, (1080, 1920)),
        ("carousel", "instagram", (1080, 1350)),
        ("product", "pinterest", (1000, 1500)),
    ],
)
def test_sizes_and_formats(fmt, platform, expected):
    assert target_size(fmt, platform) == expected
    w, h = expected
    gen = generation_size(w, h)
    gw, gh = (int(v) for v in gen.split("x"))
    assert gw % 16 == 0 and gh % 16 == 0


def test_render_recipe_replay(render_pipeline, monkeypatch):
    art = Mock(side_effect=AssertionError("art_direct should not run"))
    monkeypatch.setattr(creative, "art_direct", art)
    prompt = "Locked recipe prompt with full scene details"
    spec = CreativeSpec(
        platform="linkedin",
        render_recipe={
            "copy": {"headline": "Hi", "subtext": "", "cta": ""},
            "prompt": prompt,
            "negativePrompt": "text",
        },
    )
    result = render_creative_variants(
        topic="ignored",
        style=None,
        spec=spec,
        platforms=["linkedin"],
        brand={},
        logo_bytes=None,
        base_image=_png(),
    )["linkedin"]
    assert result.prompt == prompt
    art.assert_not_called()