from __future__ import annotations

import base64
import hashlib
import json
from datetime import date, timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest

from app.core.config import settings
from app.core.mongo_utils import new_id, utcnow
from app.core.security import create_access_token

API = settings.api_v1_prefix


def _make_user(db, email: str) -> dict:
    user = {
        "id": new_id(),
        "email": email,
        "password_hash": "x",
        "full_name": email.split("@")[0],
        "is_active": True,
        "is_platform_admin": False,
        "created_at": utcnow(),
        "updated_at": utcnow(),
    }
    db["users"].insert_one(dict(user))
    return user


@pytest.fixture()
def alice(db):
    user = _make_user(db, "alice@example.com")
    return {"user": user, "headers": {"Authorization": f"Bearer {create_access_token(subject=user['id'])}"}}


@pytest.fixture()
def bob(db):
    user = _make_user(db, "bob@example.com")
    return {"user": user, "headers": {"Authorization": f"Bearer {create_access_token(subject=user['id'])}"}}


def _task(task_id: str, **overrides) -> dict:
    return {
        "id": task_id,
        "title": "Read 20 pages",
        "scheduled_date": "2026-12-21",
        "start_time": "07:00",
        "end_time": "07:30",
        "priority": "medium",
        "status": "pending",
        "updated_at": "2026-12-20T10:00:00.000Z",
        **overrides,
    }


def test_requires_auth(client):
    assert client.get(f"{API}/dayflow/sync").status_code == 401
    assert client.post(f"{API}/dayflow/ai/plan", json={}).status_code == 401


def test_record_crud_and_user_isolation(client, alice, bob):
    res = client.post(f"{API}/dayflow/categories", json={"id": "c1", "name": "Health", "color": "#22c55e"}, headers=alice["headers"])
    assert res.status_code == 201, res.text
    res = client.post(f"{API}/dayflow/tasks", json=_task("t1", category_id="c1"), headers=alice["headers"])
    assert res.status_code == 201, res.text
    assert "user_id" not in res.json()

    assert client.get(f"{API}/dayflow/tasks/t1", headers=alice["headers"]).status_code == 200
    assert client.get(f"{API}/dayflow/tasks/t1", headers=bob["headers"]).status_code == 404
    assert client.get(f"{API}/dayflow/categories", headers=bob["headers"]).json() == []

    # Same client id for a different user must not collide with Alice's record.
    res = client.post(f"{API}/dayflow/tasks", json=_task("t1", title="Bob task"), headers=bob["headers"])
    assert res.status_code == 201
    assert client.get(f"{API}/dayflow/tasks/t1", headers=alice["headers"]).json()["title"] == "Read 20 pages"

    res = client.put(
        f"{API}/dayflow/tasks/t1",
        json=_task("t1", status="completed", updated_at="2026-12-20T11:00:00.000Z"),
        headers=alice["headers"],
    )
    assert res.json()["applied"] is True
    assert res.json()["status"] == "completed"

    assert client.delete(f"{API}/dayflow/tasks/t1", headers=alice["headers"]).status_code == 204
    assert client.get(f"{API}/dayflow/tasks/t1", headers=alice["headers"]).status_code == 404
    assert client.get(f"{API}/dayflow/tasks/t1", headers=bob["headers"]).status_code == 200


def test_validation_errors_are_422(client, alice):
    res = client.post(f"{API}/dayflow/tasks", json=_task("bad", start_time="25:00"), headers=alice["headers"])
    assert res.status_code == 422
    res = client.post(
        f"{API}/dayflow/series",
        json={"id": "s1", "title": "Gym", "start_time": "06:00", "repeat_type": "custom", "repeat_days": [7], "start_date": "2026-12-21"},
        headers=alice["headers"],
    )
    assert res.status_code == 422


def test_task_filters(client, alice):
    for idx, (day, status) in enumerate([("2026-12-20", "completed"), ("2026-12-21", "pending"), ("2026-12-28", "completed")]):
        client.post(f"{API}/dayflow/tasks", json=_task(f"t{idx}", scheduled_date=day, status=status), headers=alice["headers"])
    res = client.get(f"{API}/dayflow/tasks", params={"from": "2026-12-20", "to": "2026-12-26"}, headers=alice["headers"])
    assert [row["id"] for row in res.json()] == ["t0", "t1"]
    res = client.get(f"{API}/dayflow/tasks", params={"status": "completed"}, headers=alice["headers"])
    assert {row["id"] for row in res.json()} == {"t0", "t2"}


