from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, Query, Response, status
from pymongo.database import Database

from app.auth.deps import get_current_user
from app.core.database import get_db
from app.dayflow import service
from app.dayflow.schemas import (
    GoalStatus,
    ProfileIn,
    SettingsIn,
    SyncPushIn,
    SyncPushOut,
    TaskStatus,
)

router = APIRouter(prefix="/dayflow", tags=["dayflow"])


# ── Sync ──────────────────────────────────────────────────────────────────────


@router.get("/sync")
def pull_sync(
    since: Optional[str] = Query(default=None, description="server_time from the previous pull"),
    db: Database = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    return service.pull_changes(db, user["id"], since)


@router.post("/sync", response_model=SyncPushOut)
def push_sync(
    payload: SyncPushIn,
    db: Database = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> dict[str, Any]:
    return service.push_changes(db, user["id"], payload)


@router.delete("/data", status_code=status.HTTP_204_NO_CONTENT)
def wipe_data(db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> Response:
    service.wipe_user_data(db, user["id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Settings & profile ───────────────────────────────────────────────────────


@router.get("/settings")
def read_settings(db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return service.get_settings(db, user["id"])


@router.put("/settings")
def write_settings(
    payload: SettingsIn, db: Database = Depends(get_db), user: dict = Depends(get_current_user)
) -> dict:
    doc, _ = service.put_settings(db, user["id"], payload)
    return doc


@router.get("/profile")
def read_profile(db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    return service.get_profile(db, user)


@router.put("/profile")
def write_profile(
    payload: ProfileIn, db: Database = Depends(get_db), user: dict = Depends(get_current_user)
) -> dict:
    return service.put_profile(db, user, payload.display_name, payload.timezone)


# ── Filtered lists ───────────────────────────────────────────────────────────


@router.get("/tasks")
def list_tasks(
    date_from: Optional[str] = Query(default=None, alias="from"),
    date_to: Optional[str] = Query(default=None, alias="to"),
    status_filter: Optional[TaskStatus] = Query(default=None, alias="status"),
    goal_id: Optional[str] = Query(default=None),
    db: Database = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> list[dict]:
    return service.list_tasks(
        db, user["id"], date_from=date_from, date_to=date_to, status_filter=status_filter, goal_id=goal_id
    )


@router.get("/goals")
def list_goals(
    status_filter: Optional[GoalStatus] = Query(default=None, alias="status"),
    db: Database = Depends(get_db),
    user: dict = Depends(get_current_user),
) -> list[dict]:
    return service.list_goals_with_progress(db, user["id"], status_filter)


@router.get("/goals/{record_id}/progress")
def goal_progress(record_id: str, db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
    goal = service.get_record(db, user["id"], "goals", record_id)
    tasks = service.list_records(db, user["id"], "tasks", filters={"goal_id": record_id})
    return {**goal, "progress": service.goal_progress(tasks)}


# ── Record endpoints (one set per resource) ──────────────────────────────────


def _register(resource: str, *, with_list: bool) -> None:
    if with_list:

        @router.get(f"/{resource}", name=f"list_{resource}")
        def list_all(db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> list[dict]:
            return service.list_records(db, user["id"], resource)

    @router.get(f"/{resource}/{{record_id}}", name=f"get_{resource}")
    def get_one(record_id: str, db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> dict:
        return service.get_record(db, user["id"], resource, record_id)

    @router.post(f"/{resource}", name=f"create_{resource}", status_code=status.HTTP_201_CREATED)
    def create(
        payload: dict[str, Any] = Body(...),
        db: Database = Depends(get_db),
        user: dict = Depends(get_current_user),
    ) -> dict:
        doc, _ = service.upsert_record(db, user["id"], resource, payload)
        return doc

    @router.put(f"/{resource}/{{record_id}}", name=f"update_{resource}")
    def update(
        record_id: str,
        payload: dict[str, Any] = Body(...),
        db: Database = Depends(get_db),
        user: dict = Depends(get_current_user),
    ) -> dict:
        doc, applied = service.upsert_record(db, user["id"], resource, payload, record_id=record_id)
        return {**doc, "applied": applied}

    @router.delete(f"/{resource}/{{record_id}}", name=f"delete_{resource}", status_code=status.HTTP_204_NO_CONTENT)
    def delete(record_id: str, db: Database = Depends(get_db), user: dict = Depends(get_current_user)) -> Response:
        service.get_record(db, user["id"], resource, record_id)
        service.delete_record(db, user["id"], resource, record_id, force=True)
        return Response(status_code=status.HTTP_204_NO_CONTENT)


for _resource, _with_list in (
    ("categories", True),
    ("series", True),
    ("tasks", False),
    ("goals", False),
    ("reviews", True),
):
    _register(_resource, with_list=_with_list)
