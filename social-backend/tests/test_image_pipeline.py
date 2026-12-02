from __future__ import annotations

import json
import threading
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from PIL import Image, ImageDraw

from app.core.config import settings
from app.providers.llm import bedrock_image
from app.providers.llm.model_selection import image_region
from app.social.ai import creative, image_director, image_judge
from app.social.ai.compositor import OverlayCopy
from app.social.ai.creative import (
    CreativeSpec,
    VisualConcept,
    candidate_count,
    render_creative,
)
from app.social.ai.product_scene import product_cutout
from tests.director_rig import adapt_art_direct
from tests.test_creative import _png, fake_storage  # noqa: F401

API = settings.api_v1_prefix


def _encode(image: Image.Image) -> bytes:
    out = BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def _textured(color) -> bytes:
    image = Image.new("RGB", (1024, 1024), color)
    ImageDraw.Draw(image).rectangle((256, 256, 640, 640), fill=(240, 240, 240))
    return _encode(image)


def test_candidate_count_respects_setting_and_carousel(monkeypatch):
    monkeypatch.setattr(settings, "image_candidates", 3)
    assert candidate_count(CreativeSpec()) == 3
    assert candidate_count(CreativeSpec(format="carousel")) == 1
    monkeypatch.setattr(settings, "image_candidates", 9)
    assert candidate_count(CreativeSpec()) == 4


def test_partial_candidate_failure_still_renders(monkeypatch):
    monkeypatch.setattr(settings, "image_candidates", 2)
    calls = {"n": 0}
    lock = threading.Lock()

    def generate(**kwargs):
        with lock:
            calls["n"] += 1
            if calls["n"] == 1:
                raise RuntimeError("provider hiccup")
        return {"imageB64": _png()}

    monkeypatch.setattr(image_director, "direct_image", adapt_art_direct(lambda *a, **k: (VisualConcept(subject="Baker"), OverlayCopy())))
    monkeypatch.setattr(image_director, "generate_post_image", generate)
    monkeypatch.setattr(image_director, "compose_creative", Mock(return_value=_png()))
    assert render_creative(topic="Bakery", style=None, spec=CreativeSpec(), brand={}).image == _png()


def _product_photo() -> tuple[bytes, bytes]:
    photo = Image.new("RGB", (400, 400), (250, 250, 250))
    ImageDraw.Draw(photo).rectangle((150, 100, 250, 300), fill=(220, 20, 20))
    cut = Image.new("RGBA", (400, 400), (0, 0, 0, 0))
    ImageDraw.Draw(cut).rectangle((150, 100, 250, 300), fill=(220, 20, 20, 255))
    return _encode(photo), _encode(cut)


