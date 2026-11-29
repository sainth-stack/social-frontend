"""BriefAnalyzer node — Phase 4 implementation.

Replaces the brittle regex classifiers (_digital_brand_context, _is_attract_campaign,
_allow_people_for_creative) with a single small LLM call.

This keeps brand-context decisions out of regex and in the model, which understands
phrasing like "help us attract the right businesses" without keyword lists.
"""
from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)


def brief_analyzer_node(state: "CreativePipelineState") -> dict:
    """LLM-based brief classifier.

    Outputs:
      clean_topic     — brief stripped of "generate a post on…" preamble
      campaign_intent — attract | thought_leadership | product_launch | announce | general
      is_saas         — True when the brand is a software / SaaS / platform company
      allow_people    — True when people are appropriate in the image
    """
    from app.social.ai.creative import clean_request
    from app.social.ai.generator import _chat_completion, _get_llm, _message_text, _parse_json_content
    from app.social.ai.visual_prompt import compact_context

    topic = state["topic"]
    policy_brand = state["policy_brand"]

    clean = clean_request(topic)

    brand_lines = []
    for key, label in (
        ("brand_name", "Brand"),
        ("industry", "Industry"),
        ("tagline", "About"),
        ("target_audience", "Audience"),
    ):
        value = (policy_brand.get(key) or "").strip()
        if value:
            brand_lines.append(f"{label}: {value[:120]}")

    brand_ctx = "\n".join(brand_lines) or "No brand provided."

    system = (
        "You are a creative strategist. Analyse this social media brief and brand.\n"
        'Return JSON only — no markdown, no explanation:\n'
        '{\n'
        '  "clean_topic": "the brief without request preamble like \'generate a post on\', max 400 chars",\n'
        '  "campaign_intent": "one of: attract | thought_leadership | product_launch | announce | general",\n'
        '  "is_saas": true if the brand is a software / SaaS / platform / B2B tech company else false,\n'
        '  "allow_people": true only when ALL THREE hold: (1) is_saas is true,\n'
        '    (2) the brief targets attracting new clients/partners/B2B leads, hiring, or showcasing a team,\n'
        '    (3) showing real professionals collaborating would directly support the brief — otherwise false\n'
        '}\n'
        "allow_people is false for all non-SaaS brands regardless of content."
    )

    user = (
        f"Brief: {compact_context(topic, 800)}\n"
        f"{brand_ctx}"
    )

    try:
        client, model = _get_llm()
        response = _chat_completion(
            client,
            model=model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            max_completion_tokens=300,
            reasoning_effort=None,
        )
        data = _parse_json_content(_message_text(response.choices[0].message))

        clean_topic = str(data.get("clean_topic") or clean)[:600]
        campaign_intent = str(data.get("campaign_intent") or "general")
        is_saas = bool(data.get("is_saas", False))
        allow_people = bool(data.get("allow_people", False)) and is_saas

        logger.info(
            "BriefAnalyzer intent=%s is_saas=%s allow_people=%s",
            campaign_intent, is_saas, allow_people,
        )
        return {
            "clean_topic": clean_topic,
            "campaign_intent": campaign_intent,
            "is_saas": is_saas,
            "allow_people": allow_people,
        }

    except Exception as exc:
        # Graceful degradation: fall back to regex classifiers if LLM unavailable.
        logger.warning("BriefAnalyzer LLM failed (%s); using regex fallback", exc)
        from app.social.ai.creative import (
            _allow_people_for_creative,
            _digital_brand_context,
        )
        spec = state["spec"]
        is_saas_fallback = _digital_brand_context(topic, policy_brand)
        allow_people_fallback = _allow_people_for_creative(topic, policy_brand, spec)
        return {
            "clean_topic": clean,
            "campaign_intent": "general",
            "is_saas": is_saas_fallback,
            "allow_people": allow_people_fallback,
        }
