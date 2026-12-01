from __future__ import annotations

import base64
import json
import re
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from PIL import Image, ImageDraw

from app.core.config import settings
from app.social.ai.compositor import OverlayCopy, compose_creative
from app.social.ai.creative import (
    CreativeSpec,
    VisualConcept,
    _banner_scene_prompt,
    art_direct,
    build_negative_prompt,
    build_visual_prompt,
    compile_image_prompt,
    fallback_concept,
    generation_size,
    render_creative,
    target_size,
)

API = settings.api_v1_prefix


def _png(size=(1024, 1024), color=(40, 90, 160), mode="RGB") -> bytes:
    out = BytesIO()
    image = Image.new(mode, size, color)
    if color == (40, 90, 160):
        ImageDraw.Draw(image).rectangle((size[0] // 4, size[1] // 4, size[0] // 2, size[1] // 2), fill=(60, 120, 180))
    image.save(out, format="PNG")
    return out.getvalue()


def test_campaign_hero_post_uses_full_bleed_overlay(monkeypatch):
    """campaign_hero posts use full-bleed layout: photo fills the whole frame,
    logo + copy are composited on top via dark gradient scrim (no white panel)."""
    from app.social.ai import creative

    captured: dict = {}

    def fake_compose(*args, **kwargs):
        captured.update(kwargs)
        return _png()

    monkeypatch.setattr(creative, "compose_creative", fake_compose)
    monkeypatch.setattr(creative, "generate_post_image", Mock(return_value={"imageB64": _png()}))
    monkeypatch.setattr(
        creative,
        "art_direct",
        Mock(return_value=(
            VisualConcept(concept_type="place", subject="Laptop on a sunlit desk"),
            OverlayCopy(headline="Turn your expertise into influence", subtext="Create credible content", cta="Book Demo"),
        )),
    )
    creative.render_creative(
        topic="EarnedVoice desk",
        style=None,
        spec=CreativeSpec(text_overlay=True, visual_treatment="campaign_hero", auto_copy=True, platform="linkedin"),
        brand={"brand_name": "EarnedVoice", "primary_color": "#1e1b4b", "accent_color": "#7c3aed"},
    )
    # Full-bleed: layout must be "post" (not split_banner — no white panel)
    assert captured["layout"] == "post"
    # Copy is still passed so compositor overlays it on the photo
    assert captured["copy"].cta == "Book Demo"
    assert captured["copy"].headline.lower().startswith("turn your expertise")


def test_light_campaign_overlay_keeps_dark_headline_on_the_left():
    artwork = Image.new("RGB", (1200, 1200), (180, 160, 130))
    ImageDraw.Draw(artwork).rectangle((700, 400, 1100, 900), fill=(40, 40, 50))
    buf = BytesIO()
    artwork.save(buf, format="PNG")
    data = compose_creative(
        buf.getvalue(),
        width=1200,
        height=1200,
        layout="banner",
        copy=OverlayCopy(headline="Turn Your Expertise Into Influence", subtext="Create credible content", cta="Book Demo"),
        primary_color="#1e1b4b",
        accent_color="#7c3aed",
        theme="light",
        logo_position="top-left",
    )
    img = Image.open(BytesIO(data)).convert("RGB")
    left = img.getpixel((80, 600))
    assert left[0] > 200 and left[1] > 200 and left[2] > 200
    assert any(pixel[2] > pixel[0] + 20 for x in range(40, 400, 8) for y in range(500, 900, 8) for pixel in [img.getpixel((x, y))])


@pytest.mark.parametrize("fmt", ["post", "banner", "story", "carousel", "quote", "product"])
def test_compose_creative_exact_size(fmt):
    width, height = target_size(fmt, "linkedin")
    data = compose_creative(
        _png((1280, 720)),
        width=width,
        height=height,
        layout=fmt,
        copy=OverlayCopy(headline="Grow faster with smarter social", subtext="Plan, create and publish in one place", cta="Start free"),
        logo_bytes=_png((400, 120), (255, 0, 0, 255), "RGBA"),
        logo_position="bottom-right",
        primary_color="#1e3a8a",
        accent_color="#facc15",
        slide_label="2/5" if fmt == "carousel" else None,
    )
    img = Image.open(BytesIO(data))
    assert img.format == "JPEG"
    assert img.size == (width, height)


def test_target_and_generation_sizes():
    assert target_size("post", "instagram") == (1080, 1350)
    assert target_size("banner", "linkedin") == (1200, 627)
    assert target_size("story", None) == (1080, 1920)
    w, h = (int(v) for v in generation_size(1080, 1920).split("x"))
    assert w % 16 == 0 and h % 16 == 0 and max(w, h) == 1280


@pytest.fixture
def art_direction_response(monkeypatch):
    from app.social.ai import generator

    message = SimpleNamespace(content=json.dumps({
        "conceptType": "place",
        "subject": "A gardener tending seedlings in warm morning light.",
        "setting": "community garden beds",
        "medium": "editorial photography",
        "composition": "wide shot",
        "lighting": "warm morning light",
        "palette": "greens",
        "mood": "hopeful",
        "avoid": ["mature trees"],
        "sceneFromBrief": False,
        "headline": "Generated headline",
        "subtext": "Generated supporting line",
        "cta": "Learn more",
    }))
    completion = Mock(return_value=SimpleNamespace(choices=[SimpleNamespace(message=message)]))
    monkeypatch.setattr(generator, "_get_llm", lambda: (object(), "test-text-model"))
    monkeypatch.setattr(generator, "_chat_completion", completion)
    return completion


def test_art_direct_grounded_in_full_brief_caption_brand_and_size(art_direction_response):
    topic = "A community garden. " * 35 + "Only show seedlings, no mature trees."
    caption = "Our neighborhood grows together. " * 25 + "Volunteers plant herbs this Saturday."
    spec = CreativeSpec(platform="instagram", caption=caption, text_overlay=True)
    visual, copy = art_direct(topic, spec, {
        "brand_name": "Green Neighbors", "industry": "Community gardening",
        "target_audience": "Local volunteers", "tones": ["Warm"],
        "primary_color": "#0f766e", "accent_color": "#f59e0b",
    }, "watercolor")
    messages = art_direction_response.call_args.kwargs["messages"]
    system, user = [message["content"] for message in messages]
    assert topic in user and caption in user
    assert "Green Neighbors" in user and "Local volunteers" in user and "Warm" in user
    assert "teal" in user and "orange" in user and "watercolor" in user
    assert "1080x1350" in user and "instagram" in user
    assert "4:5 portrait" in system
    assert "primary source for WHO and WHAT" in system and "Do not invent" in system
    assert "Do not invent logos, UI, statistics" in system and "conceptType" in system
    assert "seedlings" in visual.subject and copy.headline == "Generated headline"


def test_art_direct_manual_copy_wins(art_direction_response):
    spec = CreativeSpec(text_overlay=True, headline="Plant with us", subtext="Saturday in the garden", cta="Join us")
    _, copy = art_direct("Community gardening", spec, {}, None)
    assert copy == OverlayCopy(headline=spec.headline, subtext=spec.subtext, cta=spec.cta)


def test_art_direct_no_overlay_copy_when_disabled(art_direction_response):
    spec = CreativeSpec(headline="Hidden manual headline", subtext="Hidden subtext", cta="Hidden CTA")
    _, copy = art_direct("Community gardening", spec, {}, None)
    system, user = [message["content"] for message in art_direction_response.call_args.kwargs["messages"]]
    assert "sceneFromBrief" in system and '"headline"' not in system
    assert "Do not generate headline" in system
    assert "lower third" not in system and "upper two-thirds" not in system
    assert spec.headline not in user and spec.subtext not in user and spec.cta not in user
    assert copy == OverlayCopy()


@pytest.mark.parametrize("platform,fmt,frame", [
    ("instagram", "post", "4:5 portrait"),
    ("linkedin", "post", "1:1 square"),
    ("twitter", "post", "16:9 landscape"),
    ("pinterest", "post", "2:3 portrait"),
    ("instagram", "story", "9:16 portrait"),
    ("linkedin", "carousel", "1:1 square"),
])
def test_visual_prompt_composition_matches_target_without_overlay(platform, fmt, frame):
    spec = CreativeSpec(platform=platform, format=fmt)
    prompt = build_visual_prompt("Garden volunteers", spec, {}, None)
    assert frame.split()[1] in prompt
    assert "lower third" not in prompt and "upper two-thirds" not in prompt
    assert "full-bleed composition with the focal subject inside the central safe area" in prompt
    assert not re.search(r"\d{3,4}x\d{3,4}", prompt)


def test_visual_prompt_reserves_overlay_space_only_when_enabled():
    # campaign_hero with text_overlay: lower third is calm for text overlay
    campaign = build_visual_prompt("Garden volunteers", CreativeSpec(text_overlay=True), {}, None)
    assert "lower third" in campaign
    assert "upper two-thirds" in campaign
    # non-campaign_hero minimal treatment: different placement (open lower third)
    minimal = build_visual_prompt(
        "Garden volunteers", CreativeSpec(text_overlay=True, visual_treatment="minimal"), {}, None
    )
    assert "calm open space in the lower third" in minimal


@pytest.mark.parametrize("platform", ["linkedin", "instagram", "facebook", None])
def test_visual_prompt_is_subject_first_short_and_channel_aware(platform):
    prompt = build_visual_prompt("Founder explains customer onboarding", CreativeSpec(platform=platform, visual_treatment="minimal"), {}, None)
    assert prompt.startswith("Founder explains customer onboarding")
    assert "premium, specific and purposeful" in prompt
    assert "Plain unbranded surfaces" in prompt
    subject_direction = prompt.split(". Selected visual template:")[0]
    assert not re.search(r"\b(?:no|not|without|never)\b", subject_direction, re.I)
    assert "restrained" in prompt
    assert len(prompt) < 1200


def test_unrelated_briefs_produce_distinct_subject_first_prompts():
    briefs = {
        "food": "Grand opening of our sourdough bakery on Elm Street this Saturday with free tastings",
        "educational": "How to file GST returns on time: a 3 step checklist for freelancers",
        "product": "Introducing our new insulated steel water bottle collection",
        "place": "Lakeside villa now open for weekend stays",
    }
    prompts = {}
    for key, brief in briefs.items():
        concept = fallback_concept(brief, CreativeSpec(platform="linkedin"), {})
        assert concept.concept_type == "abstract"
        prompts[key] = compile_image_prompt(concept, CreativeSpec(platform="linkedin"), {}, None)
        assert prompts[key].startswith(brief)
        assert "office" not in prompts[key].lower()
    assert len({p.split(".")[0] for p in prompts.values()}) == len(prompts)
    for kind, prompt in prompts.items():
        assert all(brief not in prompt for other, brief in briefs.items() if other != kind)


def test_studio_and_planner_instruction_noise_is_not_the_image_subject():
    studio = "Grand opening of our sourdough bakery\n\nTone: Friendly. Content type: announcement.\n\nVisual art direction: warm film photo"
    concept = fallback_concept(studio, CreativeSpec(), {})
    assert concept.subject == "Grand opening of our sourdough bakery"
    planner = (
        "Premium linkedin marketing visual for Acme. Campaign context: GST invoicing app for small retailers. "
        "Creative angle: a practical how-to. Approved caption (source of truth, do not render as text): Send GST invoices in seconds. "
        "Retailers save hours each week.. Choose a specific visual concept that supports this caption. "
        "Do not invent product interfaces, customer proof, metrics, offers, or endorsements. "
        "Single strong focal point, no watermarks, no readable text in image."
    )
    concept = fallback_concept(planner, CreativeSpec(), {"industry": "Fintech"})
    assert "GST invoicing app for small retailers" in concept.subject
    assert "Retailers save hours each week" in concept.subject


def test_negative_prompt_follows_medium_style_and_brief():
    concept = VisualConcept(concept_type="people", subject="Runner stretching at dawn", avoid=["knee brace"])
    photo = build_negative_prompt(concept)
    assert "cartoon" in photo and "knee brace" in photo and "text, letters" in photo
    illustrated = build_negative_prompt(concept, "flat vector illustration")
    assert "cartoon" not in illustrated and "photorealistic photo" in illustrated
    assert "floating laptop" not in build_negative_prompt(concept, None)


def test_render_falls_back_to_brief_concept_with_warning(monkeypatch):
    from app.social.ai import creative

    captured: dict = {}

    def fake_generate(**kwargs):
        captured.update(kwargs)
        return {"imageB64": _png()}

    monkeypatch.setattr(creative, "generate_post_image", fake_generate)
    monkeypatch.setattr(creative, "compose_creative", Mock(return_value=_png()))
    monkeypatch.setattr(creative, "art_direct", Mock(side_effect=RuntimeError("off")))
    result = creative.render_creative_variants(
        topic="Grand opening of our sourdough bakery.\n\nTone: Friendly.",
        style=None,
        spec=CreativeSpec(platform="linkedin", visual_treatment="campaign_hero"),
        platforms=["linkedin"],
        brand={"brand_name": "Crumb", "tagline": "Bread worth waking for"},
        logo_bytes=None,
    )["linkedin"]
    prompt = captured["prompt_override"]
    assert prompt.startswith("Grand opening of our sourdough bakery")
    assert "sourdough" in prompt.lower()
    assert "office" not in prompt.lower() and "Tone" not in prompt
    assert "text, letters" in captured["negative_prompt"] and "malformed hands" in captured["negative_prompt"]
    assert result.warnings == [creative.FALLBACK_WARNING] and result.concept.source == "fallback"


def test_art_direction_includes_business_quality_constraints(art_direction_response):
    art_direct("Explain a customer retention lesson", CreativeSpec(platform="linkedin", visual_treatment="minimal"), {}, None)
    system = art_direction_response.call_args.kwargs["messages"][0]["content"]
    assert "Do not invent logos, UI, statistics" in system
    assert "Minimal treatment" in system
    assert "SELECTED VISUAL TEMPLATE" in system


def test_art_direct_parses_concept_and_rejects_non_json(monkeypatch):
    from app.social.ai import generator

    payload = {
        "conceptType": "food", "subject": "**Baker** pulling sourdough loaves from a stone oven 🍞",
        "medium": "editorial food photography", "lighting": "warm dawn window light",
        "avoid": ["burnt crust", "empty shelves", "", "flour cloud", "plastic bags", "mess", "dark", "extra"],
    }
    reply = {"content": json.dumps(payload)}
    monkeypatch.setattr(generator, "_get_llm", lambda: (object(), "m"))
    monkeypatch.setattr(generator, "_chat_completion", lambda *a, **k: SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=reply["content"]))]))
    concept, copy = art_direct("Sourdough bakery opening", CreativeSpec(), {}, None)
    assert concept.concept_type == "food" and concept.subject == "Baker pulling sourdough loaves from a stone oven"
    assert concept.avoid[:2] == ["burnt crust", "empty shelves"] and len(concept.avoid) == 7
    assert copy == OverlayCopy()
    reply["content"] = "Here is a lovely bakery photo idea."
    with pytest.raises(ValueError):
        art_direct("Sourdough bakery opening", CreativeSpec(), {}, None)