def test_product_photo_is_cut_out_inpainted_and_pasted_back(monkeypatch):
    photo, cut = _product_photo()
    remove = Mock(return_value=cut)
    seen = {}

    def inpaint(image, *, prompt, negative_prompt=None, grow_mask=3):
        canvas = Image.open(BytesIO(image))
        seen.update(mode=canvas.mode, size=canvas.size, prompt=prompt, alpha=canvas.getchannel("A").getextrema())
        scene = Image.new("RGB", canvas.size, (30, 120, 60))
        ImageDraw.Draw(scene).rectangle((0, 0, canvas.width, canvas.height // 3), fill=(200, 180, 120))
        return _encode(scene)

    direct = Mock(return_value=(VisualConcept(concept_type="product", subject="Speaker on a walnut shelf in a sunlit living room"), OverlayCopy()))
    monkeypatch.setattr(bedrock_image, "remove_background", remove)
    monkeypatch.setattr(bedrock_image, "inpaint", inpaint)
    monkeypatch.setattr(image_director, "direct_image", adapt_art_direct(direct))
    monkeypatch.setattr(image_director, "generate_post_image", Mock(side_effect=AssertionError("text-to-image must not run")))
    result = render_creative(topic="Our red speaker", style=None, spec=CreativeSpec(platform="instagram"), brand={}, product_image=photo)
    remove.assert_called_once()
    assert direct.call_args.kwargs["spec"].product_scene is True
    assert seen["mode"] == "RGBA" and seen["alpha"] == (0, 255) and seen["prompt"].startswith("Speaker on a walnut shelf")
    image = Image.open(BytesIO(result.image)).convert("RGB")
    assert image.size == (1080, 1350)
    r, g, b = image.getpixel((540, int(1350 * 0.8) - 40))
    assert r > 170 and g < 90 and b < 90


def test_transparent_product_skips_background_removal_and_empty_cutout_fails(monkeypatch):
    _, cut = _product_photo()
    remove = Mock(return_value=_encode(Image.new("RGBA", (64, 64), (0, 0, 0, 0))))
    monkeypatch.setattr(bedrock_image, "remove_background", remove)
    assert product_cutout(cut).size == (101, 201)
    remove.assert_not_called()
    with pytest.raises(bedrock_image.ImageProviderError) as failure:
        product_cutout(_product_photo()[0])
    assert failure.value.code == "PRODUCT_NOT_FOUND"


def test_image_services_region_and_error_mapping(monkeypatch):
    assert image_region("us.stability.stable-image-inpaint-v1:0") == "us-west-2"
    monkeypatch.setattr(bedrock_image, "_invoke_raw", Mock(side_effect=RuntimeError("AccessDenied")))
    with pytest.raises(bedrock_image.ImageProviderError) as failure:
        bedrock_image.remove_background(b"x")
    assert failure.value.code == "IMAGE_SERVICE_UNAVAILABLE"


# ── Fix 3: Core model variation raises 400, not 503 ──────────────────────────

def test_core_model_variation_raises_400_not_503(monkeypatch):
    """Stable Image Core cannot do image-to-image: should be a 400 bad request."""
    from fastapi import HTTPException
    from app.social.ai import image_generator

    monkeypatch.setattr(image_generator, "image_generation_configured", lambda: True)
    monkeypatch.setattr(bedrock_image, "_resolved_image_model_id", lambda: "stability.stable-image-core-v1:1")
    with pytest.raises(HTTPException) as exc_info:
        image_generator.generate_post_image(
            topic="Refine this image",
            mode="edit",
            source_image_bytes=_png(),
        )
    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["code"] == "IMAGE_MODEL_NO_VARIATION"
    # Actionable message guides the user to switch model
    assert "Stable Image Ultra" in exc_info.value.detail["message"] or "Stable Diffusion" in exc_info.value.detail["message"]


# ── Fix 4: Retired model (nova-canvas / titan) → not configured → 503 ────────

@pytest.mark.parametrize("retired_model", [
    "amazon.nova-canvas-v1:0",
    "amazon.titan-image-generator-v1",
])
def test_retired_model_returns_not_configured(monkeypatch, retired_model):
    """nova-canvas and titan are retired: image_generation_configured() must return False."""
    from app.providers.llm.model_selection import ModelSelection, selected_models

    with selected_models(ModelSelection(image=retired_model)):
        assert bedrock_image.image_generation_configured() is False


def test_retired_model_raises_503_when_called(monkeypatch):
    """Calling generate with a retired model returns 503 IMAGE_NOT_CONFIGURED (not a RuntimeError)."""
    from fastapi import HTTPException
    from app.social.ai import image_generator
    from app.providers.llm.model_selection import ModelSelection, selected_models

    # image_generation_configured() correctly returns False for retired models,
    # so generate_post_image must surface that as a 503 IMAGE_NOT_CONFIGURED.
    with selected_models(ModelSelection(image="amazon.nova-canvas-v1:0")):
        with pytest.raises(HTTPException) as exc_info:
            image_generator.generate_post_image(topic="Some post about innovation")
    assert exc_info.value.status_code == 503
    assert exc_info.value.detail["code"] == "IMAGE_NOT_CONFIGURED"


# ── Scenario 1: Food/Bakery Instagram post ───────────────────────────────────

# ── Scenario 2: B2B SaaS LinkedIn thought-leadership post ───────────────────

# ── Scenario 3: Product concept override bypasses LLM art direction ──────────

def _register(client, email):
    body = client.post(f"{API}/auth/register", json={"email": email, "password": "s3cret-pass"}).json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["workspace"]["id"]


def test_concepts_endpoint_is_gone_presets_are_ignored_and_visual_style_still_works(client, monkeypatch):
    from app.providers.llm import factory
    from app.social.ai import generator

    headers, ws = _register(client, "concepts@example.com")
    base = f"{API}/workspaces/{ws}/social"
    saved = client.put(f"{base}/brand-voice", headers=headers, json={"brandName": "Crumb", "visualStyle": "  warm   film photography  "})
    assert saved.status_code == 200 and saved.json()["visualStyle"] == "warm film photography"
    gone = client.post(f"{base}/image-concepts", headers=headers, json={"topic": "Sourdough bakery opening", "platform": "instagram"})
    assert gone.status_code in (404, 405)
    assert "visualStylePreset" not in saved.json()
    ignored = client.put(f"{base}/brand-voice", headers=headers, json={"brandName": "Crumb", "visualStylePreset": "luxury_premium"})
    assert ignored.status_code == 200 and "visualStylePreset" not in ignored.json()

    create = Mock(return_value=SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Warm golden-hour film photography with soft grain and earthy tones."))]))
    monkeypatch.setattr(settings, "bedrock_vision_model_id", "vision-model")
    monkeypatch.setattr(factory, "_get_llm_client", lambda model, region: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create))))
    style = client.post(f"{base}/brand-voice/visual-style", headers=headers, files={"file": ("ref.png", _png(), "image/png")})
    assert style.status_code == 200, style.text
    assert style.json()["visualStyle"].startswith("Warm golden-hour film photography")
    bad = client.post(f"{base}/brand-voice/visual-style", headers=headers, files={"file": ("ref.png", b"not an image", "image/png")})
    assert bad.status_code == 400