def test_goal_progress(client, alice):
    client.post(f"{API}/dayflow/goals", json={"id": "g1", "title": "Run a 10k"}, headers=alice["headers"])
    for idx, status in enumerate(["completed", "completed", "pending", "skipped"]):
        client.post(f"{API}/dayflow/tasks", json=_task(f"t{idx}", goal_id="g1", status=status), headers=alice["headers"])
    goals = client.get(f"{API}/dayflow/goals", headers=alice["headers"]).json()
    assert goals[0]["progress"] == {"total": 4, "completed": 2, "skipped": 1, "percent": 67}

    # Deleting a goal keeps its tasks but unlinks them.
    assert client.delete(f"{API}/dayflow/goals/g1", headers=alice["headers"]).status_code == 204
    assert client.get(f"{API}/dayflow/tasks/t0", headers=alice["headers"]).json()["goal_id"] is None


def test_sync_push_pull_last_write_wins_and_deletions(client, alice):
    push = {
        "categories": [{"id": "c1", "name": "Work", "color": "#000000", "updated_at": "2026-12-20T09:00:00Z"}],
        "tasks": [_task("t1"), _task("t2", start_time="00:00", end_time=None, anytime=True)],
        "settings": {"week_starts_on": 0, "theme": "dark", "updated_at": "2026-12-20T09:00:00Z"},
    }
    res = client.post(f"{API}/dayflow/sync", json=push, headers=alice["headers"])
    assert res.status_code == 200, res.text
    assert res.json()["applied"] == 4
    first_pull = client.get(f"{API}/dayflow/sync", headers=alice["headers"]).json()
    assert {row["id"] for row in first_pull["tasks"]} == {"t1", "t2"}
    assert {row["id"]: row["anytime"] for row in first_pull["tasks"]} == {"t1": False, "t2": True}
    assert first_pull["settings"]["theme"] == "dark"
    since = first_pull["server_time"]

    # An older edit from another device loses; a newer one wins.
    res = client.post(
        f"{API}/dayflow/sync",
        json={"tasks": [_task("t1", title="Old", updated_at="2026-12-20T08:00:00Z"), _task("t2", title="New", updated_at="2026-12-20T12:00:00+00:00")]},
        headers=alice["headers"],
    )
    assert res.json()["stale"] == [{"resource": "tasks", "id": "t1"}]

    res = client.post(
        f"{API}/dayflow/sync",
        json={"deletions": [{"resource": "categories", "id": "c1", "deleted_at": "2026-12-20T13:00:00Z"}]},
        headers=alice["headers"],
    )
    assert res.json()["applied"] == 1

    delta = client.get(f"{API}/dayflow/sync", params={"since": since}, headers=alice["headers"]).json()
    assert [row["id"] for row in delta["tasks"]] == ["t2"]
    assert delta["tasks"][0]["title"] == "New"
    assert delta["categories"][0]["deleted_at"] is not None
    assert delta["settings"] is None


def test_wipe_marks_everything_deleted(client, alice, bob):
    categories = [
        {"id": "default-work", "name": "Work", "color": "#000000", "is_default": True},
        {"id": "c-custom", "name": "Gym", "color": "#111111"},
    ]
    client.post(f"{API}/dayflow/sync", json={"tasks": [_task("t1")], "categories": categories}, headers=alice["headers"])
    client.post(f"{API}/dayflow/sync", json={"tasks": [_task("t1")]}, headers=bob["headers"])
    assert client.delete(f"{API}/dayflow/data", headers=alice["headers"]).status_code == 204
    pulled = client.get(f"{API}/dayflow/sync", headers=alice["headers"]).json()
    assert all(row["deleted_at"] for row in pulled["tasks"])
    by_id = {row["id"]: row for row in pulled["categories"]}
    assert by_id["default-work"]["deleted_at"] is None
    assert by_id["c-custom"]["deleted_at"] is not None
    assert client.get(f"{API}/dayflow/tasks", headers=bob["headers"]).json()[0]["id"] == "t1"


def test_settings_and_profile(client, alice):
    assert client.get(f"{API}/dayflow/settings", headers=alice["headers"]).json()["week_starts_on"] == 1
    res = client.put(f"{API}/dayflow/settings", json={"theme": "light", "default_reminder_minutes": 5}, headers=alice["headers"])
    assert res.json()["theme"] == "light"
    res = client.put(f"{API}/dayflow/profile", json={"display_name": "Ali", "timezone": "Asia/Kolkata"}, headers=alice["headers"])
    assert res.json() == {
        "user_id": alice["user"]["id"],
        "email": "alice@example.com",
        "full_name": "alice",
        "display_name": "Ali",
        "timezone": "Asia/Kolkata",
    }