@pytest.mark.parametrize("directed", [False, True])
def test_render_prompt_is_compact_and_grounded(monkeypatch, directed):
    from app.social.ai import creative

    topic = "A gardener among seedlings. " * 25 + "Only show green seedlings."
    caption = "We grow as a community. " * 30 + "Plant herbs with neighbors this Saturday."
    concept = VisualConcept(concept_type="people", subject="Gardener kneeling to water young seedlings with a copper can", lighting="soft morning light", avoid=["mature trees"])
    if directed:
        monkeypatch.setattr(creative, "art_direct", lambda *args, **kwargs: (concept, OverlayCopy()))
    else:
        monkeypatch.setattr(creative, "art_direct", Mock(side_effect=RuntimeError("offline")))
    generate = Mock(return_value={"imageB64": _png()})
    compose = Mock(return_value=_png())
    monkeypatch.setattr(creative, "generate_post_image", generate)
    monkeypatch.setattr(creative, "compose_creative", compose)
    result = render_creative(topic=topic, style=None, spec=CreativeSpec(caption=caption), brand={})
    prompt = generate.call_args.kwargs["prompt_override"]
    expected = concept.subject if directed else "A gardener among seedlings. Only show green seedlings"
    assert prompt.startswith(expected)
    assert prompt.endswith("Plain unbranded surfaces, high detail, professional finish.")
    assert "text, letters" in generate.call_args.kwargs["negative_prompt"]
    assert result.prompt == prompt and len(prompt) < 1500
    assert compose.call_args.kwargs["copy"] is None and result.copy == OverlayCopy()
    assert ("mature trees" in generate.call_args.kwargs["negative_prompt"]) is directed
    assert result.warnings == ([] if directed else [creative.FALLBACK_WARNING])


