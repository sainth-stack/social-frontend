from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query
from pymongo.database import Database

from app.admin import service
from app.admin.ai_usage import AIUsageReport, get_ai_usage
from app.admin.schemas import (
    AdminAnalyticsOut,
    AdminOverviewOut,
    AdminUserCreateRequest,
    AdminUserListItem,
    AdminUserListOut,
    AdminUserOut,
    AdminUserPlanUpdateRequest,
    AdminUserSuspendRequest,
    AdminUserUpdateRequest,
    AdminWorkspaceOut,
    AdminWorkspacePlanUpdateRequest,
    AdminWorkspaceStatusUpdateRequest,
    AnalyticsOverviewOut,
    PricingPlanOut,
    PricingPlanUpdateRequest,
)
from app.auth.deps import require_platform_admin
from app.core.database import get_db
from app.marketing import launchcut as marketing_launchcut
from app.marketing import launchcut_admin as marketing_launchcut_admin
from app.marketing import service as marketing_service
from app.marketing.launchcut_pricing import admin_pricing_payload, reset_launchcut_pricing, upsert_launchcut_pricing
from app.marketing.schemas import (
    ContactListOut,
    LaunchCutAttachmentDownloadOut,
    ContactOut,
    ContactStatus,
    ContactStatusUpdate,
    ContactType,
    LaunchCutAdminPricingOut,
    LaunchCutAdminPricingUpdate,
    LaunchCutAttentionFilter,
    LaunchCutOrderListOut,
    LaunchCutOverviewOut,
    LaunchCutPaymentFilter,
    MarketingAnalyticsOut,
)
from app.plans import service as plans_service
from app.plans.schemas import PlanOut, PlanUpdateRequest

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_platform_admin)],
)

router.add_api_route("/ai-usage", get_ai_usage, methods=["GET"], response_model=AIUsageReport)


# ── Frontend dashboard API ──────────────────────────────────────────────────
# Shapes here mirror `social-media/frontend/social-frontend/src/types/admin.ts` exactly
# (camelCase over the wire) — see app/admin/schemas.py for the alias setup.

@router.get("/overview", response_model=AdminOverviewOut)
def get_admin_overview(db: Database = Depends(get_db)) -> AdminOverviewOut:
    return service.admin_overview(db)


@router.get("/analytics", response_model=AdminAnalyticsOut)
def get_admin_analytics(db: Database = Depends(get_db)) -> AdminAnalyticsOut:
    return service.admin_analytics(db)


@router.get("/contacts", response_model=ContactListOut)
def list_admin_contacts(
    search: str | None = Query(default=None, max_length=200),
    status: ContactStatus | None = Query(default=None),
    contactType: ContactType | None = Query(default=None, alias="type"),
    page: int = Query(default=1, ge=1, le=1_000_000),
    pageSize: int = Query(default=20, ge=1, le=200),
    db: Database = Depends(get_db),
) -> ContactListOut:
    return marketing_service.list_contacts(
        db, search=search, status_filter=status, type_filter=contactType, page=page, page_size=pageSize
    )


@router.patch("/contacts/{contact_id}", response_model=ContactOut)
def update_admin_contact(
    contact_id: uuid.UUID,
    payload: ContactStatusUpdate,
    db: Database = Depends(get_db),
) -> ContactOut:
    return marketing_service.update_contact_status(db, contact_id, payload.status)


@router.get(
    "/contacts/{contact_id}/attachments/{attachment_id}",
    response_model=LaunchCutAttachmentDownloadOut,
)
def download_admin_contact_attachment(
    contact_id: uuid.UUID,
    attachment_id: str,
    db: Database = Depends(get_db),
) -> LaunchCutAttachmentDownloadOut:
    return LaunchCutAttachmentDownloadOut(
        **marketing_launchcut.attachment_download(
            db, contact_id=str(contact_id), attachment_id=attachment_id
        )
    )


@router.get("/launchcut/overview", response_model=LaunchCutOverviewOut)
def get_launchcut_overview(db: Database = Depends(get_db)) -> LaunchCutOverviewOut:
    return marketing_launchcut_admin.launchcut_overview(db)


