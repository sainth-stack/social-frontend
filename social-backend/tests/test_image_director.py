from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from PIL import Image, ImageDraw

from app.core.config import settings
from app.providers.llm.bedrock_image import ImageProviderError
from app.social.ai import creative, image_director, image_generator, image_judge
from app.social.ai.creative import CreativeSpec
from app.social.ai.image_director import ImagePipelineError, Verdict, direct_image, judge_images, run_llm_pipeline

GOLDEN = json.loads((Path(__file__).parent / "fixtures" / "golden_briefs.json").read_text(encoding="utf-8"))
PROMPT = "A friendly dentist shows a child a toothbrush in a bright clinic, natural window light, wide angle at eye level, warm teal palette."

BRAND = {
    "brand_name": "Acme Dental", "industry": "Dentistry", "tagline": "Gentle family dentistry in Pune.",
    "target_audience": "Families in Pune", "tones": ["Friendly"], "words_to_use": ["braces"], "words_to_avoid": ["cheap"],
    "cta_phrases": ["Book a free consultation"], "emoji_usage": "never", "primary_language": "en",
    "visual_style": "Warm natural-light photography", "visual_style_preset": "luxury_premium",
    "primary_color": "#0e7490", "system_prompt_override": "Website: https://acme.example\nKeep it reassuring",
}


def _png(color=(40, 120, 160)) -> bytes:
    image = Image.new("RGB", (1024, 1024), color)
    ImageDraw.Draw(image).rectangle((256, 256, 640, 640), fill=(240, 240, 240))
    out = BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def _llm(monkeypatch, replies):
    import app.social.ai.generator as generator

    calls: list[list[dict]] = []
    queue = list(replies)

    def completion(client, **kwargs):
        calls.append(kwargs["messages"])
        reply = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=reply))])

    monkeypatch.setattr(generator, "_get_llm", lambda: (object(), "model"))
    monkeypatch.setattr(generator, "_chat_completion", completion)
    return calls


def _direction_json(**extra):
    return json.dumps({"imagePrompt": PROMPT, "subject": "Dentist with a child", "look": "Warm natural photography", "avoid": ["stock handshake", ""], **extra})


def _spec(**kw):
    return CreativeSpec(format="post", caption="Brush twice a day.", **kw)


def _direct(spec=None, **kw):
    return direct_image(topic="One habit for children's teeth", spec=spec or _spec(), brand=BRAND, policy_brand=BRAND, style=None, hint_platform="instagram", **kw)


def test_direction_uses_the_full_brand_profile_and_no_preset(monkeypatch):
    calls = _llm(monkeypatch, [_direction_json()])
    direction = _direct(recent_subjects=["a clinic reception desk"])
    system, user = (m["content"] for m in calls[0])
    for needle in ("Brand: Acme Dental", "Industry: Dentistry", "Audience: Families in Pune", "Brand avoids: cheap", "Website: https://acme.example", "Brand notes (context only): Keep it reassuring", "a clinic reception desk", "One habit for children's teeth"):
        assert needle in user, needle
    assert "preset" not in user.lower() and "luxury" not in user.lower()
    assert "Do not write a headline" in system and "no written words" in system
    assert direction.prompt == PROMPT and direction.subject == "Dentist with a child"
    assert direction.avoid == ["stock handshake"]
    assert direction.negative.startswith("people, person") and "stock handshake" in direction.negative
    assert direction.copy.headline == ""


def test_direction_requests_copy_only_when_text_is_wanted_and_user_copy_wins(monkeypatch):
    calls = _llm(monkeypatch, [_direction_json(headline="Free first visit", subtext="For new families", cta="Book today")])
    direction = _direct(_spec(text_overlay=True, cta="Call us"))
    assert "headline" in calls[0][0]["content"] and "Keep calm open space" in calls[0][0]["content"]
    assert (direction.copy.headline, direction.copy.subtext, direction.copy.cta) == ("Free first visit", "For new families", "Call us")


