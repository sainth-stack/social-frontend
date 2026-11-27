from io import BytesIO

from PIL import Image, ImageDraw

from app.social.ai import ad_creative


def test_build_ad_prompt_includes_exact_headline():
    copy = ad_creative.AdCopy(
        headline="Turn Expertise Into Influence",
        subtext="Posts that attract your ideal buyers.",
        cta="Book Demo",
        core_message="Expertise into influence",
    )
    prompt = ad_creative.build_ad_prompt(
        brand_name="EarnedVoice",
        brand_hex="#6D28D9",
        copy=copy,
        scene_key="desk_three_quarter",
        ratio="1:1",
        has_logo=False,
        has_screenshot=False,
    )
    assert "Turn Expertise Into Influence" in prompt
    assert "Book Demo" in prompt
    assert "No people" in prompt
    assert "line icons" not in prompt.lower()
    assert "feature row" not in prompt.lower()


def test_short_subtext_caps_length():
    long = (
        "The platform helps you generate polished, on-brand posts from the ideas already in your head "
        "without hiring a content team or losing your authentic voice in the process."
    )
    assert len(ad_creative._short_subtext(long).split()) == 14


def test_nearest_ratio_square():
    assert ad_creative.nearest_ratio(1080, 1080) == "1:1"


def test_build_ad_prompt_reserves_logo_when_has_logo():
    copy = ad_creative.AdCopy(headline="Expertise Wins", cta="Book Demo")
    prompt = ad_creative.build_ad_prompt(
        brand_name="EarnedVoice",
        brand_hex="#1E3A5F",
        copy=copy,
        scene_key="window_workspace",
        ratio="1:1",
        has_logo=True,
        has_screenshot=False,
    )
    assert "reserve a clear, empty" in prompt
    assert "Image 1 is the real" not in prompt


def test_paste_logo_stays_inside_frame():
    base = Image.new("RGB", (1200, 627), "#E8EEF5")
    logo = Image.new("RGBA", (400, 120), (0, 0, 0, 0))
    ImageDraw.Draw(logo).rectangle((20, 10, 380, 110), fill=(255, 140, 0, 255))
    buf = BytesIO()
    base.save(buf, format="JPEG")
    lbuf = BytesIO()
    logo.save(lbuf, format="PNG")
    out = ad_creative.paste_logo(buf.getvalue(), lbuf.getvalue())
    composed = Image.open(BytesIO(out))
    assert composed.size == (1200, 627)


def test_text_score_penalizes_model_drawn_logo_when_reserved():
    read = {"headline": "Expertise Wins", "cta": "Book Demo", "brandMark": True}
    copy = ad_creative.AdCopy(headline="Expertise Wins", cta="Book Demo")
    assert ad_creative.text_score(read, copy, logo_reserved=True) == 0.4


def test_pick_scene_varies():
    first = ad_creative.pick_scene(())
    second = ad_creative.pick_scene([f"scene {first}"])
    assert first in ad_creative.AD_SCENES