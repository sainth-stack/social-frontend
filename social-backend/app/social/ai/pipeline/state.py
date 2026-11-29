"""Shared state TypedDict that flows through every node in the creative pipeline graph."""
from __future__ import annotations

from typing import Any, Optional
from typing_extensions import TypedDict


class CreativePipelineState(TypedDict):
    # ── Frozen inputs (set once, never mutated by nodes) ──────────────────────
    topic: str
    spec: Any                       # CreativeSpec
    brand: dict                     # filtered by spec.use_brand inside nodes
    policy_brand: dict              # always unfiltered; used for policy decisions
    style: Optional[str]
    recent_subjects: list[str]
    logo_bytes: Optional[bytes]
    product_image: Optional[bytes]
    screenshot_bytes: Optional[bytes]
    user_prompt: str
    platforms: list[str]
    base_image_in: Optional[bytes]  # caller-supplied base (re-render / recipe path)
    on_base_ready: Optional[Any]    # callback for creative_sets recipe persistence

    # ── BriefAnalyzer (Phase 4 — LLM-based, replaces regex classifiers) ───────
    clean_topic: str
    campaign_intent: str            # attract | thought_leadership | product_launch | announce | general
    allow_people: bool              # True → people are appropriate for this brief
    is_saas: bool                   # True → digital/SaaS brand context

    # ── ArtDirector (uses clean_topic + qa_feedback on retry) ─────────────────
    concept: Optional[Any]          # VisualConcept
    copy: Any                       # OverlayCopy

    # ── PromptBuilder (pure function node) ────────────────────────────────────
    image_prompt: str               # compile_image_prompt output (full concept prompt)
    negative_prompt: Optional[str]  # built from concept.avoid + base negatives
    generation_prompt: str          # prompt actually sent to image provider

    # ── ImageGenerator (IO node — generates + picks best candidate) ───────────
    base_image: Optional[bytes]     # best-scoring raw image bytes
    provider: str                   # "gemini" | "bedrock"
    model_id: str

    # ── QAChecker / retry loop ────────────────────────────────────────────────
    qa_feedback: list[str]          # issues from last vision check → fed to ArtDirector
    qa_passed: bool                 # True → route to Compositor; False → retry ArtDirector
    iteration: int                  # incremented each time we re-enter ArtDirector; max 1

    # ── Compositor → final output ─────────────────────────────────────────────
    results: dict                   # platform_key → CreativeResult
    warnings: list[str]