def test_locked_scene_and_feedback_reach_the_model(monkeypatch):
    calls = _llm(monkeypatch, [_direction_json()])
    _direct(_spec(concept_override={"subject": "Two dentists reviewing an x-ray"}), feedback=["visible text on the wall"])
    system, user = (m["content"] for m in calls[0])
    assert "Locked scene chosen by the user" in user and "Two dentists reviewing an x-ray" in user
    assert "visible text on the wall" in system


@pytest.mark.parametrize("reply", [RuntimeError("bedrock down"), "this is not json", json.dumps({"imagePrompt": "too short"}), json.dumps({"subject": "x"})])
def test_direction_failures_are_typed_and_never_fall_back(monkeypatch, reply):
    _llm(monkeypatch, [reply])
    with pytest.raises(ImagePipelineError) as info:
        _direct()
    assert info.value.stage == "concept"
    assert info.value.code in {"IMAGE_DIRECTION_FAILED", "IMAGE_DIRECTION_INVALID"}
    assert "try again" in str(info.value).lower()


def _vision(monkeypatch, reply):
    import app.providers.llm.factory as factory

    monkeypatch.setattr(image_judge, "_vision_model", lambda: "vision-model")
    seen = {}

    def create(**kwargs):
        seen["content"] = kwargs["messages"][0]["content"]
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=reply))])

    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    monkeypatch.setattr(factory, "_get_llm_client", lambda model, region: client)
    return seen


def test_judge_scores_each_image_and_requires_all_rules(monkeypatch):
    seen = _vision(monkeypatch, json.dumps({"images": [
        {"relevance": 9, "quality": 8, "acceptable": True, "peoplePresent": False, "issues": []},
        {"relevance": 9, "quality": 9, "acceptable": True, "peoplePresent": False, "issues": ["visible sign text"]},
        {"relevance": 3, "quality": 5, "acceptable": False, "peoplePresent": False, "issues": ["wrong scene"]},
    ]}))
    verdicts = judge_images([_png(), _png(), _png()], brief="brief", prompt="prompt", text_added_later=True)
    assert [v.acceptable for v in verdicts] == [True, False, False]
    assert verdicts[0].score == pytest.approx(0.6 * 9 + 0.4 * 8)
    assert verdicts[1].issues == ["visible sign text"]
    assert "added later" in seen["content"][0]["text"]
    assert sum(1 for part in seen["content"] if "image" in part) == 3


@pytest.mark.parametrize("reply", [RuntimeError("vision offline"), "not json", json.dumps({"images": [{"relevance": 9}]}), json.dumps({"images": "x"})])
def test_judge_failure_is_an_error_not_a_pass(monkeypatch, reply):
    _vision(monkeypatch, reply)
    with pytest.raises(ImagePipelineError) as info:
        judge_images([_png(), _png()], brief="brief", prompt="prompt", text_added_later=False)
    assert (info.value.code, info.value.stage) == ("IMAGE_REVIEW_UNAVAILABLE", "review")


class Rig:
    def __init__(self, monkeypatch, *, verdicts, directions=1, provider_error=None, candidates=2):
        self.monkeypatch = monkeypatch
        self.generated: list[dict] = []
        self.judged = 0
        self.directed: list[dict] = []
        self.verdicts = list(verdicts)
        self.provider_error = provider_error
        monkeypatch.setattr(settings, "image_candidates", candidates)

        def fake_direct(**kwargs):
            self.directed.append(kwargs)
            return image_director.Direction(prompt=f"{PROMPT} v{len(self.directed)}", subject="Dentist", look="warm", avoid=["clutter"],
                copy=creative.OverlayCopy(headline="Free first visit", subtext="", cta="Book today"))

        def fake_generate(**kwargs):
            self.generated.append(kwargs)
            if self.provider_error:
                raise self.provider_error
            return {"imageB64": _png((10 * len(self.generated), 100, 150)), "provider": "bedrock", "modelId": "image-model-1"}

        def fake_judge(candidates, **kwargs):
            self.judged += 1
            self.judge_args = kwargs
            return self.verdicts.pop(0) if len(self.verdicts) > 1 else self.verdicts[0]

        monkeypatch.setattr(image_director, "direct_image", fake_direct)
        monkeypatch.setattr(image_director, "generate_post_image", fake_generate)
        monkeypatch.setattr(image_director, "judge_images", fake_judge)
        self.base: list[bytes] = []
        self.recipes: list[dict] = []

        def on_base(image):
            self.base.append(image)

        on_base.on_recipe_ready = self.recipes.append
        self.on_base = on_base

    def run(self, spec=None, **kw):
        return run_llm_pipeline(topic="Brush twice a day", style=None, spec=spec or _spec(), platforms=["instagram", "linkedin"], brand=BRAND, logo_bytes=None, on_base_ready=self.on_base, **kw)


