"""Builds and returns the compiled CreativePipeline LangGraph StateGraph.

Graph topology:
    START
      │
      ▼
    brief_analyzer   ← LLM: classify intent, is_saas, allow_people (Phase 4)
      │
      ▼
    art_director     ← LLM: generate VisualConcept + OverlayCopy
      │   ▲
      │   │  retry with qa_feedback (max 1 time)
      ▼   │
    prompt_builder   ← pure: compile_image_prompt / _banner_scene_prompt / build_negative_prompt
      │
      ▼
    image_generator  ← IO: generate 1-N candidates, pick best via vision/heuristic
      │
      ▼
    qa_checker       ← vision LLM: text visible? people? cliché? brief match?
      │
      ├─ pass or iteration >= 1 ──► compositor ──► END
      └─ fail and iteration == 0 ──► art_director (loop)

The graph is compiled once at import time (module-level singleton).
"""
from __future__ import annotations

import functools

from langgraph.graph import END, START, StateGraph

from app.social.ai.pipeline.state import CreativePipelineState


@functools.lru_cache(maxsize=1)
def get_compiled_graph():
    """Return the compiled StateGraph (cached after first call)."""
    from app.social.ai.pipeline.nodes.art_director import art_director_node
    from app.social.ai.pipeline.nodes.brief_analyzer import brief_analyzer_node
    from app.social.ai.pipeline.nodes.compositor import compositor_node
    from app.social.ai.pipeline.nodes.image_generator import image_generator_node
    from app.social.ai.pipeline.nodes.prompt_builder import prompt_builder_node
    from app.social.ai.pipeline.nodes.qa_checker import qa_checker_node, qa_router

    graph = StateGraph(CreativePipelineState)

    # Register nodes
    graph.add_node("brief_analyzer", brief_analyzer_node)
    graph.add_node("art_director", art_director_node)
    graph.add_node("prompt_builder", prompt_builder_node)
    graph.add_node("image_generator", image_generator_node)
    graph.add_node("qa_checker", qa_checker_node)
    graph.add_node("compositor", compositor_node)

    # Static edges
    graph.add_edge(START, "brief_analyzer")
    graph.add_edge("brief_analyzer", "art_director")
    graph.add_edge("art_director", "prompt_builder")
    graph.add_edge("prompt_builder", "image_generator")
    graph.add_edge("image_generator", "qa_checker")

    # Conditional edge: QAChecker routes to compositor (pass) or art_director (retry)
    graph.add_conditional_edges(
        "qa_checker",
        qa_router,
        {"compositor": "compositor", "art_director": "art_director"},
    )

    graph.add_edge("compositor", END)

    return graph.compile()
