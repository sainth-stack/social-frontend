from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException, status
from pydantic import ValidationError
from pymongo.database import Database
from pymongo.errors import DuplicateKeyError

from app.core.mongo_utils import new_id, public_doc
from app.dayflow.models import (
    MAX_LIST_LIMIT,
    PROFILES_COLLECTION,
    RESOURCE_COLLECTIONS,
    SERVER_ONLY_COLLECTIONS,
    SETTINGS_COLLECTION,
)
from app.dayflow.schemas import RESOURCE_SCHEMAS, SettingsIn, SyncPushIn

_ISO_FORMAT = "%Y-%m-%dT%H:%M:%S.%fZ"


def iso_now() -> str:
    return datetime.now(timezone.utc).strftime(_ISO_FORMAT)


def normalize_iso(value: Optional[str]) -> Optional[str]:
    """Normalize client timestamps to one UTC format so they compare correctly as strings."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=f"Invalid timestamp: {value}") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).strftime(_ISO_FORMAT)


def _collection(resource: str) -> str:
    try:
        return RESOURCE_COLLECTIONS[resource]
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown resource") from exc


def to_out(doc: dict | None) -> dict | None:
    out = public_doc(doc)
    if out is None:
        return None
    out.pop("user_id", None)
    return out


def list_records(
    db: Database,
    user_id: str,
    resource: str,
    *,
    filters: dict[str, Any] | None = None,
    include_deleted: bool = False,
    limit: int = MAX_LIST_LIMIT,
) -> list[dict]:
    query: dict[str, Any] = {"user_id": user_id, **(filters or {})}
    if not include_deleted:
        query["deleted_at"] = None
    cursor = db[_collection(resource)].find(query).limit(min(limit, MAX_LIST_LIMIT))
    return [to_out(doc) for doc in cursor]


def get_record(db: Database, user_id: str, resource: str, record_id: str) -> dict:
    doc = db[_collection(resource)].find_one({"user_id": user_id, "id": record_id, "deleted_at": None})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return to_out(doc)


def upsert_record(
    db: Database,
    user_id: str,
    resource: str,
    payload: dict[str, Any],
    *,
    record_id: Optional[str] = None,
    server_time: Optional[str] = None,
) -> tuple[dict, bool]:
    """Create or update one record. Returns ``(record, applied)``; ``applied`` is False when the
    stored copy was edited more recently (last write wins)."""
    collection = db[_collection(resource)]
    schema = RESOURCE_SCHEMAS[resource]
    try:
        data = schema.model_validate(payload).model_dump()
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=exc.errors(include_url=False, include_context=False),
        ) from exc
    rid = record_id or data.get("id") or new_id()
    now = server_time or iso_now()
    incoming_updated = normalize_iso(data.get("updated_at")) or now

    existing = collection.find_one({"user_id": user_id, "id": rid})
    if existing:
        stored_updated = existing.get("updated_at") or ""
        if stored_updated > incoming_updated:
            return to_out(existing), False
        if existing.get("deleted_at") and existing["deleted_at"] > incoming_updated:
            return to_out(existing), False

    fields = {key: value for key, value in data.items() if key not in ("id", "created_at", "updated_at")}
    doc = {
        **fields,
        "id": rid,
        "user_id": user_id,
        "created_at": normalize_iso(data.get("created_at")) or (existing or {}).get("created_at") or now,
        "updated_at": incoming_updated,
        "server_updated_at": now,
        "deleted_at": None,
    }
    identity = {"user_id": user_id, "id": rid}
    if existing:
        result = collection.replace_one({**identity, "updated_at": existing.get("updated_at"), "deleted_at": existing.get("deleted_at")}, doc)
        if not result.matched_count:
            return to_out(collection.find_one(identity)), False
    else:
        try:
            collection.insert_one(doc)
        except DuplicateKeyError:
            return to_out(collection.find_one(identity)), False
    return to_out(doc), True


def delete_record(
    db: Database,
    user_id: str,
    resource: str,
    record_id: str,
    *,
    deleted_at: Optional[str] = None,
    server_time: Optional[str] = None,
    force: bool = False,
) -> bool:
    """Mark a record deleted. Returns False when a newer edit should win over the deletion
    (unless ``force``, used for explicit single-record deletes)."""
    collection = db[_collection(resource)]
    now = server_time or iso_now()
    when = normalize_iso(deleted_at) or now
    existing = collection.find_one({"user_id": user_id, "id": record_id})
    if existing and (existing.get("updated_at") or "") > when:
        if not force:
            return False
        when = existing["updated_at"]
    identity = {"user_id": user_id, "id": record_id}
    fields = {"deleted_at": when, "updated_at": when, "server_updated_at": now}
    if existing:
        result = collection.update_one({**identity, "updated_at": existing.get("updated_at"), "deleted_at": existing.get("deleted_at")}, {"$set": fields})
        if not result.matched_count:
            return False
    else:
        try:
            collection.insert_one({**identity, **fields, "created_at": when})
        except DuplicateKeyError:
            return False
    if resource == "goals":
        _unlink_goal(db, user_id, record_id, now)
    return True


def _unlink_goal(db: Database, user_id: str, goal_id: str, now: str) -> None:
    for resource in ("tasks", "series"):
        db[_collection(resource)].update_many(
            {"user_id": user_id, "goal_id": goal_id, "deleted_at": None},
            {"$set": {"goal_id": None, "server_updated_at": now}},
        )


def list_tasks(
    db: Database,
    user_id: str,
    *,
    date_from: Optional[str],
    date_to: Optional[str],
    status_filter: Optional[str],
    goal_id: Optional[str],
) -> list[dict]:
    filters: dict[str, Any] = {}
    date_query: dict[str, str] = {}
    if date_from:
        date_query["$gte"] = date_from[:10]
    if date_to:
        date_query["$lte"] = date_to[:10]
    if date_query:
        filters["scheduled_date"] = date_query
    if status_filter:
        filters["status"] = status_filter
    if goal_id:
        filters["goal_id"] = goal_id
    rows = list_records(db, user_id, "tasks", filters=filters)
    return sorted(rows, key=lambda row: (row.get("scheduled_date") or "", row.get("start_time") or ""))


def goal_progress(tasks: list[dict]) -> dict[str, int]:
    total = len(tasks)
    completed = sum(1 for task in tasks if task.get("status") == "completed")
    skipped = sum(1 for task in tasks if task.get("status") == "skipped")
    counted = total - skipped
    percent = round(completed * 100 / counted) if counted > 0 else 0
    return {"total": total, "completed": completed, "skipped": skipped, "percent": percent}


def list_goals_with_progress(db: Database, user_id: str, status_filter: Optional[str]) -> list[dict]:
    filters = {"status": status_filter} if status_filter else {}
    goals = list_records(db, user_id, "goals", filters=filters)
    if not goals:
        return []
    tasks = list_records(
        db, user_id, "tasks", filters={"goal_id": {"$in": [goal["id"] for goal in goals]}}
    )
    by_goal: dict[str, list[dict]] = {}
    for task in tasks:
        by_goal.setdefault(task["goal_id"], []).append(task)
    return [{**goal, "progress": goal_progress(by_goal.get(goal["id"], []))} for goal in goals]


def get_settings(db: Database, user_id: str) -> dict:
    doc = db[SETTINGS_COLLECTION].find_one({"user_id": user_id})
    if not doc:
        return {**SettingsIn().model_dump(), "updated_at": None}
    return to_out(doc)


def put_settings(
    db: Database, user_id: str, payload: SettingsIn, *, server_time: Optional[str] = None
) -> tuple[dict, bool]:
    now = server_time or iso_now()
    incoming = normalize_iso(payload.updated_at) or now
    existing = db[SETTINGS_COLLECTION].find_one({"user_id": user_id})
    if existing and (existing.get("updated_at") or "") > incoming:
        return to_out(existing), False
    doc = {
        **payload.model_dump(exclude={"updated_at"}),
        "user_id": user_id,
        "updated_at": incoming,
        "server_updated_at": now,
    }
    collection = db[SETTINGS_COLLECTION]
    if existing:
        result = collection.replace_one({"user_id": user_id, "updated_at": existing.get("updated_at")}, doc)
        if not result.matched_count:
            return to_out(collection.find_one({"user_id": user_id})), False
    else:
        try:
            collection.insert_one(doc)
        except DuplicateKeyError:
            return to_out(collection.find_one({"user_id": user_id})), False
    return to_out(doc), True


def get_profile(db: Database, user: dict) -> dict:
    doc = db[PROFILES_COLLECTION].find_one({"user_id": user["id"]}) or {}
    return {
        "user_id": user["id"],
        "email": user.get("email"),
        "full_name": user.get("full_name"),
        "display_name": doc.get("display_name") or user.get("full_name") or "",
        "timezone": doc.get("timezone"),
    }


def put_profile(db: Database, user: dict, display_name: str, timezone_name: Optional[str]) -> dict:
    db[PROFILES_COLLECTION].update_one(
        {"user_id": user["id"]},
        {
            "$set": {"display_name": display_name, "timezone": timezone_name, "updated_at": iso_now()},
            "$setOnInsert": {"user_id": user["id"], "created_at": iso_now()},
        },
        upsert=True,
    )
    return get_profile(db, user)


def pull_changes(db: Database, user_id: str, since: Optional[str]) -> dict[str, Any]:
    server_time = iso_now()
    since_iso = normalize_iso(since)
    query: dict[str, Any] = {"user_id": user_id}
    if since_iso:
        query["server_updated_at"] = {"$gt": since_iso}
    result: dict[str, Any] = {"server_time": server_time}
    for resource, collection in RESOURCE_COLLECTIONS.items():
        result[resource] = [to_out(doc) for doc in db[collection].find(query)]
    settings_doc = db[SETTINGS_COLLECTION].find_one(query)
    result["settings"] = to_out(settings_doc) if settings_doc else None
    return result


def push_changes(db: Database, user_id: str, payload: SyncPushIn) -> dict[str, Any]:
    server_time = iso_now()
    applied = 0
    stale: list[dict[str, str]] = []
    # Parents before children so references resolve in the same batch.
    for resource in ("categories", "goals", "series", "tasks", "reviews"):
        for item in getattr(payload, resource):
            if not item.id:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=f"{resource} items need an id")
            _, ok = upsert_record(db, user_id, resource, item.model_dump(), server_time=server_time)
            if ok:
                applied += 1
            else:
                stale.append({"resource": resource, "id": item.id})
    if payload.settings is not None:
        _, ok = put_settings(db, user_id, payload.settings, server_time=server_time)
        applied += int(ok)
        if not ok:
            stale.append({"resource": "settings", "id": "1"})
    for deletion in payload.deletions:
        if delete_record(
            db, user_id, deletion.resource, deletion.id, deleted_at=deletion.deleted_at, server_time=server_time
        ):
            applied += 1
        else:
            stale.append({"resource": deletion.resource, "id": deletion.id})
    return {"server_time": server_time, "applied": applied, "stale": stale}


def wipe_user_data(db: Database, user_id: str) -> None:
    """Mark every planner record deleted so other devices also clear them on their next pull."""
    now = iso_now()
    for resource, collection in RESOURCE_COLLECTIONS.items():
        query: dict[str, Any] = {"user_id": user_id, "deleted_at": None}
        if resource == "categories":
            # Every device recreates the built-in categories with the same ids; keep them.
            query["is_default"] = {"$ne": True}
        db[collection].update_many(
            query,
            {"$set": {"deleted_at": now, "updated_at": now, "server_updated_at": now}},
        )
    db[SETTINGS_COLLECTION].replace_one({"user_id": user_id}, {
        **SettingsIn().model_dump(exclude={"updated_at"}),
        "user_id": user_id, "updated_at": now, "server_updated_at": now,
    }, upsert=True)
    for collection in SERVER_ONLY_COLLECTIONS:
        db[collection].delete_many({"user_id": user_id})