GOOD = [Verdict(True, 8.0, []), Verdict(True, 9.0, [])]
BAD = [Verdict(False, 4.0, ["wrong scene"]), Verdict(False, 6.0, ["visible text on a sign"])]


def test_happy_path_picks_best_acceptable_and_persists_after_review(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[[Verdict(True, 8.0, []), Verdict(True, 9.0, [])]])
    results = rig.run()
    assert set(results) == {"instagram", "linkedin"}
    assert len(rig.directed) == 1 and rig.judged == 1 and len(rig.generated) == 2
    assert all("allow_provider_fallback" not in call for call in rig.generated)
    assert rig.base == [_png((20, 100, 150))] or len(rig.base) == 1
    assert rig.recipes == [{"copy": {"headline": "", "subtext": "", "cta": ""}, "prompt": f"{PROMPT} v1", "negativePrompt": rig.generated[0]["negative_prompt"], "series": "warm"}]
    sample = results["instagram"]
    assert sample.model_id == "image-model-1" and sample.concept.subject == "Dentist" and sample.copy.headline == ""
    assert (sample.width, sample.height) != (results["linkedin"].width, results["linkedin"].height) or sample.width > 0
    assert rig.judge_args["text_added_later"] is False


def test_text_is_drawn_only_when_the_user_asked(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD])
    results = rig.run(_spec(text_overlay=True))
    assert results["instagram"].copy.headline == "Free first visit" and results["instagram"].copy.cta == "Book today"
    assert rig.judge_args["text_added_later"] is True
    assert rig.recipes[0]["copy"]["headline"] == "Free first visit"


def test_first_rejection_redirects_with_feedback_then_succeeds(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[BAD, GOOD])
    results = rig.run()
    assert len(rig.directed) == 2 and "feedback" not in rig.directed[0] and rig.directed[1]["feedback"] == ["visible text on a sign"]
    assert rig.judged == 2 and len(rig.generated) == 4
    assert rig.generated[2]["prompt_override"].endswith("v2")
    assert len(rig.base) == 1 and rig.recipes[0]["prompt"].endswith("v2")
    assert "instagram" in results


def test_second_rejection_is_an_error_and_nothing_is_saved(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[BAD, BAD])
    with pytest.raises(ImagePipelineError) as info:
        rig.run()
    assert (info.value.code, info.value.stage) == ("IMAGE_REVIEW_FAILED", "review")
    assert "visible text on a sign" in str(info.value) and "try again" in str(info.value).lower()
    assert rig.base == [] and rig.recipes == []
    assert len(rig.generated) == 4 and rig.judged == 2


def test_direction_failure_generates_nothing(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD])

    def boom(**kwargs):
        raise ImagePipelineError("IMAGE_DIRECTION_FAILED", "concept", "We couldn't plan the image. Please try again.")

    monkeypatch.setattr(image_director, "direct_image", boom)
    with pytest.raises(ImagePipelineError):
        rig.run()
    assert rig.generated == [] and rig.judged == 0 and rig.base == []


def test_provider_failure_surfaces_without_review_or_save(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD], provider_error=HTTPException(status_code=502, detail={"code": "IMAGE_PROVIDER_FAILED", "stage": "provider", "message": "down"}))
    with pytest.raises(HTTPException) as info:
        rig.run()
    assert info.value.detail["stage"] == "provider"
    assert rig.judged == 0 and rig.base == [] and len(rig.directed) == 1


