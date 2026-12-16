from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.database import Database

from app.core.mongo_utils import new_id, utcnow
from app.marketing.schemas import (
    ContactListOut,
    ContactOut,
    ContactReceivedOut,
    ContactRequest,
    ContactStatus,
    ContactType,
    EventRequest,
    MarketingAnalyticsOut,
    MarketingDailyOut,
    MarketingSiteMetricsOut,
    MarketingSource,
    MarketingStatusCountsOut,
)

_EVENT_FIELDS = {
    "page_view": "page_views",
    "signup_click": "signup_clicks",
    "contact_click": "contact_clicks",
}


def _event_bucket(row: dict | None, source: MarketingSource) -> dict[str, int]:
    row = row or {}
    sources = row.get("sources")
    if isinstance(sources, dict) and source in sources:
        bucket = sources[source]
        return {
            "page_views": int(bucket.get("page_views", 0)),
            "signup_clicks": int(bucket.get("signup_clicks", 0)),
            "contact_clicks": int(bucket.get("contact_clicks", 0)),
        }
    if source == "earnedvoice" and not isinstance(sources, dict):
        return {
            "page_views": int(row.get("page_views", 0)),
            "signup_clicks": int(row.get("signup_clicks", 0)),
            "contact_clicks": int(row.get("contact_clicks", 0)),
        }
    return {"page_views": 0, "signup_clicks": 0, "contact_clicks": 0}


def _site_metrics(events: dict[str, int], *, submissions: int, paid_orders: int) -> MarketingSiteMetricsOut:
    return MarketingSiteMetricsOut(
        page_views=events["page_views"],
        signup_clicks=events["signup_clicks"],
        contact_clicks=events["contact_clicks"],
        submissions=submissions,
        paid_orders=paid_orders,
    )


def create_contact(db: Database, payload: ContactRequest) -> ContactReceivedOut:
    contact_id = new_id()
    if not payload.website:
        now = utcnow()
        db["marketing_contacts"].insert_one(
            {
                "id": contact_id,
                "type": "enquiry",
                "name": payload.name,
                "email": str(payload.email).lower(),
                "company": payload.company or None,
                "message": payload.message,
                "status": "new",
                "created_at": now,
                "updated_at": now,
            }
        )
    return ContactReceivedOut(id=contact_id)


def record_event(db: Database, payload: EventRequest) -> None:
    field = _EVENT_FIELDS[payload.event]
    source = payload.source
    inc = {f"sources.{source}.{field}": 1}
    legacy = {field: 1} if source == "earnedvoice" else {}
    db["marketing_daily"].update_one(
        {"date": utcnow().date().isoformat()},
        {"$inc": {**inc, **legacy}},
        upsert=True,
    )


def _contact_out(doc: dict) -> ContactOut:
    data = {
        "id": doc["id"],
        "type": doc.get("type") or "enquiry",
        "name": doc["name"],
        "email": doc["email"],
        "company": doc.get("company"),
        "message": doc["message"],
        "product_url": doc.get("product_url"),
        "notes": doc.get("notes"),
        "attachments": [
            {
                "id": item["id"],
                "filename": item["filename"],
                "size_bytes": int(item.get("size_bytes") or 0),
                "content_type": item.get("content_type"),
                "uploaded_at": item.get("uploaded_at"),
            }
            for item in doc.get("attachments") or []
        ],
        "payment_status": doc.get("payment_status"),
        "payment_id": doc.get("payment_id"),
        "status": doc["status"],
        "created_at": doc["created_at"],
        "updated_at": doc["updated_at"],
    }
    for key in ("created_at", "updated_at"):
        if data[key].tzinfo is None:
            data[key] = data[key].replace(tzinfo=timezone.utc)
    return ContactOut(**data)


