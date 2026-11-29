"""Workspace-facing AI image activity — provider calls grouped by HTTP request."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field
from pymongo.database import Database


_IMAGE_OPERATIONS = frozenset({"creative-set", "image", "image-concepts", "planner-visual", "regenerate"})


class AIImageActivityEvent(BaseModel):
    id: str
    createdAt: str
    kind: Literal["text", "image"]
    operation: str
    provider: str
    modelId: str
    status: str
    inputTokens: int | None = None
    outputTokens: int | None = None
    quantity: int = 0
    estimatedCostUsd: float | None = None
    pricingStatus: str | None = None
    stage: str | None = None
    inputText: str | None = None
    outputText: str | None = None
    prompt: str | None = None
    negativePrompt: str | None = None
    mode: str | None = None
    size: str | None = None
    slideId: str | None = None
    platform: str | None = None

    model_config = {"populate_by_name": True}


class AIImageActivitySession(BaseModel):
    requestId: str
    operation: str
    startedAt: str
    creativeSetId: str | None = None
    clientRequestId: str | None = None
    imageCalls: int = 0
    textCalls: int = 0
    inputTokens: int = 0
    outputTokens: int = 0
    estimatedCostUsd: float = Field(default=0, ge=0)
    events: list[AIImageActivityEvent]


class AIImageActivityReport(BaseModel):
    days: int
    currency: Literal["USD"] = "USD"
    costBasis: Literal["configured_estimate"] = "configured_estimate"
    summary: dict[str, float | int]
    sessions: list[AIImageActivitySession]
    total: int
    page: int
    pageSize: int
    totalPages: int


def _iso(value: Any) -> str:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()
    return ""


def _event_doc(row: dict[str, Any]) -> AIImageActivityEvent:
    meta = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
    return AIImageActivityEvent(
        id=str(row.get("id") or ""),
        createdAt=_iso(row.get("created_at")),
        kind=row.get("kind") or "image",
        operation=str(row.get("operation") or ""),
        provider=str(row.get("provider") or ""),
        modelId=str(row.get("model_id") or ""),
        status=str(row.get("status") or ""),
        inputTokens=row.get("input_tokens"),
        outputTokens=row.get("output_tokens"),
        quantity=int(row.get("quantity") or 0),
        estimatedCostUsd=row.get("estimated_cost_usd"),
        pricingStatus=row.get("pricing_status"),
        stage=meta.get("stage"),
        inputText=meta.get("input_text") or meta.get("prompt"),
        outputText=meta.get("output_text"),
        prompt=meta.get("prompt"),
        negativePrompt=meta.get("negative_prompt"),
        mode=meta.get("mode"),
        size=meta.get("size"),
        slideId=meta.get("slide_id"),
        platform=meta.get("platform"),
    )


def workspace_image_activity(
    db: Database,
    workspace: dict,
    *,
    days: int = 30,
    page: int = 1,
    page_size: int = 20,
    operation: str | None = None,
) -> AIImageActivityReport:
    if days not in (7, 30, 90):
        raise HTTPException(status_code=422, detail="days must be 7, 30, or 90")
    since = datetime.now(timezone.utc) - timedelta(days=days - 1)
    workspace_id = str(workspace["id"])
    query: dict[str, Any] = {
        "workspace_id": workspace_id,
        "created_at": {"$gte": since},
        "$or": [
            {"kind": "image"},
            {"operation": {"$in": sorted(_IMAGE_OPERATIONS)}},
        ],
    }
    if operation:
        query["operation"] = operation
    rows = list(
        db["ai_provider_usage"]
        .find(query, {"_id": 0})
        .sort("created_at", -1)
        .limit(2000)
    )
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        grouped[str(row.get("request_id") or row.get("id") or "")].append(row)

    sessions: list[AIImageActivitySession] = []
    for request_id, events in grouped.items():
        events.sort(key=lambda item: item.get("created_at") or datetime.min.replace(tzinfo=timezone.utc))
        first = events[0]
        meta0 = first.get("metadata") if isinstance(first.get("metadata"), dict) else {}
        image_calls = sum(1 for event in events if event.get("kind") == "image")
        text_calls = sum(1 for event in events if event.get("kind") == "text")
        input_tokens = sum(int(event.get("input_tokens") or 0) for event in events)
        output_tokens = sum(int(event.get("output_tokens") or 0) for event in events)
        cost = sum(float(event.get("estimated_cost_usd") or 0) for event in events if event.get("estimated_cost_usd") is not None)
        sessions.append(
            AIImageActivitySession(
                requestId=request_id,
                operation=str(first.get("operation") or ""),
                startedAt=_iso(first.get("created_at")),
                creativeSetId=meta0.get("creative_set_id"),
                clientRequestId=meta0.get("client_request_id"),
                imageCalls=image_calls,
                textCalls=text_calls,
                inputTokens=input_tokens,
                outputTokens=output_tokens,
                estimatedCostUsd=round(cost, 8),
                events=[_event_doc(event) for event in events],
            )
        )
    sessions.sort(key=lambda session: session.startedAt, reverse=True)
    total = len(sessions)
    page_size = max(1, min(50, page_size))
    page = max(1, page)
    start = (page - 1) * page_size
    page_sessions = sessions[start : start + page_size]
    summary_cost = sum(session.estimatedCostUsd for session in sessions)
    summary_images = sum(session.imageCalls for session in sessions)
    summary_text = sum(session.textCalls for session in sessions)
    return AIImageActivityReport(
        days=days,
        summary={
            "sessions": total,
            "imageProviderCalls": summary_images,
            "textProviderCalls": summary_text,
            "estimatedCostUsd": round(summary_cost, 8),
        },
        sessions=page_sessions,
        total=total,
        page=page,
        pageSize=page_size,
        totalPages=max(1, (total + page_size - 1) // page_size),
    )