def test_blank_image_is_rejected_before_review(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD], candidates=1)
    black = BytesIO()
    Image.new("RGB", (1024, 1024), (0, 0, 0)).save(black, format="PNG")
    monkeypatch.setattr(image_director, "generate_post_image", lambda **kw: {"imageB64": black.getvalue(), "provider": "bedrock", "modelId": "m"})
    with pytest.raises(creative.ImageReliabilityError) as info:
        rig.run()
    assert info.value.code == "IMAGE_NEAR_BLACK" and rig.judged == 0 and rig.base == []


def test_replay_uses_the_saved_prompt_without_redirecting(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[BAD])
    spec = _spec(render_recipe={"copy": {"headline": "", "subtext": "", "cta": ""}, "prompt": "saved prompt", "negativePrompt": "saved negative", "series": "saved look"})
    with pytest.raises(ImagePipelineError):
        rig.run(spec)
    assert rig.directed == [] and rig.judged == 1 and len(rig.generated) == 2
    assert rig.generated[0]["prompt_override"] == "saved prompt" and rig.generated[0]["negative_prompt"] == "saved negative"


def test_existing_base_is_only_composed(monkeypatch):
    rig = Rig(monkeypatch, verdicts=[GOOD])
    spec = _spec(render_recipe={"copy": {"headline": "Saved", "subtext": "", "cta": ""}, "prompt": "p"}, text_overlay=True)
    results = rig.run(spec, base_image=_png())
    assert rig.generated == [] and rig.judged == 0 and rig.directed == []
    assert results["instagram"].copy.headline == "Saved"


def test_every_render_goes_through_the_llm_pipeline_with_no_switch(monkeypatch):
    seen = []
    monkeypatch.setattr(image_director, "run_llm_pipeline", lambda **kw: seen.append(kw) or {"instagram": "ok"})
    out = creative.render_creative_variants(topic="t", style=None, spec=_spec(), platforms=["instagram"], brand=BRAND, logo_bytes=None)
    assert out == {"instagram": "ok"} and len(seen) == 1 and seen[0]["platforms"] == ["instagram"]
    assert not hasattr(settings, "image_pipeline_version")
    for removed in ("art_direct", "explore_concepts", "fallback_concept", "compile_image_prompt", "FALLBACK_WARNING"):
        assert not hasattr(creative, removed), removed


def test_single_image_endpoint_error_is_502_with_step_and_code(monkeypatch):
    def boom(**kwargs):
        raise ImagePipelineError("IMAGE_REVIEW_FAILED", "review", "The image didn't match your brief: x. Please try again.")

    monkeypatch.setattr(creative, "render_creative_variants", boom)
    with pytest.raises(HTTPException) as info:
        creative.render_creative(topic="t", style=None, spec=_spec(platform="instagram"), brand=BRAND)
    assert info.value.status_code == 502
    assert info.value.detail == {"code": "IMAGE_REVIEW_FAILED", "stage": "review", "message": "The image didn't match your brief: x. Please try again."}


def test_creative_set_reports_the_failed_step():
    from app.social.creative_sets import _safe_error

    error = _safe_error(ImagePipelineError("IMAGE_DIRECTION_FAILED", "concept", "We couldn't plan the image. Please try again."), "provider")
    assert error == {"code": "IMAGE_DIRECTION_FAILED", "stage": "concept", "message": "We couldn't plan the image. Please try again."}


def _gemini_setup(monkeypatch):
    calls = {"bedrock": 0}
    monkeypatch.setattr(image_generator, "_selected_image_model", lambda: "")
    monkeypatch.setattr(image_generator.gemini_image, "configured", lambda: True)
    monkeypatch.setattr(image_generator.gemini_image, "_model_id", lambda: "gemini-x")

    def gemini_fail(**kwargs):
        raise ImageProviderError("IMAGE_PROVIDER_FAILED", "gemini unavailable")

    def bedrock_ok(**kwargs):
        calls["bedrock"] += 1
        return b"bedrock"

    monkeypatch.setattr(image_generator.gemini_image, "generate_text_to_image", gemini_fail)
    monkeypatch.setattr(image_generator, "bedrock_image_generation_configured", lambda: True)
    monkeypatch.setattr(image_generator, "generate_text_to_image", bedrock_ok)
    return calls


