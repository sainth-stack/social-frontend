import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from app.core.mongo_utils import utcnow
from app.social.weekly_suggestions import WeeklySuggestions, week_dates


@pytest.fixture()
def weekly(db):
    workspace = {"id": "weekly-workspace", "owner_user_id": "owner", "name": "A real brand", "plan": "starter"}
    db.workspaces.insert_one(workspace)
    db.social_brand_voices.insert_one({"workspace_id": workspace["id"], "brand_name": "Ceramic", "industry": "Lighting", "target_audience": "Design teams", "words_to_avoid": ["cheap"]})
    db.social_settings.insert_one({"workspace_id": workspace["id"], "timezone": "Asia/Kolkata"})
    db.social_accounts.insert_one({"id": "weekly-account", "workspace_id": workspace["id"], "platform": "linkedin", "platform_account_id": "weekly-page", "is_active": True, "access_token_enc": "test-token"})
    for index in range(3):
        db.social_posts.insert_one({"id": f"post-{index}", "workspace_id": workspace["id"], "status": "published", "title": f"Lighting lesson {index}", "published_at": utcnow() - timedelta(days=index), "created_at": utcnow()})
        db.social_post_platforms.insert_one({"id": f"pp-{index}", "post_id": f"post-{index}", "platform": "linkedin", "caption": f"A genuine lesson about ceramic lighting {index}"})
    return WeeklySuggestions(db), workspace, {"id": "owner"}


def stub_model(monkeypatch, fn=None):
    import app.social.ai.generator as generator

    seen = []

    def completion(client, **kwargs):
        seen.append(kwargs)
        source = json.loads(kwargs["messages"][1]["content"])
        if fn:
            return fn(source)
        ideas = [{"date": day, "topic": f"Useful lighting idea {index}", "angle": "Explain one useful material or lighting choice from your work.", "reason": "Build on the earlier lighting lesson.", "platform": "linkedin", "format": "caption", "sourcePostIds": ["post-0"]} for index, day in enumerate(source["openDates"])]
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps({"ideas": ideas})))])

    monkeypatch.setattr(generator, "_get_llm", lambda: (None, "fake-model"))
    monkeypatch.setattr(generator, "_chat_completion", completion)
    return seen


def test_next_week_uses_workspace_timezone_and_always_next_monday():
    now = datetime(2026, 12, 6, 23, 30, tzinfo=timezone.utc)
    assert week_dates("Asia/Kolkata", now)[0].isoformat() == "2026-12-14"
    assert week_dates("America/New_York", now)[0].isoformat() == "2026-12-07"
    with pytest.raises(HTTPException):
        week_dates("Not/A_Zone", now)


def test_get_never_generates_and_counts_distinct_published_posts(weekly):
    service, workspace, user = weekly
    service.db.social_post_platforms.insert_one({"id": "pp-facebook", "post_id": "post-0", "platform": "facebook", "caption": "Same post on another channel"})
    state = service.view(workspace, user)
    assert state["publishedCount"] == 3 and state["autoEligible"] is True
    assert service.db.plans_ai_usage.count_documents({}) == 0
    service.db.social_posts.update_one({"id": "post-2"}, {"$set": {"status": "draft"}})
    assert service.view(workspace, user)["eligible"] is False


def test_first_setup_generates_once_and_charges_entire_week_once(weekly, monkeypatch):
    service, workspace, user = weekly
    seen = stub_model(monkeypatch)
    result = service.generate(workspace, user, automatic=True)
    assert result["status"] == "ready" and len(result["ideas"]) == 7
    assert service.generate(workspace, user, automatic=True)["ideas"] == result["ideas"]
    assert service.generate(workspace, user)["ideas"] == result["ideas"]
    assert len(seen) == 1
    assert service.db.plans_ai_usage.count_documents({}) == 1
    assert service.db.plans_ai_usage.find_one({})["quantity"] == 1
    assert service.db.social_weekly_setup.find_one({})["completed"] is True
    assert "cheap" in seen[0]["messages"][1]["content"]
    assert "never claim an idea performs better" in seen[0]["messages"][0]["content"]


def test_next_week_after_setup_requires_manual_generation(weekly, monkeypatch):
    service, workspace, user = weekly
    service.db.social_weekly_setup.insert_one({"_id": workspace["id"], "completed": True})
    seen = stub_model(monkeypatch)
    assert service.view(workspace, user)["autoEligible"] is False
    assert service.generate(workspace, user, automatic=True)["status"] == "idle"
    assert seen == []
    assert service.generate(workspace, user)["status"] == "ready"
    assert len(seen) == 1


def test_processing_request_does_not_call_model_again(weekly, monkeypatch):
    service, workspace, user = weekly
    state = service.view(workspace, user)
    service.db.social_weekly_suggestions.insert_one({"_id": f"{workspace['id']}:{state['weekStart']}", "status": "processing", "lease_until": utcnow() + timedelta(minutes=3)})
    seen = stub_model(monkeypatch)
    assert service.generate(workspace, user)["status"] == "processing"
    assert seen == []


def test_failure_has_retry_no_fallback_and_no_usage(weekly, monkeypatch):
    service, workspace, user = weekly
    def fail(source):
        raise RuntimeError("offline")
    stub_model(monkeypatch, fail)
    with pytest.raises(HTTPException) as error:
        service.generate(workspace, user, automatic=True)
    assert error.value.status_code == 502
    assert service.view(workspace, user)["status"] == "failed"
    assert service.db.plans_ai_usage.count_documents({}) == 0
    stub_model(monkeypatch)
    assert service.generate(workspace, user)["status"] == "ready"


