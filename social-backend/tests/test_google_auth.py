from __future__ import annotations

from urllib.parse import parse_qs, urlparse

import pytest

from app.core.config import settings

API = settings.api_v1_prefix


@pytest.fixture()
def google_enabled(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    monkeypatch.setattr(settings, "google_redirect_uri", "http://testserver/api/v1/auth/google/callback")
    monkeypatch.setattr(settings, "frontend_url", "http://localhost:3000")


def test_google_status_disabled_by_default(client):
    res = client.get(f"{API}/auth/google/status")
    assert res.status_code == 200
    assert res.json() == {"enabled": False}


def test_google_status_enabled(google_enabled, client):
    res = client.get(f"{API}/auth/google/status")
    assert res.json() == {"enabled": True}


def test_google_url_returns_accounts_redirect(google_enabled, client):
    res = client.get(f"{API}/auth/google/url")
    assert res.status_code == 200
    url = res.json()["url"]
    assert url.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    parsed = parse_qs(urlparse(url).query)
    assert parsed["client_id"] == ["test-client-id.apps.googleusercontent.com"]
    assert parsed["redirect_uri"] == ["http://testserver/api/v1/auth/google/callback"]
    assert parsed["state"][0]


def test_find_or_create_google_user_creates_workspace(db, google_enabled):
    from app.auth.google import find_or_create_google_user

    user, created = find_or_create_google_user(
        db,
        {"sub": "gid-1", "email": "new@example.com", "name": "New User", "email_verified": True},
    )
    assert created is True
    assert user["email"] == "new@example.com"
    assert user["google_id"] == "gid-1"
    assert db["workspace_members"].count_documents({"user_id": user["id"]}) == 1


def test_find_or_create_links_existing_email(db, google_enabled):
    from app.auth.google import find_or_create_google_user
    from app.core.mongo_utils import new_id, utcnow

    uid = new_id()
    db["users"].insert_one(
        {
            "id": uid,
            "email": "existing@example.com",
            "password_hash": "hash",
            "google_id": None,
            "full_name": "Existing",
            "is_active": True,
            "is_platform_admin": False,
            "created_at": utcnow(),
            "updated_at": utcnow(),
        }
    )
    user, created = find_or_create_google_user(
        db,
        {"sub": "gid-2", "email": "existing@example.com", "name": "Existing", "email_verified": True},
    )
    assert created is False
    assert user["google_id"] == "gid-2"


def test_google_callback_redirects_with_token(google_enabled, client, monkeypatch):
    import app.auth.router as auth_router

    monkeypatch.setattr(
        auth_router,
        "complete_google_sign_in",
        lambda db, code, state: (
            {"id": "u1", "email": "g@example.com", "is_platform_admin": False},
            "jwt-token",
            True,
        ),
    )
    res = client.get(
        f"{API}/auth/google/callback",
        params={"code": "auth-code", "state": "state-ok"},
        follow_redirects=False,
    )
    assert res.status_code == 307
    loc = res.headers["location"]
    assert loc.startswith("http://localhost:3000/auth/google/callback?")
    qs = parse_qs(urlparse(loc).query)
    assert qs["token"] == ["jwt-token"]
    assert qs["new"] == ["1"]