from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.social.ai.creative import CreativeSpec

DATA = json.loads((Path(__file__).parent / "fixtures" / "golden_briefs.json").read_text(encoding="utf-8"))


def test_golden_set_has_twenty_briefs_over_five_brands_including_one_without_a_website():
    assert len(DATA["briefs"]) == 20
    assert len(DATA["brands"]) == 5
    assert len({b["id"] for b in DATA["briefs"]}) == 20
    assert any(not brand["website"] for brand in DATA["brands"].values())
    assert any(not brand["primaryColor"] for brand in DATA["brands"].values())


def test_every_brief_references_a_brand_and_each_brand_has_four_briefs():
    counts: dict[str, int] = {}
    for item in DATA["briefs"]:
        assert item["brand"] in DATA["brands"]
        assert len(item["brief"].split()) >= 8
        counts[item["brand"]] = counts.get(item["brand"], 0) + 1
    assert set(counts.values()) == {4}


def test_text_on_image_is_requested_in_the_brief_only_when_flagged():
    for item in DATA["briefs"]:
        asks = "on the image" in item["brief"].lower()
        assert asks == item["textOnImage"], item["id"]


def test_failure_cases_cover_every_step_that_must_not_fall_back():
    ids = {case["id"] for case in DATA["failureCases"]}
    assert {"model-unavailable", "malformed-json", "image-provider-error", "blank-image", "qa-fail-after-retry", "website-unreadable"} <= ids
    for case in DATA["failureCases"]:
        assert "retry" in case["expect"] or "untouched" in case["expect"]


@pytest.mark.parametrize("item", DATA["briefs"], ids=lambda item: item["id"])
def test_brief_builds_a_creative_spec_with_text_only_when_asked(item):
    spec = CreativeSpec(text_overlay=item["textOnImage"], caption=item["brief"])
    assert spec.text_overlay is item["textOnImage"]