def test_open_dates_respect_scheduled_posts_blackouts_and_disabled_weekdays(weekly, monkeypatch):
    service, workspace, user = weekly
    start, _, _ = week_dates("Asia/Kolkata")
    monday_utc = datetime.combine(start, datetime.min.time(), timezone.utc)
    service.db.social_posts.insert_one({"id": "scheduled", "workspace_id": workspace["id"], "status": "scheduled", "scheduled_at": monday_utc, "title": "Existing launch"})
    service.db.social_settings.update_one({"workspace_id": workspace["id"]}, {"$set": {"blackout_dates": [(start + timedelta(days=1)).isoformat()], "default_posting_times": {"mon": ["09:00"], "tue": ["09:00"], "wed": [], "thu": ["09:00"], "fri": ["09:00"], "sat": ["09:00"], "sun": ["09:00"]}}})
    seen = stub_model(monkeypatch)
    result = service.generate(workspace, user)
    assert len(result["ideas"]) == 4
    assert all(idea["date"] >= (start + timedelta(days=3)).isoformat() for idea in result["ideas"])
    assert "Existing launch" in seen[0]["messages"][1]["content"]


def test_context_change_keeps_saved_ideas_without_new_charge(weekly, monkeypatch):
    service, workspace, user = weekly
    seen = stub_model(monkeypatch)
    previous = service.generate(workspace, user)
    service.db.social_brand_voices.update_one({"workspace_id": workspace["id"]}, {"$set": {"target_audience": "A new audience"}})
    current = service.view(workspace, user)
    assert current["contextChanged"] is True and current["ideas"] == previous["ideas"]
    service.generate(workspace, user)
    assert len(seen) == 1


def test_viewers_cannot_generate(weekly):
    service, workspace, user = weekly
    viewer = {"id": "viewer"}
    assert service.view(workspace, viewer)["canGenerate"] is False
    with pytest.raises(HTTPException) as error:
        service.generate(workspace, viewer)
    assert error.value.status_code == 403


def test_reentrant_request_reuses_processing_claim(weekly, monkeypatch):
    service, workspace, user = weekly
    observed = []
    def reply(source):
        observed.append(service.generate(workspace, user)["status"])
        ideas = [{"date": day, "topic": f"Distinct ceramic idea {index}", "angle": "Explain a ceramic lighting decision in detail.", "reason": "A continuation of a real earlier lesson.", "platform": "linkedin", "format": "caption", "sourcePostIds": []} for index, day in enumerate(source["openDates"])]
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps({"ideas": ideas})))])
    seen = stub_model(monkeypatch, reply)
    assert service.generate(workspace, user)["status"] == "ready"
    assert observed == ["processing"] and len(seen) == 1
    assert service.db.plans_ai_usage.count_documents({}) == 1


def test_invalid_model_dates_fail_without_charge(weekly, monkeypatch):
    service, workspace, user = weekly
    stub_model(monkeypatch, lambda source: SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{"ideas":[]}'))]))
    with pytest.raises(HTTPException):
        service.generate(workspace, user)
    assert service.db.plans_ai_usage.count_documents({}) == 0


def test_quota_failure_never_calls_model(weekly, monkeypatch):
    import app.social.limits as limits

    service, workspace, user = weekly
    seen = stub_model(monkeypatch)
    monkeypatch.setattr(limits, "enforce_ai_text_limit", Mock(side_effect=HTTPException(402, "Allowance reached")))
    with pytest.raises(HTTPException) as error:
        service.generate(workspace, user, automatic=True)
    assert error.value.status_code == 402 and seen == []
    assert service.db.social_weekly_suggestions.count_documents({}) == 0


def test_missing_weekdays_are_disabled_and_disconnected_accounts_are_not_targets(weekly):
    service, workspace, user = weekly
    service.db.social_settings.update_one({"workspace_id": workspace["id"]}, {"$set": {"default_posting_times": {"mon": ["09:00"]}}})
    assert service.view(workspace, user)["openDateCount"] == 1
    service.db.social_accounts.update_one({"id": "weekly-account"}, {"$set": {"is_active": False}})
    assert service.view(workspace, user)["eligible"] is False


def test_saved_ideas_are_preserved_but_revalidated_after_blackout(weekly, monkeypatch):
    service, workspace, user = weekly
    stub_model(monkeypatch)
    previous = service.generate(workspace, user)
    day = previous["ideas"][0]["date"]
    service.db.social_settings.update_one({"workspace_id": workspace["id"]}, {"$set": {"blackout_dates": [day]}})
    current = service.view(workspace, user)
    assert current["ideas"][0]["topic"] == previous["ideas"][0]["topic"]
    assert current["ideas"][0]["actionable"] is False


def test_weekly_routes_are_authenticated_and_return_saved_sets(client, db, monkeypatch):
    from app.core.config import settings

    registered = client.post(f"{settings.api_v1_prefix}/auth/register", json={"email": "weekly-routes@example.com", "password": "s3cret-pass"}).json()
    wid = registered["workspace"]["id"]
    base = f"{settings.api_v1_prefix}/workspaces/{wid}/social/dashboard/next-week"
    headers = {"Authorization": f"Bearer {registered['access_token']}"}
    assert client.get(base).status_code == 401
    state = client.get(base, headers=headers)
    assert state.status_code == 200 and state.json()["eligible"] is False
    assert client.post(base, headers=headers).status_code == 422