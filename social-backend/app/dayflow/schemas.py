from __future__ import annotations

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.dayflow.models import MAX_SYNC_BATCH

TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"

Priority = Literal["low", "medium", "high"]
RepeatType = Literal["none", "daily", "weekdays", "weekends", "weekly", "custom"]
TaskStatus = Literal["pending", "completed", "skipped", "missed"]
GoalStatus = Literal["active", "completed", "archived"]
Theme = Literal["system", "light", "dark"]
ResourceName = Literal["categories", "series", "tasks", "goals", "reviews"]


def _date_key(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    date.fromisoformat(value[:10])
    return value[:10]


class _Record(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    id: Optional[str] = Field(default=None, min_length=1, max_length=64)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

    @model_validator(mode="after")
    def validate_schedule(self):
        for field in ("start_date", "scheduled_date", "review_date"):
            if hasattr(self, field) and not getattr(self, field):
                raise ValueError(f"{field} is required")
        start = getattr(self, "start_time", None)
        end = getattr(self, "end_time", None)
        if start and end and end <= start:
            raise ValueError("end_time must be later than start_time; overnight tasks are not supported")
        days = getattr(self, "repeat_days", [])
        if any(day < 0 or day > 6 for day in days):
            raise ValueError("repeat_days must be weekday numbers 0 to 6")
        if hasattr(self, "repeat_days"):
            self.repeat_days = sorted(set(days))
        if getattr(self, "repeat_type", None) == "custom" and not days:
            raise ValueError("custom recurrence needs at least one weekday")
        until = getattr(self, "until_date", None)
        if until and until < getattr(self, "start_date", until):
            raise ValueError("until_date must not precede start_date")
        return self


class CategoryIn(_Record):
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(min_length=1, max_length=16)
    is_default: bool = False


class SeriesIn(_Record):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=4000)
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: Optional[str] = Field(default=None, pattern=TIME_PATTERN)
    category_id: Optional[str] = Field(default=None, max_length=64)
    goal_id: Optional[str] = Field(default=None, max_length=64)
    priority: Priority = "medium"
    repeat_type: RepeatType
    repeat_days: list[int] = Field(default_factory=list, max_length=7)
    reminder_minutes: Optional[int] = Field(default=None, ge=0, le=10080)
    reminder_enabled: bool = True
    anytime: bool = False
    start_date: str
    until_date: Optional[str] = None
    exceptions: list[str] = Field(default_factory=list, max_length=3660)

    @field_validator("start_date", "until_date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        return _date_key(value)

    @field_validator("repeat_days")
    @classmethod
    def _weekdays(cls, value: list[int]) -> list[int]:
        if any(day < 0 or day > 6 for day in value):
            raise ValueError("repeat_days must be weekday numbers 0 (Sunday) to 6 (Saturday)")
        return sorted(set(value))

    @field_validator("exceptions")
    @classmethod
    def _exception_dates(cls, value: list[str]) -> list[str]:
        return sorted({_date_key(item) for item in value if item})


class TaskIn(_Record):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=4000)
    scheduled_date: str
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: Optional[str] = Field(default=None, pattern=TIME_PATTERN)
    category_id: Optional[str] = Field(default=None, max_length=64)
    goal_id: Optional[str] = Field(default=None, max_length=64)
    series_id: Optional[str] = Field(default=None, max_length=64)
    priority: Priority = "medium"
    status: TaskStatus = "pending"
    repeat_type: RepeatType = "none"
    repeat_days: list[int] = Field(default_factory=list, max_length=7)
    reminder_minutes: Optional[int] = Field(default=None, ge=0, le=10080)
    reminder_enabled: bool = True
    anytime: bool = False
    completed_at: Optional[str] = None

    @field_validator("scheduled_date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        return _date_key(value)


class GoalIn(_Record):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=4000)
    category_id: Optional[str] = Field(default=None, max_length=64)
    target_date: Optional[str] = None
    status: GoalStatus = "active"
    completed_at: Optional[str] = None

    @field_validator("target_date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        return _date_key(value)


class ReviewIn(_Record):
    review_date: str
    went_well: Optional[str] = Field(default=None, max_length=4000)
    could_improve: Optional[str] = Field(default=None, max_length=4000)
    tomorrow_priority: Optional[str] = Field(default=None, max_length=4000)
    productivity_percent: float = Field(default=0, ge=0, le=100)
    completed_count: int = Field(default=0, ge=0)
    missed_count: int = Field(default=0, ge=0)
    skipped_count: int = Field(default=0, ge=0)

    @field_validator("review_date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        return _date_key(value)


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    notifications_enabled: bool = True
    notify_before: bool = True
    notify_at_time: bool = True
    default_reminder_minutes: int = Field(default=15, ge=0, le=10080)
    start_of_day: str = Field(default="06:00", pattern=TIME_PATTERN)
    end_of_day: str = Field(default="22:00", pattern=TIME_PATTERN)
    week_starts_on: Literal[0, 1] = 1
    theme: Theme = "system"
    display_name: str = Field(default="", max_length=80)
    updated_at: Optional[str] = None

    @model_validator(mode="after")
    def validate_day(self):
        if self.end_of_day <= self.start_of_day:
            raise ValueError("end_of_day must be later than start_of_day")
        return self


class ProfileIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    display_name: str = Field(default="", max_length=80)
    timezone: Optional[str] = Field(default=None, max_length=64)


RESOURCE_SCHEMAS: dict[str, type[_Record]] = {
    "categories": CategoryIn,
    "series": SeriesIn,
    "tasks": TaskIn,
    "goals": GoalIn,
    "reviews": ReviewIn,
}


class DeletionIn(BaseModel):
    resource: ResourceName
    id: str = Field(min_length=1, max_length=64)
    deleted_at: Optional[str] = None


class SyncPushIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    categories: list[CategoryIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)
    series: list[SeriesIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)
    tasks: list[TaskIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)
    goals: list[GoalIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)
    reviews: list[ReviewIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)
    settings: Optional[SettingsIn] = None
    deletions: list[DeletionIn] = Field(default_factory=list, max_length=MAX_SYNC_BATCH)


class SyncPushOut(BaseModel):
    server_time: str
    applied: int
    stale: list[dict[str, str]]


class GoalProgressOut(BaseModel):
    total: int
    completed: int
    skipped: int
    percent: int


# ── AI planner ────────────────────────────────────────────────────────────────


class BusySlotIn(BaseModel):
    date: str
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: Optional[str] = Field(default=None, pattern=TIME_PATTERN)

    @field_validator("date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        result = _date_key(value)
        if not result:
            raise ValueError("date is required")
        return result

    @model_validator(mode="after")
    def validate_times(self):
        if self.end_time and self.end_time <= self.start_time:
            raise ValueError("end_time must be later than start_time")
        return self


class AiPlanIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    prompt: str = Field(min_length=3, max_length=2000)
    start_date: str
    horizon_days: int = Field(default=14, ge=1, le=90)
    timezone: Optional[str] = Field(default=None, max_length=64)
    day_start: str = Field(default="06:00", pattern=TIME_PATTERN)
    day_end: str = Field(default="22:00", pattern=TIME_PATTERN)
    categories: list[str] = Field(default_factory=list, max_length=40)
    busy_slots: list[BusySlotIn] = Field(default_factory=list, max_length=400)

    @field_validator("start_date")
    @classmethod
    def _date_fields(cls, value: Optional[str]) -> Optional[str]:
        result = _date_key(value)
        if not result:
            raise ValueError("start_date is required")
        return result

    @model_validator(mode="after")
    def validate_hours(self):
        if self.day_end <= self.day_start:
            raise ValueError("day_end must be later than day_start")
        return self


class AiGoalOut(BaseModel):
    title: str
    description: Optional[str] = None
    target_date: Optional[str] = None
    category: Optional[str] = None


class AiTaskOut(BaseModel):
    title: str
    description: Optional[str] = None
    date: str
    start_time: str
    end_time: Optional[str] = None
    anytime: bool = False
    priority: Priority = "medium"
    repeat_type: RepeatType = "none"
    repeat_days: list[int] = Field(default_factory=list)
    until_date: Optional[str] = None
    category: Optional[str] = None


class AiPlanOut(BaseModel):
    summary: str
    goal: AiGoalOut
    tasks: list[AiTaskOut]
    model_id: str
    warnings: list[str] = Field(default_factory=list)


class AiPlansIn(AiPlanIn):
    """One prompt that may describe several goals; horizon_days is the outer window, plan_days the length the user picked (if any)."""
    horizon_days: int = Field(default=90, ge=1, le=90)
    plan_days: Optional[int] = Field(default=None, ge=1, le=90)


class AiGoalPlanOut(BaseModel):
    summary: str
    goal: AiGoalOut
    tasks: list[AiTaskOut]
    warnings: list[str] = Field(default_factory=list)


class AiPlansOut(BaseModel):
    summary: str
    goals: list[AiGoalPlanOut]
    model_id: str
    warnings: list[str] = Field(default_factory=list)
