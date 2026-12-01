#!/usr/bin/env python3
"""Live verification for creative scene contract (requires LLM + image credentials)."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import settings
from app.social.ai.creative import CreativeSpec, art_direct, compile_image_prompt, render_creative_variants

EARNED_VOICE = {
    "brand_name": "EarnedVoice",
    "industry": "SaaS software platform",
    "target_audience": "B2B marketing teams",
    "primary_color": "#0f766e",
    "visual_style_preset": "clean_professional",
}

BRIEFS = {
    "A": "Two professionals collaborating at a conference table, one taking notes, the other pointing at a laptop, soft window light",
    "B": "Two professionals collaborating at a conference table, one taking notes, the other pointing at a laptop, soft window light",
    "C": "Launch of our new analytics dashboard",
    "D": "Freshly baked sourdough on opening day at our bakery",
    "E": "No people, just the product on a desk with soft side light",
    "F": "",
    "G": "Two professionals collaborating at a conference table",
    "H": "Two professionals collaborating at a conference table, one taking notes, the other pointing at a laptop, soft window light",
}


def verdict(label: str, ok: bool, reason: str) -> str:
    return f"{label}: {'PASS' if ok else 'FAIL'} — {reason}"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate", action="store_true", help="Run full image generation (costs $)")
    parser.add_argument("--rows", default="A,B,C,D,E,F,G,H")
    args = parser.parse_args()
    out_dir = Path("./out/verify")
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = [r.strip() for r in args.rows.split(",") if r.strip()]
    results: list[tuple[str, str, str]] = []

    recent: list[str] = []
    for key in rows:
        topic = BRIEFS[key]
        caption = "Helping B2B teams ship on-brand content faster." if key == "F" else ""
        spec = CreativeSpec(
            platform="linkedin",
            caption=caption,
            text_overlay=key in {"A", "H"},
            visual_treatment="campaign_hero",
            style_preset="clean_professional",
        )
        if key == "B":
            spec2 = CreativeSpec(**{**spec.__dict__, "style_preset": "community_story"})
            c1, _ = art_direct(topic or caption, spec, EARNED_VOICE, None)
            c2, _ = art_direct(topic, spec2, EARNED_VOICE, None)
            p1 = compile_image_prompt(c1, spec, EARNED_VOICE, None)
            p2 = compile_image_prompt(c2, spec2, EARNED_VOICE, None)
            ok = c1.subject == c2.subject
            results.append((key, verdict(key, ok, "subject identical across templates"), p1[:500]))
            print(json.dumps({"row": key, "subject": c1.subject, "prompt_a": p1, "prompt_b": p2}, indent=2))
            continue
        if key == "G":
            settings.bedrock_text_model_id = "definitely-not-a-model"
        concept, _ = art_direct(topic or caption, spec, EARNED_VOICE, None, recent_subjects=recent)
        prompt = compile_image_prompt(concept, spec, EARNED_VOICE, None)
        recent.append(concept.subject)
        line = verdict(
            key,
            bool(concept.subject),
            f"sceneFromBrief={concept.scene_from_brief} source={concept.source}",
        )
        results.append((key, line, prompt[:500]))
        print(json.dumps({"row": key, "concept": concept.__dict__, "prompt": prompt}, indent=2)[:4000])
        if args.generate and topic:
            try:
                res = render_creative_variants(
                    topic=topic,
                    style=None,
                    spec=spec,
                    platforms=["linkedin"],
                    brand=EARNED_VOICE,
                    logo_bytes=None,
                )["linkedin"]
                path = out_dir / f"{key}_{spec.style_preset}.png"
                path.write_bytes(res.image)
                print(f"saved {path}")
            except Exception as exc:
                print(f"generate failed row={key}: {exc}")

    print("\n--- Summary ---")
    for key, line, _ in results:
        print(line)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())