def test_generate_image_with_concept_product_and_variety_memory(client, db, monkeypatch, fake_storage):  # noqa: F811
    headers, ws = _register(client, "product@example.com")
    base = f"{API}/workspaces/{ws}/social"
    monkeypatch.setattr("app.social.limits.enforce_ai_image_limit", lambda db, ws: None)
    photo, cut = _product_photo()
    key = f"social/{ws}/product.png"
    fake_storage.objects[key] = photo
    db["social_media_assets"].insert_one({"id": "asset-1", "workspace_id": ws, "media_type": "image", "blob_key": key, "is_deleted": False})
    monkeypatch.setattr(bedrock_image, "remove_background", Mock(return_value=cut))
    prompts = []

    def inpaint(image, *, prompt, negative_prompt=None, grow_mask=3):
        prompts.append(prompt)
        size = Image.open(BytesIO(image)).size
        scene = Image.new("RGB", size, (30, 120, 60))
        ImageDraw.Draw(scene).rectangle((0, 0, size[0], size[1] // 3), fill=(200, 180, 120))
        return _encode(scene)

    monkeypatch.setattr(bedrock_image, "inpaint", inpaint)
    concept = {"conceptType": "product", "subject": "Red speaker on a walnut shelf in a sunlit living room"}
    res = client.post(f"{base}/generate-image", headers=headers, json={
        "topic": "Our red speaker", "format": "post", "platform": "instagram", "includeLogo": False,
        "concept": concept, "productAssetId": "asset-1",
    })
    assert res.status_code == 200, res.text
    assert prompts[0].startswith("Red speaker on a walnut shelf")
    history = db["social_visual_history"].find_one({"workspace_id": ws})
    assert history["subjects"] == ["Red speaker on a walnut shelf in a sunlit living room"]

    missing = client.post(f"{base}/generate-image", headers=headers, json={
        "topic": "Our red speaker", "format": "post", "productAssetId": "nope",
    })
    assert missing.status_code == 400
