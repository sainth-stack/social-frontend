"""Admin read models for the LaunchCut workspace: overview KPIs and the joined orders/payments list.

LaunchCut is a low-volume, high-touch product, so these read models scan the (small) set of
``purpose == "launchcut"`` payments with narrow projections instead of maintaining counters.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from pymongo.database import Database

from app.core.mongo_utils import utcnow
from app.marketing.launchcut_emails import delivery_deadline, order_ref
from app.marketing.schemas import (
    LaunchCutAttachmentOut,
    LaunchCutAttentionFilter,
    LaunchCutAttentionOut,
    LaunchCutDailyOut,
    LaunchCutFilesOut,
    LaunchCutFunnelOut,
    LaunchCutMoneyOut,
    LaunchCutOrderListOut,
    LaunchCutOrderOut,
    LaunchCutOverviewOut,
    LaunchCutPaymentFilter,
    LaunchCutPaymentOut,
    LaunchCutPipelineOut,
)

DUE_SOON_WINDOW = timedelta(hours=12)
ABANDONED_AFTER = timedelta(hours=24)
WINDOW_DAYS = 30


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _money_rows(totals: dict[str, list[int]]) -> list[LaunchCutMoneyOut]:
    rows = [
        LaunchCutMoneyOut(
            currency=currency,
            paid_minor=sum(amounts),
            orders=len(amounts),
            average_minor=round(sum(amounts) / len(amounts)) if amounts else 0,
        )
        for currency, amounts in totals.items()
    ]
    return sorted(rows, key=lambda row: (row.currency != "USD", row.currency))


def _rate(numerator: int, denominator: int) -> float:
    return round(numerator / denominator, 4) if denominator else 0.0


def _launchcut_payments(db: Database) -> list[dict[str, Any]]:
    return list(
        db["billing_payments"].find(
            {"purpose": "launchcut"},
            {
                "_id": 0,
                "id": 1,
                "contact_id": 1,
                "status": 1,
                "amount_paise": 1,
                "currency": 1,
                "created_at": 1,
                "paid_at": 1,
            },
        )
    )


def _deadline_state(payment: dict, contact_status: str | None, now: datetime) -> tuple[datetime | None, bool, bool]:
    """(due_at, overdue, due_soon) for a paid order; undelivered orders only can be late."""
    paid_at = _aware(payment.get("paid_at"))
    if payment.get("status") != "paid" or paid_at is None:
        return None, False, False
    due = delivery_deadline(paid_at)
    if contact_status == "resolved":
        return due, False, False
    return due, now > due, due - now <= DUE_SOON_WINDOW and now <= due


def _attention_ids(db: Database, payments: list[dict], now: datetime) -> dict[str, list[str]]:
    paid = [p for p in payments if p.get("status") == "paid" and p.get("contact_id")]
    contacts = {
        row["id"]: row["status"]
        for row in db["marketing_contacts"].find(
            {"id": {"$in": [p["contact_id"] for p in paid]}}, {"_id": 0, "id": 1, "status": 1}
        )
    }
    out: dict[str, list[str]] = {"overdue": [], "due_soon": [], "not_started": []}
    for payment in paid:
        status = contacts.get(payment["contact_id"])
        if status is None or status == "resolved":
            continue
        _, overdue, due_soon = _deadline_state(payment, status, now)
        if overdue:
            out["overdue"].append(payment["contact_id"])
        elif due_soon:
            out["due_soon"].append(payment["contact_id"])
        if status == "new":
            out["not_started"].append(payment["contact_id"])
    return out


def launchcut_overview(db: Database) -> LaunchCutOverviewOut:
    from app.marketing.service import _event_bucket

    now = utcnow().replace(tzinfo=timezone.utc)
    today = now.date()
    start = today - timedelta(days=WINDOW_DAYS - 1)
    since = datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc)

    payments = _launchcut_payments(db)
    paid_all: dict[str, list[int]] = defaultdict(list)
    paid_30: dict[str, list[int]] = defaultdict(list)
    checkouts_30 = paid_count_30 = pending = abandoned = failed = 0
    daily: dict[date, dict[str, int]] = {
        start + timedelta(days=i): defaultdict(int) for i in range(WINDOW_DAYS)  # type: ignore[misc]
    }

    for payment in payments:
        created = _aware(payment.get("created_at"))
        paid_at = _aware(payment.get("paid_at"))
        status = payment.get("status")
        currency = (payment.get("currency") or "USD").upper()
        amount = int(payment.get("amount_paise") or 0)
        if created and created >= since:
            checkouts_30 += 1
            daily[created.date()]["checkouts"] += 1
        if status == "paid":
            paid_all[currency].append(amount)
            if paid_at and paid_at >= since:
                paid_30[currency].append(amount)
                paid_count_30 += 1
                bucket = daily[paid_at.date()]
                bucket["paid"] += 1
                bucket["usd" if currency == "USD" else "inr"] += amount
        elif status == "failed":
            failed += 1
        else:
            pending += 1
            if created and now - created > ABANDONED_AFTER:
                abandoned += 1

    paid_all_count = sum(len(v) for v in paid_all.values())
    checkouts_all = len(payments)

    marketing_rows = {
        row["date"]: row
        for row in db["marketing_daily"].find({"date": {"$gte": start.isoformat(), "$lte": today.isoformat()}})
    }
    page_views = checkout_clicks = 0
    for day, bucket in daily.items():
        events = _event_bucket(marketing_rows.get(day.isoformat()), "launchcut")
        bucket["page_views"] = events["page_views"]
        page_views += events["page_views"]
        checkout_clicks += events["contact_clicks"]

    attention_ids = _attention_ids(db, payments, now)
    paid_contact_ids = [p["contact_id"] for p in payments if p.get("status") == "paid" and p.get("contact_id")]
    pipeline = {"new": 0, "in_progress": 0, "resolved": 0}
    files = {"orders_with_files": 0, "orders_with_notes": 0, "total_files": 0, "total_bytes": 0}
    for row in db["marketing_contacts"].find(
        {"id": {"$in": paid_contact_ids}}, {"_id": 0, "status": 1, "notes": 1, "attachments": 1}
    ):
        if row.get("status") in pipeline:
            pipeline[row["status"]] += 1
        if (row.get("notes") or "").strip():
            files["orders_with_notes"] += 1
        attachments = row.get("attachments") or []
        if attachments:
            files["orders_with_files"] += 1
            files["total_files"] += len(attachments)
            files["total_bytes"] += sum(int(a.get("size_bytes") or 0) for a in attachments)

    return LaunchCutOverviewOut(
        generated_at=now,
        revenue_all_time=_money_rows(paid_all),
        revenue_30d=_money_rows(paid_30),
        paid_all_time=paid_all_count,
        paid_30d=paid_count_30,
        checkouts_all_time=checkouts_all,
        checkouts_30d=checkouts_30,
        pending_checkouts=pending,
        abandoned_checkouts=abandoned,
        failed_payments=failed,
        conversion_30d=_rate(paid_count_30, checkouts_30),
        conversion_all_time=_rate(paid_all_count, checkouts_all),
        pipeline=LaunchCutPipelineOut(**pipeline),
        attention=LaunchCutAttentionOut(
            overdue=len(attention_ids["overdue"]),
            due_soon=len(attention_ids["due_soon"]),
            not_started=len(attention_ids["not_started"]),
        ),
        files=LaunchCutFilesOut(**files),
        funnel_30d=LaunchCutFunnelOut(
            page_views=page_views,
            checkout_clicks=checkout_clicks,
            checkouts_started=checkouts_30,
            paid=paid_count_30,
        ),
        daily=[
            LaunchCutDailyOut(
                date=day,
                page_views=bucket["page_views"],
                checkouts=bucket["checkouts"],
                paid=bucket["paid"],
                revenue_usd_minor=bucket["usd"],
                revenue_inr_minor=bucket["inr"],
            )
            for day, bucket in daily.items()
        ],
    )


def _payment_out(payment: dict) -> LaunchCutPaymentOut:
    amount = int(payment.get("amount_paise") or 0)
    list_price = int(payment.get("list_price_paise") or amount)
    return LaunchCutPaymentOut(
        id=payment["id"],
        status=payment.get("status") or "created",
        amount_minor=amount,
        list_price_minor=list_price,
        discount_minor=int(payment.get("discount_paise") or 0),
        currency=(payment.get("currency") or "USD").upper(),
        coupon_code=payment.get("coupon_code"),
        provider_order_id=payment.get("provider_order_id"),
        provider_payment_id=payment.get("provider_payment_id"),
        created_at=_aware(payment.get("created_at")),
        paid_at=_aware(payment.get("paid_at")),
    )


def _order_out(contact: dict, payment: dict | None, now: datetime) -> LaunchCutOrderOut:
    status = contact.get("status") or "new"
    due_at, overdue, due_soon = _deadline_state(payment, status, now) if payment else (None, False, False)
    created = _aware(contact["created_at"])
    payment_status = (payment or {}).get("status") or contact.get("payment_status") or "pending"
    abandoned = payment_status not in ("paid", "failed") and now - created > ABANDONED_AFTER
    attachments = contact.get("attachments") or []
    return LaunchCutOrderOut(
        id=contact["id"],
        order_ref=order_ref(contact.get("payment_id") or contact["id"]),
        name=contact.get("name") or "",
        email=contact.get("email") or "",
        product_url=contact.get("product_url"),
        notes=contact.get("notes"),
        attachments=[
            LaunchCutAttachmentOut(
                id=a["id"],
                filename=a["filename"],
                size_bytes=int(a.get("size_bytes") or 0),
                content_type=a.get("content_type"),
                uploaded_at=_aware(a.get("uploaded_at")),
            )
            for a in attachments
        ],
        attachment_bytes=sum(int(a.get("size_bytes") or 0) for a in attachments),
        status=status,
        payment_status=payment_status,
        payment=_payment_out(payment) if payment else None,
        due_at=due_at,
        overdue=overdue,
        due_soon=due_soon,
        abandoned=abandoned,
        created_at=created,
        updated_at=_aware(contact["updated_at"]),
    )


def list_launchcut_orders(
    db: Database,
    *,
    search: str | None,
    payment: LaunchCutPaymentFilter,
    status_filter: str | None,
    attention: LaunchCutAttentionFilter | None,
    page: int,
    page_size: int,
) -> LaunchCutOrderListOut:
    now = utcnow().replace(tzinfo=timezone.utc)
    and_parts: list[dict] = [{"type": "launchcut"}]
    if status_filter:
        and_parts.append({"status": status_filter})

    if payment == "paid":
        and_parts.append({"payment_status": "paid"})
    elif payment in ("pending", "failed"):
        failed_ids = [
            row["contact_id"]
            for row in db["billing_payments"].find(
                {"purpose": "launchcut", "status": "failed"}, {"_id": 0, "contact_id": 1}
            )
        ]
        if payment == "failed":
            and_parts.append({"id": {"$in": failed_ids}})
        else:
            and_parts.append({"payment_status": {"$ne": "paid"}, "id": {"$nin": failed_ids}})

    if attention:
        payments = _launchcut_payments(db)
        and_parts.append({"id": {"$in": _attention_ids(db, payments, now)[attention]}})

    term = (search or "").strip()
    if term:
        pattern = re.escape(term)
        or_parts: list[dict] = [
            {field: {"$regex": pattern, "$options": "i"}}
            for field in ("name", "email", "product_url", "notes", "attachments.filename")
        ]
        ref = re.fullmatch(r"(?i)lc-([0-9a-f]{1,8})", term)
        if ref:
            or_parts.append({"payment_id": {"$regex": f"^{ref.group(1).lower()}"}})
        matched = db["billing_payments"].find(
            {
                "purpose": "launchcut",
                "$or": [
                    {"provider_payment_id": {"$regex": pattern, "$options": "i"}},
                    {"provider_order_id": {"$regex": pattern, "$options": "i"}},
                ],
            },
            {"_id": 0, "contact_id": 1},
        )
        ids = [row["contact_id"] for row in matched if row.get("contact_id")]
        if ids:
            or_parts.append({"id": {"$in": ids}})
        and_parts.append({"$or": or_parts})

    query = and_parts[0] if len(and_parts) == 1 else {"$and": and_parts}
    total = db["marketing_contacts"].count_documents(query)
    rows = list(
        db["marketing_contacts"]
        .find(query, {"_id": 0})
        .sort([("created_at", -1), ("id", 1)])
        .skip((page - 1) * page_size)
        .limit(page_size)
    )
    payments = {
        row["id"]: row
        for row in db["billing_payments"].find(
            {"id": {"$in": [r["payment_id"] for r in rows if r.get("payment_id")]}}, {"_id": 0}
        )
    }
    return LaunchCutOrderListOut(
        items=[_order_out(row, payments.get(row.get("payment_id")), now) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=max(1, (total + page_size - 1) // page_size),
    )