def list_contacts(
    db: Database,
    *,
    search: str | None,
    status_filter: ContactStatus | None,
    type_filter: ContactType | None,
    page: int,
    page_size: int,
) -> ContactListOut:
    and_parts: list[dict] = []
    if status_filter is not None:
        and_parts.append({"status": status_filter})
    if type_filter == "launchcut":
        and_parts.append({"type": "launchcut"})
    elif type_filter == "enquiry":
        and_parts.append({"$or": [{"type": "enquiry"}, {"type": {"$exists": False}}]})
    if search and search.strip():
        pattern = re.escape(search.strip())
        and_parts.append({
            "$or": [
                {field: {"$regex": pattern, "$options": "i"}}
                for field in ("name", "email", "company", "message", "product_url", "notes")
            ]
        })
    if not and_parts:
        query: dict = {}
    elif len(and_parts) == 1:
        query = and_parts[0]
    else:
        query = {"$and": and_parts}
    total = db["marketing_contacts"].count_documents(query)
    rows = (
        db["marketing_contacts"]
        .find(query)
        .sort([("created_at", -1), ("id", 1)])
        .skip((page - 1) * page_size)
        .limit(page_size)
    )
    return ContactListOut(
        items=[_contact_out(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=max(1, (total + page_size - 1) // page_size),
    )


def update_contact_status(
    db: Database, contact_id: uuid.UUID, contact_status: ContactStatus
) -> ContactOut:
    doc = db["marketing_contacts"].find_one_and_update(
        {"id": str(contact_id)},
        {"$set": {"status": contact_status, "updated_at": utcnow()}},
        return_document=ReturnDocument.AFTER,
    )
    if doc is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    return _contact_out(doc)


def _status_counts_by_type(db: Database) -> tuple[MarketingStatusCountsOut, MarketingStatusCountsOut]:
    enquiry = {"new": 0, "in_progress": 0, "resolved": 0}
    launchcut = {"new": 0, "in_progress": 0, "resolved": 0}
    for row in db["marketing_contacts"].aggregate(
        [
            {
                "$group": {
                    "_id": {
                        "status": "$status",
                        "type": {
                            "$cond": [
                                {"$eq": ["$type", "launchcut"]},
                                "launchcut",
                                "enquiry",
                            ]
                        },
                    },
                    "count": {"$sum": 1},
                }
            }
        ]
    ):
        bucket = launchcut if row["_id"]["type"] == "launchcut" else enquiry
        status = row["_id"]["status"]
        if status in bucket:
            bucket[status] = row["count"]
    return (
        MarketingStatusCountsOut(
            new=enquiry["new"],
            in_progress=enquiry["in_progress"],
            resolved=enquiry["resolved"],
        ),
        MarketingStatusCountsOut(
            new=launchcut["new"],
            in_progress=launchcut["in_progress"],
            resolved=launchcut["resolved"],
        ),
    )


def _contact_rollups(db: Database, since: datetime, until: datetime) -> tuple[dict, dict, dict]:
    by_day_type: dict[str, dict[str, int]] = {}
    by_day_paid: dict[str, int] = {}
    for row in db["marketing_contacts"].aggregate(
        [
            {"$match": {"created_at": {"$gte": since, "$lt": until}}},
            {
                "$group": {
                    "_id": {
                        "day": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                        "type": {
                            "$cond": [
                                {"$eq": ["$type", "launchcut"]},
                                "launchcut",
                                "enquiry",
                            ]
                        },
                    },
                    "count": {"$sum": 1},
                }
            },
        ]
    ):
        day = row["_id"]["day"]
        kind = row["_id"]["type"]
        by_day_type.setdefault(day, {})[kind] = row["count"]
    for row in db["marketing_contacts"].aggregate(
        [
            {
                "$match": {
                    "type": "launchcut",
                    "payment_status": "paid",
                    "updated_at": {"$gte": since, "$lt": until},
                }
            },
            {
                "$group": {
                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$updated_at"}},
                    "count": {"$sum": 1},
                }
            },
        ]
    ):
        by_day_paid[row["_id"]] = row["count"]
    statuses = {
        row["_id"]: row["count"]
        for row in db["marketing_contacts"].aggregate(
            [{"$group": {"_id": "$status", "count": {"$sum": 1}}}]
        )
    }
    return by_day_type, by_day_paid, statuses


def marketing_analytics(db: Database) -> MarketingAnalyticsOut:
    today = utcnow().date()
    start = today - timedelta(days=29)
    since = datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc)
    until = datetime.combine(today + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    events = {
        row["date"]: row
        for row in db["marketing_daily"].find(
            {"date": {"$gte": start.isoformat(), "$lte": today.isoformat()}}
        )
    }
    by_day_type, by_day_paid, statuses = _contact_rollups(db, since, until)
    enquiry_status, launchcut_status = _status_counts_by_type(db)
    daily: list[MarketingDailyOut] = []
    for offset in range(30):
        day = start + timedelta(days=offset)
        key = day.isoformat()
        row = events.get(key, {})
        ev_events = _event_bucket(row, "earnedvoice")
        lc_events = _event_bucket(row, "launchcut")
        day_types = by_day_type.get(key, {})
        enquiries = int(day_types.get("enquiry", 0))
        launchcut_orders = int(day_types.get("launchcut", 0))
        launchcut_paid = int(by_day_paid.get(key, 0))
        page_views = ev_events["page_views"] + lc_events["page_views"]
        signup_clicks = ev_events["signup_clicks"] + lc_events["signup_clicks"]
        contact_clicks = ev_events["contact_clicks"] + lc_events["contact_clicks"]
        daily.append(
            MarketingDailyOut(
                date=day,
                page_views=page_views,
                signup_clicks=signup_clicks,
                contact_clicks=contact_clicks,
                contacts=enquiries + launchcut_orders,
                enquiries=enquiries,
                launchcut_orders=launchcut_orders,
                launchcut_paid=launchcut_paid,
                earned_voice=_site_metrics(
                    ev_events, submissions=enquiries, paid_orders=0
                ),
                launch_cut=_site_metrics(
                    lc_events,
                    submissions=launchcut_orders,
                    paid_orders=launchcut_paid,
                ),
            )
        )
    earned_voice = MarketingSiteMetricsOut(
        page_views=sum(row.earned_voice.page_views for row in daily),
        signup_clicks=sum(row.earned_voice.signup_clicks for row in daily),
        contact_clicks=sum(row.earned_voice.contact_clicks for row in daily),
        submissions=sum(row.enquiries for row in daily),
        paid_orders=0,
    )
    launch_cut = MarketingSiteMetricsOut(
        page_views=sum(row.launch_cut.page_views for row in daily),
        signup_clicks=sum(row.launch_cut.signup_clicks for row in daily),
        contact_clicks=sum(row.launch_cut.contact_clicks for row in daily),
        submissions=sum(row.launchcut_orders for row in daily),
        paid_orders=sum(row.launchcut_paid for row in daily),
    )
    return MarketingAnalyticsOut(
        page_views_30d=sum(row.page_views for row in daily),
        signup_clicks_30d=sum(row.signup_clicks for row in daily),
        contact_clicks_30d=sum(row.contact_clicks for row in daily),
        contacts_30d=sum(row.contacts for row in daily),
        enquiries_30d=earned_voice.submissions,
        launchcut_orders_30d=launch_cut.submissions,
        launchcut_paid_30d=launch_cut.paid_orders,
        earned_voice=earned_voice,
        launch_cut=launch_cut,
        new_contacts=statuses.get("new", 0),
        in_progress_contacts=statuses.get("in_progress", 0),
        resolved_contacts=statuses.get("resolved", 0),
        enquiry_status=enquiry_status,
        launchcut_status=launchcut_status,
        daily=daily,
    )