@router.get("/launchcut/orders", response_model=LaunchCutOrderListOut)
def list_launchcut_orders(
    search: str | None = Query(default=None, max_length=200),
    payment: LaunchCutPaymentFilter = Query(default="all"),
    status: ContactStatus | None = Query(default=None),
    attention: LaunchCutAttentionFilter | None = Query(default=None),
    page: int = Query(default=1, ge=1, le=1_000_000),
    pageSize: int = Query(default=20, ge=1, le=100),  # noqa: N803 — mirrors FE query param casing
    db: Database = Depends(get_db),
) -> LaunchCutOrderListOut:
    return marketing_launchcut_admin.list_launchcut_orders(
        db,
        search=search,
        payment=payment,
        status_filter=status,
        attention=attention,
        page=page,
        page_size=pageSize,
    )


@router.get("/marketing-analytics", response_model=MarketingAnalyticsOut)
def get_marketing_analytics(db: Database = Depends(get_db)) -> MarketingAnalyticsOut:
    return marketing_service.marketing_analytics(db)


@router.get("/users", response_model=AdminUserListOut)
def list_admin_users(
    search: Optional[str] = Query(default=None),
    plan: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=200),  # noqa: N803 — mirrors FE query param casing
    db: Database = Depends(get_db),
) -> AdminUserListOut:
    return service.list_admin_users(
        db, search=search, plan=plan, status_filter=status, page=page, page_size=pageSize
    )


@router.post("/users", response_model=AdminUserListItem, status_code=201)
def create_admin_user(payload: AdminUserCreateRequest, db: Database = Depends(get_db)) -> AdminUserListItem:
    return service.create_admin_user(
        db,
        email=str(payload.email),
        password=payload.password,
        full_name=payload.full_name,
        workspace_name=payload.workspace_name,
        plan=payload.plan,
        is_platform_admin=payload.is_platform_admin,
    )


@router.post("/users/{user_id}/suspend", response_model=AdminUserListItem)
def suspend_admin_user(
    user_id: uuid.UUID, payload: AdminUserSuspendRequest | None = None, db: Database = Depends(get_db),
    actor: dict = Depends(require_platform_admin),
) -> AdminUserListItem:
    suspended = payload.suspended if payload is not None else None
    return service.set_admin_user_suspended(db, user_id, suspended, actor_user_id=actor["id"])


@router.post("/users/{user_id}/plan", response_model=AdminUserListItem)
def change_admin_user_plan(
    user_id: uuid.UUID, payload: AdminUserPlanUpdateRequest, db: Database = Depends(get_db)
) -> AdminUserListItem:
    return service.set_admin_user_plan(db, user_id, payload.plan)


@router.get("/pricing", response_model=list[PricingPlanOut])
def list_admin_pricing(db: Database = Depends(get_db)) -> list[PricingPlanOut]:
    return service.list_pricing_plans(db)


@router.put("/pricing/{plan_key}", response_model=PricingPlanOut)
def update_admin_pricing(
    plan_key: str, payload: PricingPlanUpdateRequest, db: Database = Depends(get_db)
) -> PricingPlanOut:
    return service.update_pricing_plan(db, plan_key, payload)


@router.get("/launchcut-pricing", response_model=LaunchCutAdminPricingOut)
def get_launchcut_admin_pricing(db: Database = Depends(get_db)) -> LaunchCutAdminPricingOut:
    return LaunchCutAdminPricingOut(**admin_pricing_payload(db))


@router.put("/launchcut-pricing", response_model=LaunchCutAdminPricingOut)
def update_launchcut_admin_pricing(
    payload: LaunchCutAdminPricingUpdate, db: Database = Depends(get_db)
) -> LaunchCutAdminPricingOut:
    upsert_launchcut_pricing(
        db,
        price_usd_cents=payload.price_usd_cents,
        price_inr_paise=payload.price_inr_paise,
        default_currency=payload.default_currency,
    )
    return LaunchCutAdminPricingOut(**admin_pricing_payload(db))


@router.delete("/launchcut-pricing", response_model=LaunchCutAdminPricingOut)
def reset_launchcut_admin_pricing(db: Database = Depends(get_db)) -> LaunchCutAdminPricingOut:
    reset_launchcut_pricing(db)
    return LaunchCutAdminPricingOut(**admin_pricing_payload(db))


# ── Legacy admin CRUD (by-id lookups, not used by the current dashboard) ───

@router.get("/users/{user_id}", response_model=AdminUserOut)
def get_user(user_id: uuid.UUID, db: Database = Depends(get_db)) -> AdminUserOut:
    user = service.get_user_or_404(db, user_id)
    counts = service.count_workspaces_for_users(db, [user["id"]])
    return AdminUserOut(
        id=user["id"],
        email=user["email"],
        full_name=user.get("full_name"),
        is_active=user.get("is_active", True),
        is_platform_admin=user.get("is_platform_admin", False),
        created_at=user["created_at"],
        workspace_count=counts.get(user["id"], 0),
    )