def test_art_direction_runs_without_auto_copy_and_keeps_manual_copy(monkeypatch):
    from app.social.ai import creative

    art = Mock(return_value=(VisualConcept(subject="Baker pulling sourdough loaves from a stone oven"), OverlayCopy(headline="LLM headline")))
    generate = Mock(return_value={"imageB64": _png()})
    monkeypatch.setattr(creative, "art_direct", art)
    monkeypatch.setattr(creative, "generate_post_image", generate)
    monkeypatch.setattr(creative, "compose_creative", Mock(return_value=_png()))
    result = render_creative(topic="Bakery", style=None, spec=CreativeSpec(auto_copy=False, text_overlay=True, headline="Fresh at 7am"), brand={})
    art.assert_called_once()
    assert result.copy.headline == "Fresh at 7am"
    assert "Baker pulling sourdough loaves" in generate.call_args.kwargs["prompt_override"]


def test_use_brand_false_strips_context_but_preserves_independent_logo(monkeypatch, art_direction_response):
    from app.social.ai import creative

    brand = {
        "brand_name": "Secret Brand", "industry": "Secret industry", "tagline": "Secret tagline",
        "target_audience": "Secret audience", "tones": ["Secret tone"],
        "words_to_use": ["Secret keyword"], "primary_color": "#0f766e", "accent_color": "#f59e0b",
        "primary_language": "Secret language",
    }
    spec = CreativeSpec(use_brand=False, include_logo=True)
    art_direct("Garden volunteers", spec, brand, None)
    messages = art_direction_response.call_args.kwargs["messages"]
    assert "Secret" not in str(messages) and "teal" not in str(messages)
    prompt = build_visual_prompt("Garden volunteers", spec, brand, None)
    assert "Secret" not in prompt and "teal" not in prompt and "orange" not in prompt
    generate = Mock(return_value={"imageB64": _png()})
    compose = Mock(return_value=_png())
    monkeypatch.setattr(creative, "generate_post_image", generate)
    monkeypatch.setattr(creative, "compose_creative", compose)
    logo = _png((100, 100))
    result = render_creative(topic="Garden volunteers", style=None, spec=spec, brand=brand, logo_bytes=logo)
    assert result.logo_applied
    assert compose.call_args.kwargs["logo_bytes"] == logo
    assert compose.call_args.kwargs["primary_color"] is None
    assert compose.call_args.kwargs["accent_color"] is None
    assert "Secret" not in generate.call_args.kwargs["prompt_override"]


