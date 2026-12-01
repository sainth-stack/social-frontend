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
    from app.social.ai.creative import art_direct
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

    if spec.render_recipe:
        # Recipe re-render: copy was loaded from the saved recipe in the initial state.
        # Art direction is not needed; return the existing copy unchanged.
        logger.info("ArtDirector: recipe re-render — skipping art direction")
        return {"concept": None, "copy": state["copy"], "warnings": warnings}

    # Locked scene from the studio Image prompt — keep subject; only fetch overlay copy.
    if spec.concept_override and iteration == 0 and not qa_feedback:
        from app.social.ai.compositor import OverlayCopy
        from app.social.ai.creative import _concept_from_override, _requests_copy, art_direct

        topic = state["topic"]
        concept = _concept_from_override(spec.concept_override)
        logger.info("ArtDirector: using concept_override subject=%s", concept.subject[:120])
        copy = state.get("copy") or OverlayCopy()
        if _requests_copy(spec):
            try:
                _, copy = art_direct(
                    topic,
                    spec,
                    brand,
                    style,
                    hint_platform=state["platforms"][0] if state["platforms"] else None,
                    recent_subjects=recent_subjects,
                    locked_concept=concept,
                )
            except Exception as exc:
                logger.warning("ArtDirector overlay copy failed type=%s: %s", type(exc).__name__, exc)
        return {"concept": concept, "copy": copy, "warnings": warnings}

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

    raise RuntimeError("ArtDirector failed after 2 attempts; no visual concept produced")
