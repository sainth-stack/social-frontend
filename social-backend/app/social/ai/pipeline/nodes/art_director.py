"""ArtDirector node.

Wraps the existing art_direct() function and injects:
  - allow_people from BriefAnalyzer (skips internal regex check)
  - qa_feedback from QAChecker (appended to system prompt on retry)
"""
from __future__ import annotations

import logging
from dataclasses import replace
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.social.ai.pipeline.state import CreativePipelineState

logger = logging.getLogger(__name__)


def art_director_node(state: "CreativePipelineState") -> dict:
    """Generate a VisualConcept + OverlayCopy via art_direct().

    On first call (iteration=0):  qa_feedback is [] — standard art direction.
    On retry (iteration=1):       qa_feedback lists the QA failures from the previous
                                   image; art_direct() receives them as additional
                                   avoid instructions so the LLM can course-correct.
    """
    from app.social.ai.creative import (
        FALLBACK_WARNING,
        art_direct,
        fallback_concept,
        _requests_copy,
        _fallback_copy,
        _sanitize_copy,
    )
    from app.social.ai.compositor import OverlayCopy
    from app.social.ai.image_progress import report_image_stage

    spec = state["spec"]
    brand = state["policy_brand"]
    style = state["style"]
    recent_subjects = state["recent_subjects"]
    clean_topic = state["clean_topic"]
    allow_people = state["allow_people"]
    qa_feedback = state.get("qa_feedback") or []
    iteration = state.get("iteration", 0)
    warnings = list(state.get("warnings") or [])

    report_image_stage("concept")

    for _attempt in range(2):
        try:
            concept, copy = art_direct(
                clean_topic,
                spec,
                brand,
                style,
                hint_platform=state["platforms"][0] if state["platforms"] else None,
                recent_subjects=recent_subjects,
                allow_people_override=allow_people,
                qa_feedback=qa_feedback,
            )
            if iteration > 0:
                logger.info("ArtDirector retry succeeded (iteration=%d)", iteration)
            return {"concept": concept, "copy": copy, "warnings": warnings}
        except Exception as exc:
            logger.warning(
                "ArtDirector attempt %d/2 failed type=%s: %s",
                _attempt + 1, type(exc).__name__, exc,
            )

    # Both attempts failed — use fallback concept
    logger.warning("ArtDirector failed after 2 attempts; using fallback concept")
    warnings.append(FALLBACK_WARNING)
    fallback = fallback_concept(clean_topic, spec, brand)
    fallback_copy = OverlayCopy()
    if _requests_copy(spec):
        fallback_copy = _fallback_copy(clean_topic, spec, brand if spec.use_brand else {})
        fallback_copy = _sanitize_copy(fallback_copy, spec, brand)
    return {"concept": fallback, "copy": fallback_copy, "warnings": warnings}