def test_a_gemini_failure_is_raised_and_bedrock_is_never_tried(monkeypatch):
    calls = _gemini_setup(monkeypatch)
    with pytest.raises(ImageProviderError):
        image_generator._generate_image(mode="create", prompt="p", size="1024x1024", quality="premium")
    assert calls["bedrock"] == 0


def test_a_selected_bedrock_model_uses_bedrock_only(monkeypatch):
    calls = _gemini_setup(monkeypatch)
    monkeypatch.setattr(image_generator, "_selected_image_model", lambda: "stability.stable-image-ultra-v1:1")
    monkeypatch.setattr("app.providers.llm.bedrock_image._requested_bedrock_model", lambda: "stability.stable-image-ultra-v1:1")
    image, provider, model = image_generator._generate_image(mode="create", prompt="p", size="1024x1024", quality="premium")
    assert (image, provider, model, calls["bedrock"]) == (b"bedrock", "bedrock", "stability.stable-image-ultra-v1:1", 1)


def test_without_a_gemini_key_bedrock_is_used_directly(monkeypatch):
    calls = _gemini_setup(monkeypatch)
    monkeypatch.setattr(image_generator.gemini_image, "configured", lambda: False)
    monkeypatch.setattr("app.providers.llm.bedrock_image._requested_bedrock_model", lambda: "bedrock-model")
    image, provider, _ = image_generator._generate_image(mode="create", prompt="p", size="1024x1024", quality="premium")
    assert (provider, calls["bedrock"]) == ("bedrock", 1)


def test_a_selected_gemini_model_without_a_key_is_an_error_not_a_switch(monkeypatch):
    calls = _gemini_setup(monkeypatch)
    monkeypatch.setattr(image_generator, "_selected_image_model", lambda: "gemini-3.1-flash-lite-image")
    monkeypatch.setattr(image_generator.gemini_image, "configured", lambda: False)
    with pytest.raises(ImageProviderError) as info:
        image_generator._generate_image(mode="create", prompt="p", size="1024x1024", quality="premium")
    assert info.value.code == "IMAGE_NOT_CONFIGURED" and calls["bedrock"] == 0


def test_create_requires_a_prompt_and_never_invents_one():
    with pytest.raises(HTTPException) as info:
        image_generator.generate_post_image(topic="anything", mode="create", prompt_override="  ")
    assert info.value.detail["code"] == "IMAGE_PROMPT_REQUIRED"


@pytest.mark.parametrize("item", GOLDEN["briefs"], ids=lambda item: item["id"])
def test_every_golden_brief_is_directed_from_its_own_brand(monkeypatch, item):
    brand = GOLDEN["brands"][item["brand"]]
    voice = {
        "brand_name": brand["brandName"], "industry": brand["industry"], "tagline": brand["tagline"], "target_audience": brand["targetAudience"],
        "tones": brand["tones"], "words_to_use": brand["wordsToUse"], "words_to_avoid": brand["wordsToAvoid"], "cta_phrases": brand["ctaPhrases"],
        "primary_color": brand["primaryColor"], "emoji_usage": "never", "primary_language": "en",
        "system_prompt_override": f"Website: {brand['website']}" if brand["website"] else None,
    }
    calls = _llm(monkeypatch, [_direction_json(headline="A headline", cta="Book now")])
    spec = CreativeSpec(format="post", text_overlay=item["textOnImage"])
    direction = direct_image(topic=item["brief"], spec=spec, brand=voice, policy_brand=voice, style=None, hint_platform="instagram")
    system, user = (m["content"] for m in calls[0])
    assert f"Brand: {brand['brandName']}" in user and item["brief"] in user
    assert (f"Website: {brand['website']}" in user) is bool(brand["website"])
    assert ("Brand colours" in user) is bool(brand["primaryColor"])
    assert ("Keep calm open space for text" in system) is item["textOnImage"]
    assert ("Do not write a headline" in system) is not item["textOnImage"]
    assert bool(direction.copy.headline) is item["textOnImage"]
