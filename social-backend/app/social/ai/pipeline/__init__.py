"""Creative pipeline v2 — LangGraph multi-agent system.

Enable with: IMAGE_PIPELINE_VERSION=v2 in .env

Graph: BriefAnalyzer → ArtDirector → PromptBuilder → ImageGenerator
       → QAChecker → (retry ArtDirector max 1× | Compositor) → END
"""
from app.social.ai.pipeline.run import run_pipeline

__all__ = ["run_pipeline"]