# ── Google sign-in for the mobile app ────────────────────────────────────────


@pytest.fixture()
def google_enabled(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    monkeypatch.setattr(settings, "google_redirect_uri", "http://testserver/api/v1/auth/google/callback")
    monkeypatch.setattr(settings, "frontend_url", "http://localhost:3000")


def _pkce() -> tuple[str, str]:
    verifier = base64.urlsafe_b64encode(b"v" * 48).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def test_mobile_google_requires_challenge(google_enabled, client):
    assert client.get(f"{API}/auth/google/url", params={"client": "dayflow"}).status_code == 400
    assert client.get(f"{API}/auth/google/url", params={"client": "evil"}).status_code == 400


def test_mobile_google_redirects_to_app_with_one_time_code(google_enabled, client, alice, monkeypatch):
    import app.auth.router as auth_router

    verifier, challenge = _pkce()
    url = client.get(f"{API}/auth/google/url", params={"client": "dayflow", "code_challenge": challenge}).json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]

    def fake_complete(db, code, state_value):
        from app.auth.google import verify_google_state

        verify_google_state(state_value)
        return alice["user"], "jwt-not-in-url", False

    monkeypatch.setattr(auth_router, "complete_google_sign_in", fake_complete)
    res = client.get(f"{API}/auth/google/callback", params={"code": "g-code", "state": state}, follow_redirects=False)
    assert res.status_code == 307
    location = res.headers["location"]
    assert location.startswith("dayflow://google-auth?code=")
    assert "jwt-not-in-url" not in location
    one_time = parse_qs(urlparse(location).query)["code"][0]

    bad = client.post(f"{API}/auth/google/exchange", json={"code": one_time, "code_verifier": "x" * 43})
    assert bad.status_code == 400
    # A failed attempt burns the code so it cannot be brute-forced.
    assert client.post(f"{API}/auth/google/exchange", json={"code": one_time, "code_verifier": verifier}).status_code == 400


def test_mobile_google_exchange_success(google_enabled, client, alice, monkeypatch):
    import app.auth.router as auth_router

    verifier, challenge = _pkce()
    url = client.get(f"{API}/auth/google/url", params={"client": "dayflow", "code_challenge": challenge}).json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    monkeypatch.setattr(auth_router, "complete_google_sign_in", lambda db, code, s: (alice["user"], "jwt", True))
    location = client.get(f"{API}/auth/google/callback", params={"code": "g", "state": state}, follow_redirects=False).headers["location"]
    one_time = parse_qs(urlparse(location).query)["code"][0]
    res = client.post(f"{API}/auth/google/exchange", json={"code": one_time, "code_verifier": verifier})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["access_token"]
    assert body["user"]["email"] == "alice@example.com"
    assert client.post(f"{API}/auth/google/exchange", json={"code": one_time, "code_verifier": verifier}).status_code == 400


def test_mobile_google_error_returns_to_app(google_enabled, client):
    _, challenge = _pkce()
    url = client.get(f"{API}/auth/google/url", params={"client": "dayflow", "code_challenge": challenge}).json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    res = client.get(f"{API}/auth/google/callback", params={"error": "access_denied", "state": state}, follow_redirects=False)
    assert res.headers["location"].startswith("dayflow://google-auth?error=")


def test_web_google_redirect_unchanged(google_enabled, client, alice, monkeypatch):
    import app.auth.router as auth_router

    url = client.get(f"{API}/auth/google/url").json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    monkeypatch.setattr(auth_router, "complete_google_sign_in", lambda db, code, s: (alice["user"], "jwt", False))
    location = client.get(f"{API}/auth/google/callback", params={"code": "g", "state": state}, follow_redirects=False).headers["location"]
    assert location == "http://localhost:3000/auth/google/callback?token=jwt"


# ── AI planner ───────────────────────────────────────────────────────────────


class _FakeLLM:
    def __init__(self, replies: list[str]) -> None:
        self.replies = list(replies)
        self.calls: list[dict] = []
        self.chat = SimpleNamespace(completions=self)

    def create(self, **kwargs):
        self.calls.append(kwargs)
        content = self.replies.pop(0)
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])


def _plan_payload(**overrides) -> dict:
    return {
        "prompt": "Help me prepare for a half marathon in 4 weeks",
        "start_date": "2026-12-21",
        "horizon_days": 28,
        "categories": ["Health", "Work"],
        **overrides,
    }


