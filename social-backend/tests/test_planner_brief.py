from __future__ import annotations

import json

import pytest
from fastapi import HTTPException

from app.social.planner_brief import PlannerBriefSuggestions


@pytest.fixture()
def workspace(db):
    wid = "ws-brief"
    db.social_brand_voices.insert_one(
        {
            "workspace_id": wid,
            "brand_name": "Northstar",
            "target_audience": "Founders",
            "industry": "SaaS",
            "tones": ["professional"],
        }
    )
    db.social_posts.insert_one(
        {
            "id": "post-1",
            "workspace_id": wid,
            "status": "published",
            "title": "Launch recap",
            "published_at": "2026-01-01T00:00:00Z",
            "created_at": "2026-01-01T00:00:00Z",
        }
    )
    db.social_post_platforms.insert_one(
        {"post_id": "post-1", "platform": "linkedin", "caption": "We shipped a calmer onboarding flow."}
    )
    return {"id": wid, "plan": "growth", "is_active": True}


def test_suggest_requires_brand(db, workspace):
    db.social_brand_voices.delete_many({})
    with pytest.raises(HTTPException) as exc:
        PlannerBriefSuggestions(db).suggest({**workspace, "owner_user_id": "user-1"}, {"id": "user-1"})
    assert exc.value.status_code == 422


def test_suggest_returns_brief(db, workspace, monkeypatch):
    def fake_parse(_raw):
        return {"brief": "Plan posts about onboarding lessons and founder routines.", "suggestedTone": "Friendly"}

    monkeypatch.setattr("app.social.planner_brief.enforce_ai_text_limit", lambda *args, **kwargs: None)

    def fake_chat(*args, **kwargs):
        class Msg:
            content = json.dumps(
                {"brief": "Plan posts about onboarding lessons and founder routines.", "suggestedTone": "Friendly"}
            )

        class Choice:
            message = Msg()

        class Resp:
            choices = [Choice()]

        return Resp()

    monkeypatch.setattr("app.social.ai.generator._get_llm", lambda: (None, "mock"))
    monkeypatch.setattr("app.social.ai.generator._chat_completion", lambda *args, **kwargs: fake_chat())
    monkeypatch.setattr("app.social.ai.generator._parse_json_content", fake_parse)
    monkeypatch.setattr("app.social.ai.generator._message_text", lambda msg: msg.content)

    db.workspace_members.insert_one(
        {"workspace_id": workspace["id"], "user_id": "user-1", "social_level": "editor"}
    )
    result = PlannerBriefSuggestions(db).suggest(workspace, {"id": "user-1"})
    assert "onboarding" in result["brief"].lower()
    assert result["suggestedTone"] == "Friendly"
    assert result["publishedCount"] == 1