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
    assert body["maxAttachmentBytes"] == settings.launchcut_max_attachment_mb * 1024 * 1024
    assert body["maxAttachmentFiles"] == settings.launchcut_max_attachment_files


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.public_flags: dict[str, bool] = {}

    def upload_bytes(self, key, data, *, content_type=None, bucket=None, public=True):
        self.objects[key] = data
        self.public_flags[key] = public

    def delete_object(self, key, *, bucket=None):
        self.objects.pop(key, None)

    def presigned_get_url(self, key, *, bucket=None, expires_in=3600, download_filename=None):
        return f"https://files.test/{key}?name={download_filename}&exp={expires_in}"


@pytest.fixture()
def storage(monkeypatch):
    from app.providers.storage import factory

    fake = FakeStorage()
    monkeypatch.setattr(factory, "get_storage_provider", lambda: fake)
    return fake


def _start_order(client, **extra):
    response = client.post(
        f"{API}/public/launchcut/checkout",
        json={"email": "maker@example.com", "productUrl": "https://app.example.com", **extra},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _upload(client, payment_id, name="logo.png", data=b"x" * 2048, content_type="image/png"):
    return client.post(
        f"{API}/public/launchcut/orders/{payment_id}/attachments",
        files={"file": (name, data, content_type)},
    )


def test_checkout_stores_notes(client, db, razorpay_provider):
    body = _start_order(client, notes="  Use a friendly tone.\nShow the dashboard first.  ")
    contact = db["marketing_contacts"].find_one({"id": body["contactId"]})
    assert contact["notes"] == "Use a friendly tone.\nShow the dashboard first."
    assert contact["attachments"] == []


def test_checkout_rejects_overlong_notes(client, razorpay_provider):
    response = client.post(
        f"{API}/public/launchcut/checkout",
        json={"email": "a@example.com", "productUrl": "https://x.test", "notes": "n" * 2001},
    )
    assert response.status_code == 422


def test_attachment_upload_is_private_and_recorded(client, db, razorpay_provider, storage):
    order = _start_order(client)
    response = _upload(client, order["paymentId"], name="../my logo?.png")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["attachment"]["filename"] == "my logo_.png"
    assert body["attachment"]["sizeBytes"] == 2048
    assert body["totalBytes"] == 2048
    assert body["fileCount"] == 1
    assert len(storage.objects) == 1
    key = next(iter(storage.objects))
    assert key.startswith(f"launchcut/{order['contactId']}/")
    assert storage.public_flags[key] is False
    contact = db["marketing_contacts"].find_one({"id": order["contactId"]})
    assert contact["attachment_bytes"] == 2048
    assert len(contact["attachments"]) == 1


def test_attachment_total_size_limit(client, db, razorpay_provider, storage, monkeypatch):
    monkeypatch.setattr(settings, "launchcut_max_attachment_mb", 1)
    order = _start_order(client)
    assert _upload(client, order["paymentId"], data=b"a" * 700_000).status_code == 200
    too_big = _upload(client, order["paymentId"], name="b.png", data=b"b" * 400_000)
    assert too_big.status_code == 413
    assert "1 MB" in too_big.json()["detail"]
    assert len(storage.objects) == 1
    assert db["marketing_contacts"].find_one({"id": order["contactId"]})["attachment_bytes"] == 700_000


def test_attachment_single_file_over_limit(client, razorpay_provider, storage, monkeypatch):
    monkeypatch.setattr(settings, "launchcut_max_attachment_mb", 1)
    order = _start_order(client)
    response = _upload(client, order["paymentId"], data=b"a" * (1024 * 1024 + 1))
    assert response.status_code == 413
    assert storage.objects == {}


def test_attachment_file_count_limit(client, razorpay_provider, storage, monkeypatch):
    monkeypatch.setattr(settings, "launchcut_max_attachment_files", 2)
    order = _start_order(client)
    assert _upload(client, order["paymentId"], name="1.png").status_code == 200
    assert _upload(client, order["paymentId"], name="2.png").status_code == 200
    assert _upload(client, order["paymentId"], name="3.png").status_code == 413


def test_attachment_rejects_executables_and_empty_files(client, razorpay_provider, storage):
    order = _start_order(client)
    assert _upload(client, order["paymentId"], name="setup.EXE").status_code == 415
    assert _upload(client, order["paymentId"], name="empty.png", data=b"").status_code == 400
    assert storage.objects == {}


def test_attachment_unknown_order(client, storage):
    assert _upload(client, "does-not-exist").status_code == 404


def test_attachment_expired_unpaid_checkout(client, db, razorpay_provider, storage):
    from datetime import timedelta

    from app.core.mongo_utils import utcnow

    order = _start_order(client)
    db["billing_payments"].update_one(
        {"id": order["paymentId"]}, {"$set": {"created_at": utcnow() - timedelta(hours=25)}}
    )
    assert _upload(client, order["paymentId"]).status_code == 410


def test_admin_sees_notes_and_downloads_attachment(client, db, razorpay_provider, storage, admin_headers):
    order = _start_order(client, notes="Show the dashboard first.")
    attachment = _upload(client, order["paymentId"], name="brand.pdf", content_type="application/pdf").json()["attachment"]

    listing = client.get(f"{API}/admin/contacts", params={"type": "launchcut"}, headers=admin_headers)
    assert listing.status_code == 200
    item = listing.json()["items"][0]
    assert item["notes"] == "Show the dashboard first."
    assert item["attachments"][0]["filename"] == "brand.pdf"
    assert item["attachments"][0]["sizeBytes"] == 2048
    assert "key" not in item["attachments"][0]

    searched = client.get(f"{API}/admin/contacts", params={"search": "dashboard first"}, headers=admin_headers)
    assert searched.json()["total"] == 1

    download = client.get(
        f"{API}/admin/contacts/{order['contactId']}/attachments/{attachment['id']}", headers=admin_headers
    )
    assert download.status_code == 200
    assert download.json()["filename"] == "brand.pdf"
    assert download.json()["url"].startswith("https://files.test/launchcut/")
    assert "exp=600" in download.json()["url"]

    missing = client.get(
        f"{API}/admin/contacts/{order['contactId']}/attachments/nope", headers=admin_headers
    )
    assert missing.status_code == 404


def test_attachment_download_requires_admin(client, razorpay_provider, storage):
    order = _start_order(client)
    attachment = _upload(client, order["paymentId"]).json()["attachment"]
    response = client.get(f"{API}/admin/contacts/{order['contactId']}/attachments/{attachment['id']}")
    assert response.status_code in (401, 403)


def _fulfil(db, order):
    from app.marketing import launchcut as launchcut_service

    return launchcut_service.fulfill_launchcut_payment(
        db, payment_id=order["paymentId"], provider_payment_id="pay_test", provider_order_id=order["orderId"]
    )


def _capture_mail(monkeypatch):
    from app.email.service import email_service

    sent: list[dict] = []
    monkeypatch.setattr(email_service, "send_html_email", lambda **kw: sent.append(kw) or True)
    monkeypatch.setattr(settings, "marketing_orders_email", "atharva@example.com, sainath@example.com")
    monkeypatch.setattr(settings, "launchcut_from_email", "orders@launch-cut.com")
    monkeypatch.setattr(settings, "launchcut_support_email", "")
    return sent


def test_paid_order_email_includes_notes_and_attachment_links(client, db, razorpay_provider, storage, monkeypatch):
    sent = _capture_mail(monkeypatch)
    order = _start_order(client, notes="Please <b>show</b> pricing")
    _upload(client, order["paymentId"], name="deck.pdf", content_type="application/pdf")

    _fulfil(db, order)

    admin_mail = next(mail for mail in sent if mail["to"] == ["atharva@example.com", "sainath@example.com"])
    assert "Please &lt;b&gt;show&lt;/b&gt; pricing" in admin_mail["html"]
    assert "<b>show</b>" not in admin_mail["html"]
    assert "https://files.test/launchcut/" in admin_mail["html"]
    assert "deck.pdf" in admin_mail["html"]
    assert "https://files.test/launchcut/" in admin_mail["text"]
    customer_mail = next(mail for mail in sent if mail["to"] == "maker@example.com")
    assert "deck.pdf" in customer_mail["html"]
    assert "https://files.test" not in customer_mail["html"]
    assert "https://files.test" not in customer_mail["text"]


def test_paid_order_sends_one_customer_and_one_team_email_with_headers(client, db, razorpay_provider, storage, monkeypatch):
    sent = _capture_mail(monkeypatch)
    order = _start_order(client, notes="hello")

    _fulfil(db, order)

    assert len(sent) == 2
    customer = next(m for m in sent if m["to"] == "maker@example.com")
    team = next(m for m in sent if isinstance(m["to"], list))
    assert customer["from_email"] == team["from_email"] == "LaunchCut <orders@launch-cut.com>"
    assert customer["reply_to"] == "atharva@example.com"  # falls back to first team address
    assert team["reply_to"] == "maker@example.com"  # replying reaches the customer
    for mail in sent:
        assert mail["html"].lstrip().lower().startswith("<!doctype html")
        assert mail["text"].strip()
    assert customer["subject"].startswith("Order confirmed")
    assert "$99" in customer["html"] or "₹" in customer["html"]
    assert "pay_test" in customer["html"] and "pay_test" in team["html"]
    assert "/admin/contacts?type=launchcut" in team["html"]


def test_fulfilment_is_idempotent_and_never_double_emails(client, db, razorpay_provider, storage, monkeypatch):
    sent = _capture_mail(monkeypatch)
    order = _start_order(client)

    _fulfil(db, order)
    _fulfil(db, order)  # e.g. confirm call followed by the Razorpay webhook

    assert len(sent) == 2


def test_one_failing_email_does_not_block_the_other_or_fulfilment(client, db, razorpay_provider, storage, monkeypatch):
    from app.email.service import email_service

    delivered: list[dict] = []

    def flaky(**kw):
        if kw["to"] == "maker@example.com":
            raise RuntimeError("resend down")
        delivered.append(kw)
        return True

    monkeypatch.setattr(email_service, "send_html_email", flaky)
    monkeypatch.setattr(settings, "marketing_orders_email", "atharva@example.com")
    order = _start_order(client)

    result = _fulfil(db, order)

    assert result["status"] == "paid"
    assert len(delivered) == 1 and delivered[0]["to"] == ["atharva@example.com"]


def test_team_recipients_parse_and_weekend_deadline():
    from datetime import datetime, timezone

    from app.marketing.launchcut_emails import IST, delivery_deadline, parse_recipients

    assert parse_recipients(" A@x.com; b@y.io ,a@x.com\nnot-an-email  <c@z.co> ") == ["A@x.com", "b@y.io", "c@z.co"]
    assert parse_recipients(None) == [] and parse_recipients("") == []

    wed = datetime(2026, 12, 16, 10, 0, tzinfo=timezone.utc)  # Wednesday
    assert delivery_deadline(wed) == wed.astimezone(IST) + __import__("datetime").timedelta(hours=48)
    sat = datetime(2026, 12, 19, 10, 0, tzinfo=timezone.utc)  # Saturday -> clock starts Monday 00:00 IST
    due = delivery_deadline(sat)
    assert (due.year, due.month, due.day, due.hour) == (2026, 12, 23, 0)


def test_email_header_injection_and_html_escaping():
    from datetime import datetime, timezone

    from app.marketing.launchcut_emails import OrderEmailData, build_admin_email, build_customer_email

    data = OrderEmailData(
        name='Eve\r\nBcc: x@evil.test <script>alert(1)</script>',
        email="eve@example.com",
        product_url='javascript:alert(1)',
        notes="<img src=x onerror=alert(1)>",
        amount_label="$99",
        currency="USD",
        order_ref="LC-ABCD1234",
        payment_id="p",
        razorpay_payment_id="pay_1",
        razorpay_order_id="order_1",
        paid_at=datetime(2026, 12, 16, 10, 0, tzinfo=timezone.utc),
        contact_id="c",
    )
    for mail in (build_admin_email(data), build_customer_email(data)):
        assert "<script>" not in mail["html"] and "<img src=x" not in mail["html"]
        assert 'href="javascript:' not in mail["html"]
        assert "\n" not in mail["subject"] and "\r" not in mail["subject"]


def test_admin_launchcut_pricing_override(client, db, admin_headers, monkeypatch, razorpay_provider):
    monkeypatch.setattr(settings, "launchcut_price_usd_cents", 9900)
    monkeypatch.setattr(settings, "launchcut_price_inr_paise", 829900)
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

# ── Admin LaunchCut workspace ────────────────────────────────────────────────


def _seed_workspace(client, db, storage):
    """Paid USD order (late, with notes+file), paid INR order (on time), fresh pending, abandoned pending."""
    from datetime import timedelta

    from app.core.mongo_utils import utcnow

    late = _start_order(client, notes="Show the dashboard first", email="late@example.com", name="Late Buyer")
    _upload(client, late["paymentId"], name="brand.pdf", data=b"p" * 4096, content_type="application/pdf")
    ontime = _start_order(client, email="ontime@example.com", name="On Time", currency="INR")
    fresh = _start_order(client, email="fresh@example.com")
    stale = _start_order(client, email="stale@example.com")
    now = utcnow()
    db["billing_payments"].update_one(
        {"id": late["paymentId"]},
        {"$set": {"status": "paid", "paid_at": now - timedelta(days=5), "provider_payment_id": "pay_LATE1", "created_at": now - timedelta(days=5)}},
    )
    db["marketing_contacts"].update_one({"id": late["contactId"]}, {"$set": {"payment_status": "paid"}})
    db["billing_payments"].update_one(
        {"id": ontime["paymentId"]},
        {"$set": {"status": "paid", "paid_at": now, "provider_payment_id": "pay_ONTIME1"}},
    )
    db["marketing_contacts"].update_one(
        {"id": ontime["contactId"]}, {"$set": {"payment_status": "paid", "status": "in_progress"}}
    )
    old = now - timedelta(days=2)
    db["billing_payments"].update_one({"id": stale["paymentId"]}, {"$set": {"created_at": old}})
    db["marketing_contacts"].update_one({"id": stale["contactId"]}, {"$set": {"created_at": old}})
    return {"late": late, "ontime": ontime, "fresh": fresh, "stale": stale}


def test_admin_launchcut_overview_kpis(client, db, razorpay_provider, storage, admin_headers):
    _seed_workspace(client, db, storage)

    response = client.get(f"{API}/admin/launchcut/overview", headers=admin_headers)

    assert response.status_code == 200, response.text
    body = response.json()
    revenue = {row["currency"]: row for row in body["revenueAllTime"]}
    assert revenue["USD"]["orders"] == 1 and revenue["USD"]["paidMinor"] == 9900 and revenue["USD"]["averageMinor"] == 9900
    assert revenue["INR"]["orders"] == 1 and revenue["INR"]["paidMinor"] == 829900
    assert [row["currency"] for row in body["revenue30d"]] == ["USD", "INR"]  # USD first
    assert body["paidAllTime"] == 2 and body["paid30d"] == 2
    assert body["checkoutsAllTime"] == 4
    assert body["pendingCheckouts"] == 2 and body["abandonedCheckouts"] == 1
    assert body["conversion30d"] == 0.5
    assert body["pipeline"] == {"new": 1, "inProgress": 1, "resolved": 0}
    assert body["attention"] == {"overdue": 1, "dueSoon": 0, "notStarted": 1}
    assert body["files"]["ordersWithFiles"] == 1 and body["files"]["totalFiles"] == 1
    assert body["files"]["totalBytes"] == 4096 and body["files"]["ordersWithNotes"] == 1
    assert len(body["daily"]) == 30
    assert sum(day["paid"] for day in body["daily"]) == 2
    assert body["funnel30d"]["checkoutsStarted"] == 4 and body["funnel30d"]["paid"] == 2
    assert body["funnel30d"]["checkoutClicks"] == 4  # one server-side click per checkout start


def test_admin_launchcut_overview_empty_is_safe(client, db, admin_headers):
    body = client.get(f"{API}/admin/launchcut/overview", headers=admin_headers).json()
    assert body["revenueAllTime"] == [] and body["paidAllTime"] == 0
    assert body["conversion30d"] == 0 and body["conversionAllTime"] == 0
    assert len(body["daily"]) == 30


def test_admin_launchcut_orders_join_payment_and_files(client, db, razorpay_provider, storage, admin_headers):
    seeded = _seed_workspace(client, db, storage)

    body = client.get(f"{API}/admin/launchcut/orders", headers=admin_headers).json()

    assert body["total"] == 4
    by_email = {row["email"]: row for row in body["items"]}
    late = by_email["late@example.com"]
    assert late["orderRef"].startswith("LC-") and late["orderRef"] == "LC-" + seeded["late"]["paymentId"].replace("-", "")[:8].upper()
    assert late["notes"] == "Show the dashboard first"
    assert [(a["filename"], a["sizeBytes"]) for a in late["attachments"]] == [("brand.pdf", 4096)]
    assert late["attachmentBytes"] == 4096
    assert "key" not in late["attachments"][0]
    assert late["payment"]["status"] == "paid" and late["payment"]["amountMinor"] == 9900
    assert late["payment"]["currency"] == "USD" and late["payment"]["providerPaymentId"] == "pay_LATE1"
    assert late["overdue"] is True and late["dueAt"] is not None
    ontime = by_email["ontime@example.com"]
    assert ontime["payment"]["currency"] == "INR" and ontime["overdue"] is False and ontime["status"] == "in_progress"
    assert by_email["stale@example.com"]["abandoned"] is True
    assert by_email["fresh@example.com"]["abandoned"] is False
    assert by_email["fresh@example.com"]["payment"]["status"] == "pending"
    assert by_email["fresh@example.com"]["dueAt"] is None


def test_admin_launchcut_orders_filters_and_search(client, db, razorpay_provider, storage, admin_headers):
    seeded = _seed_workspace(client, db, storage)

    def emails(**params):
        data = client.get(f"{API}/admin/launchcut/orders", params=params, headers=admin_headers).json()
        return sorted(row["email"] for row in data["items"])

    assert emails(payment="paid") == ["late@example.com", "ontime@example.com"]
    assert emails(payment="pending") == ["fresh@example.com", "stale@example.com"]
    assert emails(status="in_progress") == ["ontime@example.com"]
    assert emails(attention="overdue") == ["late@example.com"]
    assert emails(attention="not_started") == ["late@example.com"]
    assert emails(search="brand.pdf") == ["late@example.com"]  # attachment filename
    assert emails(search="dashboard first") == ["late@example.com"]  # notes
    assert emails(search="pay_ONTIME1") == ["ontime@example.com"]  # Razorpay payment id
    ref = "LC-" + seeded["fresh"]["paymentId"].replace("-", "")[:8].upper()
    assert emails(search=ref) == ["fresh@example.com"]  # order reference
    assert emails(search="nobody-here") == []
    paged = client.get(f"{API}/admin/launchcut/orders", params={"pageSize": 2, "page": 2}, headers=admin_headers).json()
    assert paged["total"] == 4 and paged["totalPages"] == 2 and len(paged["items"]) == 2


def test_admin_launchcut_failed_payments_are_separate(client, db, razorpay_provider, storage, admin_headers):
    order = _start_order(client, email="failed@example.com")
    db["billing_payments"].update_one({"id": order["paymentId"]}, {"$set": {"status": "failed"}})
    emails = lambda payment: [  # noqa: E731
        r["email"] for r in client.get(f"{API}/admin/launchcut/orders", params={"payment": payment}, headers=admin_headers).json()["items"]
    ]
    assert emails("failed") == ["failed@example.com"]
    assert emails("pending") == []
    assert client.get(f"{API}/admin/launchcut/overview", headers=admin_headers).json()["failedPayments"] == 1


def test_admin_launchcut_endpoints_require_platform_admin(client, db, razorpay_provider):
    assert client.get(f"{API}/admin/launchcut/overview").status_code in (401, 403)
    assert client.get(f"{API}/admin/launchcut/orders").status_code in (401, 403)
