"""QAChecker node — Phase 3 implementation.

Uses a vision LLM to inspect the raw generated image before composition.
Replaces every regex guardrail that was patching bad images after the fact:
  - _fix_product_concept_type (now caught post-generation)
  - hardcoded negatives baked into positive prompts
  - _SYMBOL_LEAK_RE stripping user words
  - static archetype forcing

If issues are found and iteration==0, the graph routes back to ArtDirector
with the issue list as feedback so the LLM can course-correct.
On iteration>=1 (second attempt), we always pass through regardless.
Vision unavailability also passes through — never blocks generation.
"""
from __future__ import annotations

import logging
from io import BytesIO
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)

_QA_MAX_TOKENS = 250


def _thumbnail(data: bytes, edge: int = 512) -> bytes:
    from PIL import Image
    img = Image.open(BytesIO(data)).convert("RGB")
    img.thumbnail((edge, edge))
    out = BytesIO()
    img.save(out, format="JPEG", quality=82)
    return out.getvalue()


def _vision_check(
    base_image: bytes,
    *,
    clean_topic: str,
    allow_people: bool,
    is_saas: bool,
) -> list[str]:
    """Return a list of QA issue descriptions; empty list = pass."""
    from app.core.config import settings
    from app.social.ai.generator import _message_text, _parse_json_content
    from app.social.ai.image_judge import _vision_model

    try:
        model = _vision_model()
        from app.providers.llm.factory import _get_llm_client

        # Build people-rule line based on policy
        if is_saas and not allow_people:
            people_rule = (
                "4. No people, faces, or human figures "
                "(this brand does not use people imagery). "
            )
        else:
            people_rule = ""

        check_prompt = (
            "You are a creative director reviewing a social media image.\n"
            f"Post brief: {clean_topic[:300]}\n\n"
            "Check ONLY these requirements:\n"
            "1. No visible text, words, letters, numbers, or UI labels anywhere.\n"
            "2. Lighting, setting and visual style must support the supplied brief; "
            "dark lighting, venues and stages are valid when requested.\n"
            "3. Avoid irrelevant generic stock clichés, but do not reject a motif explicitly requested "
            "by the brief. Check for broken anatomy, distorted objects or illegible composition.\n"
            f"{people_rule}"
            "\n"
            'Return JSON only: {"pass": true, "issues": []} '
            'or {"pass": false, "issues": ["<concise description of each failure, max 15 words>"]}\n'
            "If requirements are met, return pass=true with an empty issues array."
        )

        thumb = _thumbnail(base_image)
        content: list[dict] = [
            {"text": check_prompt},
            {"image": {"format": "jpeg", "source": {"bytes": thumb}}},
        ]
        from app.providers.llm.metering import metering_metadata, set_provider_io_metadata

        client = _get_llm_client(model, settings.resolved_bedrock_region)
        with metering_metadata(
            stage="qa-check",
            input_text=f"[user]\n{check_prompt}\n\n[image attachment: {len(thumb)} bytes]",
        ):
            set_provider_io_metadata(
                input_text=f"[user]\n{check_prompt}\n\n[image attachment: {len(thumb)} bytes]",
            )
            response = client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": content}],
                max_completion_tokens=_QA_MAX_TOKENS,
            )
        data = _parse_json_content(_message_text(response.choices[0].message))

        if isinstance(data, dict) and not data.get("pass", True):
            issues = data.get("issues") or []
            found = [str(i).strip() for i in issues if str(i).strip()][:5]
            if found:
                logger.info("QAChecker found %d issue(s): %s", len(found), found)
                return found

        return []

    except Exception as exc:
        # Vision unavailable → pass through, never block generation
        logger.warning("QAChecker vision unavailable (%s); passing through", exc)
        return []


def qa_checker_node(state: "CreativePipelineState") -> dict:
    """Inspect base_image; set qa_passed + qa_feedback + increment iteration."""
    base_image = state.get("base_image")
    iteration = state.get("iteration", 0)

    if state.get("base_image_in") is not None:
        # Pre-supplied base was already quality-checked when originally generated.
        return {"qa_passed": True, "qa_feedback": [], "iteration": iteration + 1}

    if base_image is None:
        return {"qa_passed": True, "qa_feedback": [], "iteration": iteration + 1}

    issues = _vision_check(
        base_image,
        clean_topic=state.get("clean_topic") or state["topic"],
        allow_people=state.get("allow_people", False),
        is_saas=state.get("is_saas", False),
    )

    # On second attempt we always pass regardless (avoid infinite loop)
    qa_passed = (len(issues) == 0) or (iteration >= 1)

    if not qa_passed:
        logger.info("QAChecker iteration=%d FAIL — routing back to ArtDirector", iteration)
    else:
        logger.info("QAChecker iteration=%d PASS — routing to Compositor", iteration)

    return {
        "qa_passed": qa_passed,
        "qa_feedback": issues,
        "iteration": iteration + 1,
    }


def qa_router(state: dict) -> str:
    """Conditional edge: route to 'compositor' or 'art_director' based on QA result."""
    if state.get("qa_passed", True):
        return "compositor"
    return "art_director"
