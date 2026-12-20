"""Google OAuth 2.0 for user sign-in and sign-up."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import re
import secrets
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

from dotenv import dotenv_values

import httpx
from fastapi import HTTPException, status
from pymongo.database import Database

from app.auth.service import issue_token_for_user
from app.core.config import settings
from app.core.mongo_utils import new_id, utcnow
from app.workspaces.models import SocialLevel, WorkspacePlan, WorkspaceRole
from workers.redis.client import get_redis_client

logger = logging.getLogger(__name__)

GOOGLE_AUTH_STATE_TTL = 600
GOOGLE_AUTH_STATE_PREFIX = "google_auth_state:"
MOBILE_CLIENT = "dayflow"
MOBILE_REDIRECT = "dayflow://google-auth"
MOBILE_CODE_PREFIX = "google_mobile_code:"
MOBILE_CODE_TTL = 120
_CHALLENGE_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
_ENV_PATH = Path(__file__).resolve().parents[2] / ".env"


@lru_cache(maxsize=1)
def _dotenv_google() -> dict[str, str]:
    if not _ENV_PATH.is_file():
        return {}
    raw = dotenv_values(_ENV_PATH)
    return {
        key: value.strip()
        for key, value in raw.items()
        if key and isinstance(value, str) and value.strip()
    }


def _google_client_id() -> str:
    return (settings.google_client_id or _dotenv_google().get("GOOGLE_CLIENT_ID") or "").strip()


def _google_client_secret() -> str:
    return (settings.google_client_secret or _dotenv_google().get("GOOGLE_CLIENT_SECRET") or "").strip()


def _google_redirect_uri() -> str:
    file_uri = (_dotenv_google().get("GOOGLE_REDIRECT_URI") or "").strip()
    if settings.google_client_id and settings.google_client_secret:
        return settings.resolved_google_redirect_uri
    return file_uri or settings.resolved_google_redirect_uri


def google_oauth_configured() -> bool:
    return bool(_google_client_id() and _google_client_secret())


def build_google_auth_url(client: str = "web", code_challenge: str | None = None) -> str:
    if not google_oauth_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured on this server",
        )
    state_value = "1"
    if client == MOBILE_CLIENT:
        if not code_challenge or not _CHALLENGE_RE.match(code_challenge):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="code_challenge (base64url SHA-256) is required for the mobile app",
            )
        state_value = json.dumps({"client": MOBILE_CLIENT, "challenge": code_challenge})
    elif client != "web":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown client")
    state = secrets.token_urlsafe(24)
    redis = get_redis_client()
    redis.setex(f"{GOOGLE_AUTH_STATE_PREFIX}{state}", GOOGLE_AUTH_STATE_TTL, state_value)
    redirect_uri = _google_redirect_uri()
    params = {
        "client_id": _google_client_id(),
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "access_type": "online",
        "prompt": "select_account",
    }
    return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"


def peek_google_state(state: str | None) -> dict[str, Any]:
    """Return what started this sign-in (``{"client": "web"}`` or the mobile client + challenge)."""
    if not state:
        return {"client": "web"}
    try:
        raw = get_redis_client().get(f"{GOOGLE_AUTH_STATE_PREFIX}{state}")
    except Exception:
        return {"client": "web"}
    if isinstance(raw, bytes):
        raw = raw.decode()
    if not raw or raw == "1":
        return {"client": "web"}
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return {"client": "web"}
    return data if isinstance(data, dict) and data.get("client") == MOBILE_CLIENT else {"client": "web"}


def issue_mobile_code(user_id: str, challenge: str) -> str:
    """Return a short-lived one-time code the app redeems (with its verifier) for a session."""
    code = secrets.token_urlsafe(32)
    get_redis_client().setex(
        f"{MOBILE_CODE_PREFIX}{code}", MOBILE_CODE_TTL, json.dumps({"user_id": user_id, "challenge": challenge})
    )
    return code


def redeem_mobile_code(code: str, code_verifier: str) -> str:
    redis = get_redis_client()
    key = f"{MOBILE_CODE_PREFIX}{code}"
    raw = redis.get(key)
    if raw:
        redis.delete(key)
    if isinstance(raw, bytes):
        raw = raw.decode()
    invalid = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired sign-in code")
    if not raw:
        raise invalid
    data = json.loads(raw)
    digest = hashlib.sha256(code_verifier.encode()).digest()
    expected = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    if not hmac.compare_digest(expected, str(data.get("challenge") or "")):
        raise invalid
    return str(data["user_id"])


def verify_google_state(state: str) -> None:
    redis = get_redis_client()
    key = f"{GOOGLE_AUTH_STATE_PREFIX}{state}"
    if not redis.get(key):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired Google sign-in session",
        )
    redis.delete(key)


def exchange_google_code(code: str) -> dict[str, Any]:
    if not google_oauth_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured",
        )
    try:
        with httpx.Client(timeout=30.0) as client:
            token_resp = client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": _google_client_id(),
                    "client_secret": _google_client_secret(),
                    "redirect_uri": _google_redirect_uri(),
                    "grant_type": "authorization_code",
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            if token_resp.status_code >= 400:
                try:
                    err_body = token_resp.json()
                    err_code = err_body.get("error", "")
                    err_desc = err_body.get("error_description", "")
                except Exception:
                    err_code = ""
                    err_desc = token_resp.text[:200]
                logger.warning(
                    "Google token exchange failed: %s %s (redirect_uri=%s)",
                    err_code,
                    err_desc,
                    _google_redirect_uri(),
                )
                if err_code == "redirect_uri_mismatch":
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=(
                            "Google redirect URI mismatch. Add this exact URL under "
                            "Google Cloud Console → APIs & Services → Credentials → "
                            "OAuth client → Authorized redirect URIs: "
                            f"{_google_redirect_uri()}"
                        ),
                    )
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Google sign-in failed — try again",
                )
            tokens = token_resp.json()
            access_token = tokens.get("access_token")
            if not access_token:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Google did not return an access token",
                )
            user_resp = client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if user_resp.status_code >= 400:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Could not load Google profile",
                )
            return user_resp.json()
    except HTTPException:
        raise
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Google sign-in service unavailable",
        ) from exc


def find_or_create_google_user(db: Database, profile: dict[str, Any]) -> tuple[dict, bool]:
    google_id = str(profile.get("sub") or "").strip()
    email = str(profile.get("email") or "").lower().strip()
    full_name = (profile.get("name") or profile.get("given_name") or "").strip() or None

    if not google_id or not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google profile missing required fields",
        )
    if not profile.get("email_verified", True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google email is not verified",
        )

    user = db["users"].find_one({"google_id": google_id})
    if not user:
        user = db["users"].find_one({"email": email})

    if user:
        if not user.get("is_active"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is suspended")
        updates: dict = {}
        if not user.get("google_id"):
            updates["google_id"] = google_id
        if full_name and not user.get("full_name"):
            updates["full_name"] = full_name
        if updates:
            updates["updated_at"] = utcnow()
            db["users"].update_one({"id": user["id"]}, {"$set": updates})
            user = db["users"].find_one({"id": user["id"]})
        return user, False

    now = utcnow()
    user_id = new_id()
    user = {
        "id": user_id,
        "email": email,
        "password_hash": None,
        "google_id": google_id,
        "full_name": full_name,
        "is_active": True,
        "is_platform_admin": False,
        "created_at": now,
        "updated_at": now,
    }
    db["users"].insert_one(user)

    workspace_name = (
        f"{full_name}'s Workspace" if full_name else f"{email.split('@')[0]}'s Workspace"
    )
    ws_id = new_id()
    db["workspaces"].insert_one(
        {
            "id": ws_id,
            "name": workspace_name,
            "plan": WorkspacePlan.STARTER.value,
            "owner_user_id": user_id,
            "is_active": True,
            "created_at": now,
            "updated_at": now,
        }
    )
    db["workspace_members"].insert_one(
        {
            "id": new_id(),
            "user_id": user_id,
            "workspace_id": ws_id,
            "role": WorkspaceRole.OWNER.value,
            "social_level": SocialLevel.ADMIN.value,
            "created_at": now,
        }
    )
    return user, True


def complete_google_sign_in(db: Database, code: str, state: str) -> tuple[dict, str, bool]:
    verify_google_state(state)
    profile = exchange_google_code(code)
    user, created = find_or_create_google_user(db, profile)
    token = issue_token_for_user(user)
    return user, token, created