@pytest.mark.parametrize("image_model", ["stability.sd3-5-large-v1:0", "stability.stable-image-ultra-v1:1", "stability.stable-image-core-v1:1"])
def test_render_uses_context_selected_text_and_image_models(monkeypatch, image_model):
    from app.providers.llm import bedrock_image, factory
    from app.providers.llm.model_selection import ModelSelection, current_models, selected_models

    text_model = "openai.gpt-oss-120b-1:0"
    text_runtime = Mock()
    text_runtime.converse.return_value = {"output": {"message": {"content": [{"text": json.dumps({
        "visual": "A gardener tending seedlings in warm light.",
    })}]}}}
    image_runtime = Mock()
    image_runtime.invoke_model.return_value = {"body": BytesIO(json.dumps({
        "images": [base64.b64encode(_png()).decode()],
    }).encode())}
    monkeypatch.setattr(factory, "get_bedrock_runtime_client", lambda **kwargs: text_runtime)
    monkeypatch.setattr(bedrock_image, "get_bedrock_runtime_client", lambda **kwargs: image_runtime)
    monkeypatch.setattr(settings, "bedrock_aws_access_key_id", "test-key")
    monkeypatch.setattr(settings, "bedrock_aws_secret_access_key", "test-secret")
    monkeypatch.setattr(settings, "bedrock_model_id", "different-text-default")
    monkeypatch.setattr(settings, "bedrock_image_model_id", "different-image-default")
    before = current_models()
    factory._get_llm_client.cache_clear()
    try:
        with selected_models(ModelSelection(text=text_model, image=image_model)):
            result = render_creative(
                topic="Garden volunteers", style=None,
                spec=CreativeSpec(platform="instagram", caption="Plant herbs this Saturday"), brand={},
            )
        assert text_runtime.converse.call_args.kwargs["modelId"] == text_model
        assert image_runtime.invoke_model.call_args.kwargs["modelId"] == image_model
        assert Image.open(BytesIO(result.image)).size == (1080, 1350)
        assert current_models() == before
    finally:
        factory._get_llm_client.cache_clear()


