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
from app.social.ai import image_director
from app.social.ai.creative import (
    CreativeSpec,
    VisualConcept,
    generation_size,
    render_creative,
    target_size,
)
from tests.director_rig import adapt_art_direct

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

    monkeypatch.setattr(image_director, "compose_creative", fake_compose)
    monkeypatch.setattr(image_director, "generate_post_image", Mock(return_value={"imageB64": _png()}))
    monkeypatch.setattr(
        image_director,
        "direct_image",
        adapt_art_direct(Mock(return_value=(
            VisualConcept(concept_type="place", subject="Laptop on a sunlit desk"),
            OverlayCopy(headline="Turn your expertise into influence", subtext="Create credible content", cta="Book Demo"),
        ))),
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
        "imagePrompt": "A gardener tending seedlings in warm morning light, community garden beds, wide shot at eye level.",
        "subject": "A gardener tending seedlings",
        "look": "editorial photography in warm morning light",
        "avoid": ["mature trees"],
        "headline": "Generated headline",
        "subtext": "Generated supporting line",
        "cta": "Learn more",
    }))
    completion = Mock(return_value=SimpleNamespace(choices=[SimpleNamespace(message=message)]))
    monkeypatch.setattr(generator, "_get_llm", lambda: (object(), "test-text-model"))
    monkeypatch.setattr(generator, "_chat_completion", completion)
    return completion


def test_use_brand_false_strips_context_but_preserves_independent_logo(monkeypatch, art_direction_response):
    from app.social.ai import creative

    brand = {
        "brand_name": "Secret Brand", "industry": "Secret industry", "tagline": "Secret tagline",
        "target_audience": "Secret audience", "tones": ["Secret tone"],
        "words_to_use": ["Secret keyword"], "primary_color": "#0f766e", "accent_color": "#f59e0b",
        "primary_language": "Secret language",
    }
    spec = CreativeSpec(use_brand=False, include_logo=True)
    generate = Mock(return_value={"imageB64": _png()})
    compose = Mock(return_value=_png())
    monkeypatch.setattr(image_director, "generate_post_image", generate)
    monkeypatch.setattr(image_director, "compose_creative", compose)
    logo = _png((100, 100))
    result = render_creative(topic="Garden volunteers", style=None, spec=spec, brand=brand, logo_bytes=logo)
    messages = art_direction_response.call_args.kwargs["messages"]
    assert "Secret" not in str(messages) and "teal" not in str(messages) and "orange" not in str(messages)
    assert result.logo_applied
    assert compose.call_args.kwargs["logo_bytes"] == logo
    assert compose.call_args.kwargs["primary_color"] is None
    assert compose.call_args.kwargs["accent_color"] is None
    assert "Secret" not in generate.call_args.kwargs["prompt_override"]


@pytest.mark.real_director
@pytest.mark.parametrize("image_model", ["stability.sd3-5-large-v1:0", "stability.stable-image-ultra-v1:1", "stability.stable-image-core-v1:1"])
def test_render_uses_context_selected_text_and_image_models(monkeypatch, image_model):
    from app.providers.llm import bedrock_image, factory
    from app.providers.llm.model_selection import ModelSelection, current_models, selected_models

    text_model = "openai.gpt-oss-120b-1:0"
    text_runtime = Mock()
    text_runtime.converse.return_value = {"output": {"message": {"content": [{"text": json.dumps({
        "imagePrompt": "A gardener tending seedlings in warm light in a community garden, shot at eye level.",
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

    def director(**kwargs):
        return image_director.Direction(
            prompt="Instant payouts shown as a phone receiving money in seconds, bright natural light, eye level.",
            subject="Instant payouts",
            copy=OverlayCopy("Get paid in seconds", "", "Try it"),
        )

    monkeypatch.setattr(image_director, "generate_post_image", fake_generate)
    monkeypatch.setattr(image_director, "direct_image", director)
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
    assert "instant payouts" in captured["prompt_override"].lower()
    assert captured["size"] == "1024x1280"
    key = out["imageUrl"].split(".com/", 1)[1].split("?", 1)[0]
    assert Image.open(BytesIO(fake_storage.objects[key])).size == (1080, 1350)


def test_logo_library_with_storage_prefix(client, db, monkeypatch, fake_storage):
    import app.social.ai.creative as creative

    fake_storage.prefix = "peers"
    monkeypatch.setattr(settings, "aws_storage_prefix", "peers")
    monkeypatch.setattr(
        image_director,
        "generate_post_image",
        lambda **kwargs: {"imageB64": _png((1024, 1280)), "source": "ai_generated"},
    )
    monkeypatch.setattr(image_director, "direct_image", lambda **kwargs: image_director.Direction(prompt="A tidy workshop bench with hand tools in soft daylight, eye level, calm mood.", subject="Workshop bench"))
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


