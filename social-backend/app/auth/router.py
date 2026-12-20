from __future__ import annotations

import logging
from urllib.parse import quote

from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pymongo.database import Database

from app.auth.deps import get_current_user
from app.auth.google import (
    MOBILE_CLIENT,
    MOBILE_REDIRECT,
    build_google_auth_url,
    complete_google_sign_in,
    google_oauth_configured,
    issue_mobile_code,
    peek_google_state,
    redeem_mobile_code,
)
from app.auth.schemas import (
    AuthSessionResponse,
    ForgotPasswordRequest,
    GoogleMobileExchangeRequest,
    ForgotPasswordResponse,
    LoginRequest,
    MeResponse,
    RegisterRequest,
    RegisterResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
    UserOut,
    WorkspaceSummaryOut,
)
from app.auth.service import (
    authenticate_user,
    issue_token_for_user,
    list_workspace_summaries,
    register_user,
    request_password_reset,
    reset_password,
)
from app.core.config import settings
from app.core.database import get_db
from app.core.mongo_utils import public_doc
from app.core.rate_limit import enforce_rate_limit

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])


def _session_payload(db: Database, user: dict) -> dict:
    return {
        "access_token": issue_token_for_user(user),
        "user": UserOut.model_validate(public_doc(user)),
        "workspaces": list_workspace_summaries(db, str(user["id"])),
    }


@router.post("/register", response_model=RegisterResponse, status_code=201)
def register(
    payload: RegisterRequest,
    request: Request,
    background: BackgroundTasks,
    db: Database = Depends(get_db),
) -> RegisterResponse:
    enforce_rate_limit(request, key_prefix="auth_register", limit=10, window_seconds=3600)
    user, workspace, membership = register_user(db, payload, background)
    return RegisterResponse(
        **_session_payload(db, user),
        workspace=WorkspaceSummaryOut(
            id=workspace["id"],
            name=workspace["name"],
            plan=workspace["plan"],
            role=membership["role"],
            social_level=membership["social_level"],
        ),
    )


@router.post("/login", response_model=AuthSessionResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Database = Depends(get_db),
) -> AuthSessionResponse:
    enforce_rate_limit(request, key_prefix="auth_login", limit=30, window_seconds=900)
    try:
        user = authenticate_user(db, payload)
    except HTTPException as exc:
        logger.info(
            "auth login rejected status=%s email=%s",
            exc.status_code,
            payload.email.lower().strip(),
        )
        raise
    return AuthSessionResponse(**_session_payload(db, user))


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    background: BackgroundTasks,
    db: Database = Depends(get_db),
) -> ForgotPasswordResponse:
    enforce_rate_limit(request, key_prefix="auth_forgot", limit=10, window_seconds=3600)
    request_password_reset(db, payload.email, background)
    return ForgotPasswordResponse()


@router.post("/reset-password", response_model=ResetPasswordResponse)
def reset_password_endpoint(
    payload: ResetPasswordRequest,
    request: Request,
    db: Database = Depends(get_db),
) -> ResetPasswordResponse:
    enforce_rate_limit(request, key_prefix="auth_reset", limit=20, window_seconds=3600)
    reset_password(db, payload.token, payload.password)
    return ResetPasswordResponse()


@router.get("/google/status")
def google_auth_status() -> dict[str, bool]:
    return {"enabled": google_oauth_configured()}


@router.get("/google/url")
def google_auth_url(
    client: str = Query(default="web", max_length=20),
    code_challenge: Optional[str] = Query(default=None, max_length=128),
) -> dict[str, str]:
    return {"url": build_google_auth_url(client, code_challenge)}


@router.get("/google/callback")
def google_auth_callback(
    code: Optional[str] = Query(default=None),
    state: Optional[str] = Query(default=None),
    error: Optional[str] = Query(default=None),
    error_description: Optional[str] = Query(default=None),
    db: Database = Depends(get_db),
) -> RedirectResponse:
    origin = peek_google_state(state)
    mobile = origin.get("client") == MOBILE_CLIENT
    target = MOBILE_REDIRECT if mobile else f"{settings.frontend_url.rstrip('/')}/auth/google/callback"
    if error:
        msg = error_description or error
        return RedirectResponse(url=f"{target}?error={quote(msg)}")
    if not code or not state:
        return RedirectResponse(url=f"{target}?error={quote('Google sign-in was cancelled')}")
    try:
        user, token, created = complete_google_sign_in(db, code, state)
        suffix = "&new=1" if created else ""
        if mobile:
            one_time = issue_mobile_code(str(user["id"]), str(origin.get("challenge") or ""))
            return RedirectResponse(url=f"{target}?code={quote(one_time)}{suffix}")
        return RedirectResponse(url=f"{target}?token={token}{suffix}")
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, str) else "Google sign-in failed"
        return RedirectResponse(url=f"{target}?error={quote(detail)}")


@router.post("/google/exchange", response_model=AuthSessionResponse)
def google_mobile_exchange(
    payload: GoogleMobileExchangeRequest,
    request: Request,
    db: Database = Depends(get_db),
) -> AuthSessionResponse:
    enforce_rate_limit(request, key_prefix="auth_google_exchange", limit=30, window_seconds=900)
    user_id = redeem_mobile_code(payload.code, payload.code_verifier)
    user = db["users"].find_one({"id": user_id}, {"password_hash": 0})
    if not user or not user.get("is_active"):
        raise HTTPException(status_code=401, detail="User not found")
    return AuthSessionResponse(**_session_payload(db, user))


@router.get("/me", response_model=MeResponse)
def me(current_user: dict = Depends(get_current_user), db: Database = Depends(get_db)) -> MeResponse:
    return MeResponse(
        user=UserOut.model_validate(public_doc(current_user)),
        workspaces=list_workspace_summaries(db, current_user["id"]),
    )