class _FakeStorage:
    def __init__(self, prefix: str = ""):
        self.objects: dict[str, bytes] = {}
        self.prefix = prefix

    def upload_bytes(self, key, data, content_type=None):
        self.objects[key] = data

    def presigned_get_url(self, key, expires_in=0):
        full = f"{self.prefix}/{key}" if self.prefix else key
        return f"https://bucket.s3.ap-south-1.amazonaws.com/{full}?X-Amz-Signature=abc"

    def download_bytes(self, key, bucket=None):
        return self.objects[key]

    def delete_object(self, key, bucket=None):
        self.objects.pop(key, None)


@pytest.fixture()
def fake_storage(monkeypatch):
    import app.providers.storage.factory as factory
    import app.social.media as media

    storage = _FakeStorage()
    monkeypatch.setattr(media, "get_storage_provider", lambda: storage)
    monkeypatch.setattr(factory, "get_storage_provider", lambda: storage)
    return storage


def test_generate_image_creative_with_brand(client, db, monkeypatch, fake_storage):
    import app.social.ai.creative as creative

    captured = {}

    def fake_generate(**kwargs):
        captured.update(kwargs)
        return {"imageB64": _png((1024, 1280)), "source": "ai_generated"}

    def no_llm(*args, **kwargs):
        raise RuntimeError("llm off")

    monkeypatch.setattr(creative, "generate_post_image", fake_generate)
    monkeypatch.setattr(creative, "art_direct", no_llm)
    monkeypatch.setattr("app.social.limits.enforce_ai_image_limit", lambda db, ws: None)

    body = client.post(
        f"{API}/auth/register",
        json={"email": "creative@example.com", "password": "s3cret-pass"},
    ).json()
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    ws = body["workspace"]["id"]

    fake_storage.objects[f"logos/{ws}/logo.png"] = _png((300, 100), (0, 0, 0, 255), "RGBA")
    saved = client.put(
        f"{API}/workspaces/{ws}/social/brand-voice",
        headers=headers,
        json={
            "brandName": "Acme",
            "industry": "Fintech",
            "primaryColor": "#0f766e",
            "accentColor": "#f59e0b",
            "logoUrl": f"https://bucket.s3.amazonaws.com/logos/{ws}/logo.png",
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["primaryColor"] == "#0f766e"

    res = client.post(
        f"{API}/workspaces/{ws}/social/generate-image",
        headers=headers,
        json={
            "topic": "Launch of our instant payouts feature. Get paid in seconds.",
            "format": "post",
            "platform": "instagram",
            "textOverlay": True,
            "logoPosition": "top-left",
        },
    )
    assert res.status_code == 200, res.text
    out = res.json()
    assert (out["width"], out["height"]) == (1080, 1350)
    assert out["logoApplied"] is True
    assert out["headline"]
    assert "instant payouts" in captured["prompt_override"]
    assert captured["size"] == "1024x1280"
    key = out["imageUrl"].split(".com/", 1)[1].split("?", 1)[0]
    assert Image.open(BytesIO(fake_storage.objects[key])).size == (1080, 1350)


def test_logo_library_with_storage_prefix(client, db, monkeypatch, fake_storage):
    import app.social.ai.creative as creative

    fake_storage.prefix = "peers"
    monkeypatch.setattr(settings, "aws_storage_prefix", "peers")
    monkeypatch.setattr(
        creative,
        "generate_post_image",
        lambda **kwargs: {"imageB64": _png((1024, 1280)), "source": "ai_generated"},
    )
    monkeypatch.setattr(creative, "art_direct", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("off")))
    monkeypatch.setattr("app.social.limits.enforce_ai_image_limit", lambda db, ws: None)

    body = client.post(
        f"{API}/auth/register",
        json={"email": "logos@example.com", "password": "s3cret-pass"},
    ).json()
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    base = f"{API}/workspaces/{body['workspace']['id']}/social"

    first = client.post(
        f"{base}/upload-logo",
        headers=headers,
        files={"file": ("primary.png", _png((300, 100), (0, 0, 0, 255), "RGBA"), "image/png")},
    )
    assert first.status_code == 200, first.text
    second = client.post(
        f"{base}/upload-logo?setDefault=false",
        headers=headers,
        files={"file": ("mono.png", _png((200, 200), (255, 255, 255, 255), "RGBA"), "image/png")},
    )
    assert second.status_code == 200, second.text
    svg = client.post(
        f"{base}/upload-logo",
        headers=headers,
        files={"file": ("logo.svg", b"<svg/>", "image/svg+xml")},
    )
    assert svg.status_code == 400

    logos = client.get(f"{base}/brand-logos", headers=headers).json()["items"]
    assert [l["name"] for l in logos] == ["mono.png", "primary.png"]
    assert [l["isDefault"] for l in logos] == [False, True]

    for logo_id in (None, second.json()["id"]):
        res = client.post(
            f"{base}/generate-image",
            headers=headers,
            json={"topic": "Weekend flash sale on all plans", "format": "post", "logoId": logo_id},
        )
        assert res.status_code == 200, res.text
        assert res.json()["logoApplied"] is True

    after = client.delete(f"{base}/brand-logos/{first.json()['id']}", headers=headers).json()["items"]
    assert len(after) == 1 and after[0]["isDefault"] is True
    assert client.get(f"{base}/brand-voice", headers=headers).json()["logoUrl"]


def test_art_direct_locks_people_scene_for_saas_campaign(art_direction_response):
    topic = (
        "Two professionals collaborating at a modern conference table with open laptops "
        "and printed documents. Brand: EarnedVoice. Industry: SaaS. "
        "Post context: attract business and tell how it saves time."
    )
    brand = {"brand_name": "EarnedVoice", "industry": "SaaS"}
    spec = CreativeSpec(
        platform="linkedin",
        visual_treatment="campaign_hero",
        text_overlay=True,
        style_preset="clean_professional",
    )
    art_direct(topic, spec, brand, None)
    system = art_direction_response.call_args.kwargs["messages"][0]["content"]
    assert "copy that scene faithfully" in system
    assert "PEOPLE RULE" not in system
    assert "hero_device" not in system
    assert "template controls look and layout only" in system


def test_banner_scene_prompt_preserves_collaboration_subject():
    subject = (
        "Two professionals collaborating at a modern conference table with open laptops "
        "and printed documents, one pointing at a screen while the other takes notes, "
        "wide angle, bright natural window light"
    )
    prompt = _banner_scene_prompt(
        VisualConcept(subject=subject, setting="clean contemporary office", mood="inviting"),
        CreativeSpec(visual_treatment="campaign_hero", text_overlay=True, style_preset="clean_professional"),
        {"primary_color": "#F5C518"},
    )
    assert prompt.startswith("Photograph this exact scene:")
    assert "Two professionals collaborating" in prompt
    assert "pointing at a screen" in prompt
