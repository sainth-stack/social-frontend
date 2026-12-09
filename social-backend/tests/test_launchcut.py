from __future__ import annotations

import uuid

import pytest

from app.billing.razorpay import RazorpayAdapter
from app.core.config import settings
from app.core.security import create_access_token

API = settings.api_v1_prefix


@pytest.fixture()
def razorpay_provider(monkeypatch):
    class Orders:
        def create(self, payload):
            return {
                "id": "order_launchcut_test",
                "amount": payload["amount"],
                "currency": payload.get("currency", "USD"),
            }

    class Provider:
        order = Orders()

    monkeypatch.setattr(RazorpayAdapter, "_client", lambda self: Provider())
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_launchcut")
    monkeypatch.setattr(settings, "razorpay_key_secret", "test-launchcut-secret")


@pytest.fixture()
def admin_headers(db):
    user_id = str(uuid.uuid4())
    db["users"].insert_one({
        "id": user_id,
        "email": "admin@example.com",
        "is_active": True,
        "is_platform_admin": True,
    })
    return {"Authorization": f"Bearer {create_access_token(subject=user_id)}"}


def test_launchcut_ready_reflects_configuration(client, monkeypatch):
    monkeypatch.setattr(settings, "razorpay_key_id", "")
    monkeypatch.setattr(settings, "razorpay_key_secret", "")
    assert client.get(f"{API}/public/launchcut/ready").json() == {"ready": False}
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test")
    monkeypatch.setattr(settings, "razorpay_key_secret", "secret")
    assert client.get(f"{API}/public/launchcut/ready").json() == {"ready": True}


def test_launchcut_checkout_inr_uses_inr_pricing(client, db, razorpay_provider, monkeypatch):
    monkeypatch.setattr(settings, "launchcut_price_inr_paise", 19900)
    response = client.post(
        f"{API}/public/launchcut/checkout",
        json={"email": "buyer@example.com", "productUrl": "https://example.com/app", "currency": "INR"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["currency"] == "INR"
    assert body["amountPaise"] == 19900


def test_launchcut_checkout_creates_submission(client, db, razorpay_provider):
    response = client.post(
        f"{API}/public/launchcut/checkout",
        json={
            "email": "maker@example.com",
            "productUrl": "https://app.example.com",
            "name": "Maker",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["orderId"] == "order_launchcut_test"
    assert body["amountPaise"] == settings.launchcut_price_usd_cents
    contact = db["marketing_contacts"].find_one({"id": body["contactId"]})
    assert contact["type"] == "launchcut"
    assert contact["product_url"] == "https://app.example.com"
    assert contact["payment_status"] == "pending"
    payment = db["billing_payments"].find_one({"id": body["paymentId"]})
    assert payment["purpose"] == "launchcut"
    daily = db["marketing_daily"].find_one({}, {"_id": 0, "sources": 1})
    assert daily["sources"]["launchcut"]["contact_clicks"] == 1


def test_launchcut_public_config(client, db, monkeypatch):
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test")
    monkeypatch.setattr(settings, "razorpay_key_secret", "secret")
    response = client.get(f"{API}/public/launchcut/config")
    assert response.status_code == 200
    body = response.json()
    assert body["ready"] is True
    assert body["priceUsdCents"] == settings.launchcut_price_usd_cents
    assert body["priceInrPaise"] == settings.launchcut_price_inr_paise


def test_admin_launchcut_pricing_override(client, db, admin_headers, monkeypatch, razorpay_provider):
    monkeypatch.setattr(settings, "launchcut_price_usd_cents", 14900)
    monkeypatch.setattr(settings, "launchcut_price_inr_paise", 1249000)
    put = client.put(
        f"{API}/admin/launchcut-pricing",
        json={"priceUsdCents": 9900, "priceInrPaise": 100, "defaultCurrency": "INR"},
        headers=admin_headers,
    )
    assert put.status_code == 200, put.text
    body = put.json()
    assert body["priceUsdCents"] == 9900
    assert body["priceInrPaise"] == 100
    assert body["defaultCurrency"] == "INR"
    assert body["isOverride"] is True
    get = client.get(f"{API}/admin/launchcut-pricing", headers=admin_headers)
    assert get.json()["priceInrPaise"] == 100
    checkout = client.post(
        f"{API}/public/launchcut/checkout",
        json={"email": "t@example.com", "productUrl": "https://x.test", "currency": "INR"},
    )
    assert checkout.json()["amountPaise"] == 100
    reset = client.delete(f"{API}/admin/launchcut-pricing", headers=admin_headers)
    assert reset.status_code == 200
    assert reset.json()["isOverride"] is False


def test_admin_can_filter_launchcut_only(client, db, razorpay_provider, admin_headers):
    from app.core.mongo_utils import utcnow

    checkout = client.post(
        f"{API}/public/launchcut/checkout",
        json={"email": "lc@example.com", "productUrl": "https://ship.example.com"},
    ).json()
    now = utcnow()
    db["marketing_contacts"].insert_one({
        "id": str(uuid.uuid4()),
        "type": "enquiry",
        "name": "Regular",
        "email": "enquiry@example.com",
        "company": None,
        "message": "Hello",
        "status": "new",
        "created_at": now,
        "updated_at": now,
    })
    response = client.get(f"{API}/admin/contacts", params={"type": "launchcut"}, headers=admin_headers)
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["type"] == "launchcut"
    assert items[0]["productUrl"] == "https://ship.example.com"