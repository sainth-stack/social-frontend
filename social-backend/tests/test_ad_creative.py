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
        scene="a slim laptop at a three-quarter angle on a sunlit oak desk, ceramic mug and notebook beside it",
        ratio="1:1",
        has_logo=False,
        has_screenshot=False,
    )
    assert "Turn Expertise Into Influence" in prompt
    assert "Book Demo" in prompt
    assert "No people" in prompt
    assert "sunlit oak desk" in prompt  # the LLM-written scene is injected verbatim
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
        scene="a bright airy desk by a large window with shelves and plants softly blurred behind",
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


def test_text_score_ignores_model_drawn_brand_mark():
    # A model-drawn brand mark no longer hard-fails the attempt; the real logo is
    # composited afterwards, so we only score the rendered copy.
    read = {"headline": "Expertise Wins", "cta": "Book Demo", "brandMark": True}
    copy = ad_creative.AdCopy(headline="Expertise Wins", cta="Book Demo")
    assert ad_creative.text_score(read, copy) >= ad_creative.AD_MIN_TEXT_SCORE


def test_text_score_penalizes_wrong_headline():
    read = {"headline": "Totally Different Words", "cta": "Book Demo"}
    copy = ad_creative.AdCopy(headline="Expertise Wins", cta="Book Demo")
    assert ad_creative.text_score(read, copy) < ad_creative.AD_MIN_TEXT_SCORE


def test_scene_slug_is_short_label():
    slug = ad_creative.scene_slug("A slim laptop at a three-quarter angle on a sunlit oak desk")
    assert slug == "a_slim_laptop_at"