from datetime import date, datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.dayflow.ai import validate_plan
from app.dayflow.schemas import AiPlanIn, SettingsIn, TaskIn
from app.dayflow.service import put_settings, upsert_record, wipe_user_data


@pytest.mark.parametrize("patch", [
    {"title": "   "}, {"scheduled_date": ""}, {"scheduled_date": "2026-02-30"},
    {"end_time": "08:00"}, {"repeat_days": [99]}, {"repeat_type": "custom", "repeat_days": []},
])
def test_invalid_task_contract(patch):
    with pytest.raises(ValidationError):
        TaskIn.model_validate({"title": "Task", "scheduled_date": "2026-12-21", "start_time": "09:00", **patch})


def test_valid_task_normalizes_title_and_days():
    result = TaskIn(title="  Work  ", scheduled_date="2026-12-21", start_time="09:00", repeat_days=[2, 1, 2])
    assert result.title == "Work"
    assert result.repeat_days == [1, 2]


def test_ai_checks_hours_conflicts_and_recurrence():
    start = date.today() + timedelta(days=2)
    later = start + timedelta(days=1)
    payload = AiPlanIn(prompt="Plan focused work", start_date=start.isoformat(), horizon_days=3,
        day_start="09:00", day_end="17:00", busy_slots=[{"date": later.isoformat(), "start_time": "10:00", "end_time": "11:00"}])
    def task(title, hour, **extra):
        return {"title": title, "date": start.isoformat(), "start_time": hour, **extra}
    result = validate_plan({"tasks": [task("Outside", "03:00"), task("Recurring conflict", "10:15", repeat_type="daily"),
        task("Valid", "12:00"), task("Draft conflict", "12:15"), task("Adjacent", "12:30")]}, payload)
    assert [item["title"] for item in result["tasks"]] == ["Valid", "Adjacent"]
    assert len(result["warnings"]) == 3


def test_ai_repeating_task_starts_at_next_occurrence_when_first_has_passed():
    yesterday = datetime.now(timezone.utc).date() - timedelta(days=1)
    payload = AiPlanIn(prompt="Habit", start_date=yesterday.isoformat(), horizon_days=10, timezone="UTC", day_start="00:00", day_end="23:59")
    result = validate_plan({"tasks": [
        {"title": "Walk", "date": yesterday.isoformat(), "start_time": "12:00", "repeat_type": "daily"},
        {"title": "One-off", "date": yesterday.isoformat(), "start_time": "12:00"},
    ]}, payload)
    assert [item["title"] for item in result["tasks"]] == ["Walk"]
    assert result["tasks"][0]["date"] > yesterday.isoformat()
    assert len(result["warnings"]) == 1


def test_ai_anytime_goals_need_no_time_and_block_no_slots():
    today = datetime.now(timezone.utc).date()
    payload = AiPlanIn(prompt="Habits", start_date=today.isoformat(), horizon_days=7, timezone="UTC",
        day_start="09:00", day_end="17:00", busy_slots=[{"date": today.isoformat(), "start_time": "09:00", "end_time": "17:00"}])
    result = validate_plan({"tasks": [
        {"title": "Drink water", "date": today.isoformat(), "anytime": True, "start_time": None, "end_time": "10:00", "repeat_type": "daily"},
        {"title": "Read", "date": today.isoformat(), "anytime": "true"},
    ]}, payload)
    assert [(item["title"], item["anytime"], item["start_time"], item["end_time"]) for item in result["tasks"]] == [
        ("Drink water", True, "00:00", None), ("Read", True, "00:00", None),
    ]
    # Anytime goals start today even though the whole day is booked, and leave the slots free for timed goals.
    assert result["tasks"][0]["date"] == today.isoformat() and not result["warnings"]


def test_anytime_flag_is_part_of_the_task_contract():
    assert TaskIn(title="Read", scheduled_date="2026-12-21", start_time="00:00", anytime=True).anytime is True
    assert TaskIn(title="Read", scheduled_date="2026-12-21", start_time="09:00").anytime is False


@pytest.mark.parametrize("tasks", [42, {}, "bad", None])
def test_ai_malformed_array_is_controlled(tasks):
    payload = AiPlanIn(prompt="Work plan", start_date=(date.today() + timedelta(days=1)).isoformat())
    result = validate_plan({"tasks": tasks}, payload)
    assert result["tasks"] == []
    assert result["warnings"]


def test_settings_reset_is_published(db):
    put_settings(db, "user", SettingsIn(theme="dark"))
    wipe_user_data(db, "user")
    record = db["dayflow_settings"].find_one({"user_id": "user"})
    assert record["theme"] == "system"
    assert record["server_updated_at"]


def test_concurrent_newer_write_is_not_overwritten(db, monkeypatch):
    payload = {"id": "task", "title": "Original", "scheduled_date": "2026-12-21", "start_time": "09:00", "updated_at": "2026-12-20T09:00:00Z"}
    upsert_record(db, "user", "tasks", payload)
    collection = db["dayflow_tasks"]
    original_replace = collection.replace_one
    def racing_replace(query, replacement, **kwargs):
        collection.update_one({"user_id": "user", "id": "task"}, {"$set": {"title": "Concurrent", "updated_at": "2026-12-20T12:00:00.000000Z"}})
        return original_replace(query, replacement, **kwargs)
    monkeypatch.setattr(collection, "replace_one", racing_replace)
    result, applied = upsert_record(db, "user", "tasks", {**payload, "title": "Losing", "updated_at": "2026-12-20T10:00:00Z"})
    assert not applied
    assert result["title"] == "Concurrent"