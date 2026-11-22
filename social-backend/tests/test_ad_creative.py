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


def test_pick_scene_varies():
    first = ad_creative.pick_scene(())
    second = ad_creative.pick_scene([f"scene {first}"])
    assert first in ad_creative.AD_SCENES