@router.patch("/users/{user_id}", response_model=AdminUserOut)
def update_user(
    user_id: uuid.UUID, payload: AdminUserUpdateRequest, db: Database = Depends(get_db),
    actor: dict = Depends(require_platform_admin),
) -> AdminUserOut:
    user = service.update_user(db, user_id, payload.model_dump(exclude_unset=True), actor_user_id=actor["id"])
    counts = service.count_workspaces_for_users(db, [user["id"]])
    return AdminUserOut(
        id=user["id"],
        email=user["email"],
        full_name=user.get("full_name"),
        is_active=user.get("is_active", True),
        is_platform_admin=user.get("is_platform_admin", False),
        created_at=user["created_at"],
        workspace_count=counts.get(user["id"], 0),
    )


# ── Workspaces ───────────────────────────────────────────────────────────────

@router.get("/workspaces", response_model=list[AdminWorkspaceOut])
def list_workspaces(
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Database = Depends(get_db),
) -> list[AdminWorkspaceOut]:
    rows = service.list_workspaces(db, search=search, limit=limit, offset=offset)
    return [
        AdminWorkspaceOut(
            id=w["id"],
            name=w["name"],
            plan=w.get("plan", "starter"),
            is_active=w.get("is_active", True),
            owner_email=owner["email"] if owner else "",
            member_count=member_count,
            created_at=w["created_at"],
        )
        for w, owner, member_count in rows
    ]


@router.patch("/workspaces/{workspace_id}/plan", response_model=AdminWorkspaceOut)
def set_workspace_plan(
    workspace_id: uuid.UUID, payload: AdminWorkspacePlanUpdateRequest, db: Database = Depends(get_db)
) -> AdminWorkspaceOut:
    workspace = service.set_workspace_plan(db, workspace_id, payload.plan)
    owner = db["users"].find_one({"id": workspace.get("owner_user_id")})
    return AdminWorkspaceOut(
        id=workspace["id"],
        name=workspace["name"],
        plan=workspace.get("plan", "starter"),
        is_active=workspace.get("is_active", True),
        owner_email=owner["email"] if owner else "",
        member_count=db["workspace_members"].count_documents({"workspace_id": str(workspace_id)}),
        created_at=workspace["created_at"],
    )


@router.patch("/workspaces/{workspace_id}/status", response_model=AdminWorkspaceOut)
def set_workspace_status(
    workspace_id: uuid.UUID, payload: AdminWorkspaceStatusUpdateRequest, db: Database = Depends(get_db)
) -> AdminWorkspaceOut:
    workspace = service.set_workspace_status(db, workspace_id, payload.is_active)
    owner = db["users"].find_one({"id": workspace.get("owner_user_id")})
    return AdminWorkspaceOut(
        id=workspace["id"],
        name=workspace["name"],
        plan=workspace.get("plan", "starter"),
        is_active=workspace.get("is_active", True),
        owner_email=owner["email"] if owner else "",
        member_count=db["workspace_members"].count_documents({"workspace_id": str(workspace_id)}),
        created_at=workspace["created_at"],
    )


# ── Pricing / plans (legacy — hardcoded plan keys, snake_case) ─────────────

@router.get("/plans", response_model=list[PlanOut])
def get_plans(db: Database = Depends(get_db)) -> list[PlanOut]:
    return plans_service.list_effective_plans(db)


@router.put("/plans/{plan_key}", response_model=PlanOut)
def update_plan(plan_key: str, payload: PlanUpdateRequest, db: Database = Depends(get_db)) -> PlanOut:
    plans_service.upsert_override(db, plan_key, payload.model_dump(exclude_unset=True))
    return plans_service.to_plan_out(db, plan_key)


@router.delete("/plans/{plan_key}/override", response_model=PlanOut)
def clear_plan_override(plan_key: str, db: Database = Depends(get_db)) -> PlanOut:
    db["plan_overrides"].delete_one({"plan_key": plan_key})
    plans_service.invalidate_override_cache()
    return plans_service.to_plan_out(db, plan_key)


# ── Analytics ────────────────────────────────────────────────────────────────

@router.get("/analytics/overview", response_model=AnalyticsOverviewOut)
def analytics_overview(db: Database = Depends(get_db)) -> AnalyticsOverviewOut:
    return service.analytics_overview(db)