def test_ai_plan_validates_model_output(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    start = date(2026, 12, 21)
    reply = {
        "summary": "Build up mileage gradually.",
        "goal": {"title": "Half marathon ready", "target_date": "2027-01-17", "category": "health"},
        "tasks": [
            {"title": "Easy run", "date": "2026-12-22", "start_time": "6:30", "end_time": "07:15", "priority": "high",
             "repeat_type": "custom", "repeat_days": [2, 4, 9], "until_date": "2027-06-01", "category": "Health"},
            {"title": "Long run", "date": "2026-12-27", "start_time": "07:00", "end_time": "06:00", "repeat_type": "weekly", "category": "Fun"},
            {"title": "Past task", "date": "2026-12-01", "start_time": "07:00"},
            {"title": "Bad time", "date": "2026-12-23", "start_time": "7am"},
            {"title": "", "date": "2026-12-23", "start_time": "07:00"},
        ],
    }
    fake = _FakeLLM([f"```json\n{json.dumps(reply)}\n```"])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)

    res = client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(), headers=alice["headers"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["goal"] == {"title": "Half marathon ready", "description": None, "target_date": "2027-01-17", "category": "Health"}
    assert [task["title"] for task in body["tasks"]] == ["Easy run", "Long run"]
    easy, long_run = body["tasks"]
    assert easy["start_time"] == "06:30"
    assert easy["repeat_days"] == [2, 4]
    assert easy["until_date"] == (start + timedelta(days=27)).isoformat()
    assert long_run["end_time"] is None
    assert long_run["repeat_days"] == [0]
    assert long_run["category"] is None
    assert body["model_id"] == settings.dayflow_bedrock_model_id
    assert "half marathon" in fake.calls[0]["messages"][1]["content"]


def test_ai_plan_retries_once_then_fails_cleanly(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    fake = _FakeLLM(["Sorry, I can't.", json.dumps({"goal": {"title": "x"}, "tasks": []})])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(), headers=alice["headers"])
    assert res.status_code == 502
    assert len(fake.calls) == 2


def test_ai_plan_provider_unavailable(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    def broken():
        raise RuntimeError("AWS credentials are not configured")

    monkeypatch.setattr(ai, "_llm_client", broken)
    res = client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(), headers=alice["headers"])
    assert res.status_code == 503


def test_ai_plan_retries_transient_provider_failure(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    reply = {"goal": {"title": "Spanish basics"}, "tasks": [{"title": "Lesson", "date": "2026-12-22", "start_time": "19:00"}]}
    fake = _FakeLLM([json.dumps(reply)])
    original = fake.create
    failures = iter([RuntimeError("Bedrock request failed: Connection was closed")])

    def flaky(**kwargs):
        error = next(failures, None)
        if error:
            raise error
        return original(**kwargs)

    fake.chat = SimpleNamespace(completions=SimpleNamespace(create=flaky))
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(), headers=alice["headers"])
    assert res.status_code == 200, res.text
    assert res.json()["tasks"][0]["title"] == "Lesson"


def test_ai_plan_rate_limited_per_user(client, alice, bob, monkeypatch):
    import app.dayflow.ai as ai

    monkeypatch.setattr(settings, "dayflow_ai_plans_per_hour", 2)
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    reply = json.dumps({"goal": {"title": "g"}, "tasks": [{"title": "t", "date": tomorrow, "start_time": "08:00"}]})
    monkeypatch.setattr(ai, "_llm_client", lambda: _FakeLLM([reply]))
    payload = _plan_payload(start_date=tomorrow)
    for _ in range(2):
        assert client.post(f"{API}/dayflow/ai/plan", json=payload, headers=alice["headers"]).status_code == 200
    assert client.post(f"{API}/dayflow/ai/plan", json=payload, headers=alice["headers"]).status_code == 429
    assert client.post(f"{API}/dayflow/ai/plan", json=payload, headers=bob["headers"]).status_code == 200


def test_ai_plan_input_limits(client, alice):
    assert client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(prompt="x" * 2001), headers=alice["headers"]).status_code == 422
    assert client.post(f"{API}/dayflow/ai/plan", json=_plan_payload(horizon_days=120), headers=alice["headers"]).status_code == 422


def _plans_payload(start: date, **overrides) -> dict:
    return {"prompt": "Run a 10K and learn Spanish", "start_date": start.isoformat(), "horizon_days": 30, "categories": ["Health", "Learning"],
            "day_start": "06:00", "day_end": "22:00", "busy_slots": [{"date": (start + timedelta(days=1)).isoformat(), "start_time": "07:00", "end_time": "08:00"}], **overrides}


def test_ai_plans_builds_several_goals_without_overlaps(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    start = date.today() + timedelta(days=2)
    day = lambda offset: (start + timedelta(days=offset)).isoformat()
    reply = {
        "summary": "Two goals.",
        "goals": [
            {"goal": {"title": "Run a 10K", "category": "health"}, "tasks": [
                {"title": "Easy run", "date": day(0), "start_time": "07:00", "end_time": "07:45", "repeat_type": "weekly", "repeat_days": []},
                {"title": "Clashes with busy slot", "date": day(1), "start_time": "07:30"},
            ]},
            {"goal": {"title": "Learn Spanish", "category": "Learning"}, "tasks": [
                {"title": "Clashes with easy run", "date": day(7), "start_time": "07:15"},
                {"title": "Lesson", "date": day(0), "start_time": "19:00", "end_time": "19:30", "repeat_type": "daily", "until_date": day(5)},
            ]},
            {"goal": {"title": "Stretch"}, "tasks": [{"title": "Stretch", "date": day(1), "start_time": "07:30"}]},
            {"goal": {"title": "Impossible"}, "tasks": [{"title": "Longer than the day", "date": day(3), "start_time": "05:00", "end_time": "23:00"}]},
            {"goal": {"title": "run a 10k"}, "tasks": [{"title": "Duplicate goal", "date": day(2), "start_time": "12:00"}]},
            {"goal": {"title": "Empty"}, "tasks": []},
        ],
    }
    fake = _FakeLLM([json.dumps(reply)])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(start, plan_days=14), headers=alice["headers"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert [plan["goal"]["title"] for plan in body["goals"]] == ["Run a 10K", "Learn Spanish", "Stretch"]
    assert body["goals"][0]["goal"]["category"] == "Health"
    [run] = body["goals"][0]["tasks"]
    assert run["title"] == "Easy run" and run["repeat_days"] == [(start.weekday() + 1) % 7]
    [moved] = body["goals"][1]["tasks"]
    assert moved["title"] == "Clashes with easy run" and moved["start_time"] == "07:45"
    [stretch] = body["goals"][2]["tasks"]
    assert stretch["start_time"] == "08:00"
    assert len(body["warnings"]) == 1 and body["warnings"][0].startswith("Longer than the day")
    context = fake.calls[0]["messages"][1]["content"]
    assert '"plan_days": 14' in context and '"local_time"' in context


def test_ai_plans_accepts_single_goal_shape_and_caps_goals(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    start = date.today() + timedelta(days=2)
    single = {"goal": {"title": "Read more"}, "tasks": [{"title": "Read", "date": start.isoformat(), "start_time": "21:00"}]}
    monkeypatch.setattr(ai, "_llm_client", lambda: _FakeLLM([json.dumps(single)]))
    body = client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(start), headers=alice["headers"]).json()
    assert [plan["goal"]["title"] for plan in body["goals"]] == ["Read more"]

    many = {"goals": [{"goal": {"title": f"Goal {index}"}, "tasks": [{"title": "Do it", "date": start.isoformat(), "start_time": f"{8 + index:02d}:00"}]} for index in range(7)]}
    monkeypatch.setattr(ai, "_llm_client", lambda: _FakeLLM([json.dumps(many)]))
    body = client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(start), headers=alice["headers"]).json()
    assert len(body["goals"]) == 5


def test_ai_plans_retries_then_fails_cleanly(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    fake = _FakeLLM(["not json", json.dumps({"goals": []})])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(date.today() + timedelta(days=2)), headers=alice["headers"])
    assert res.status_code == 502 and len(fake.calls) == 2
    assert client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(date.today(), plan_days=120), headers=alice["headers"]).status_code == 422


def test_ai_plans_retry_explains_rejected_tasks(client, alice, monkeypatch):
    import app.dayflow.ai as ai

    start = date.today() + timedelta(days=2)
    impossible = {"goals": [{"goal": {"title": "Marathon"}, "tasks": [{"title": "All-day run", "date": start.isoformat(), "start_time": "05:00", "end_time": "23:30"}]}]}
    usable = {"goals": [{"goal": {"title": "Marathon"}, "tasks": [{"title": "Long run", "date": start.isoformat(), "start_time": "06:00", "end_time": "08:00"}]}]}
    fake = _FakeLLM([json.dumps(impossible), json.dumps(usable)])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/ai/plans", json=_plans_payload(start), headers=alice["headers"])
    assert res.status_code == 200, res.text
    assert [task["title"] for task in res.json()["goals"][0]["tasks"]] == ["Long run"]
    assert "All-day run: has no free time" in fake.calls[1]["messages"][-1]["content"]
    assert client.post(f"{API}/dayflow/ai/plans", json={}).status_code == 401
