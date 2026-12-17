from __future__ import annotations

import logging
import mimetypes
import re
from datetime import timedelta, timezone
from html import escape
from typing import Any

from fastapi import HTTPException, UploadFile, status
from pymongo.database import Database

from app.billing.razorpay import RazorpayAdapter
from app.billing.service import PAYMENT_STATUS_PAID, PAYMENT_STATUS_PENDING, PAYMENT_STATUS_CREATED
from app.core.config import settings
from app.core.mongo_utils import new_id, utcnow
from app.email.service import email_service
from app.marketing.launchcut_emails import (
    EmailAttachment,
    OrderEmailData,
    build_admin_email,
    build_customer_email,
    parse_recipients,
)
from app.marketing.launchcut_pricing import resolve_checkout_amount
from app.marketing.schemas import EventRequest
from app.marketing import service as marketing_service

logger = logging.getLogger(__name__)

PRODUCT_URL_RE = re.compile(r"^https?://", re.I)

_UPLOAD_CHUNK = 1024 * 1024
_UNPAID_UPLOAD_WINDOW = timedelta(hours=24)
_BLOCKED_EXTENSIONS = {
    "exe", "bat", "cmd", "com", "scr", "msi", "dll", "vbs", "ps1", "jar", "apk",
}


def max_attachment_bytes() -> int:
    return int(settings.launchcut_max_attachment_mb) * 1024 * 1024


def _safe_filename(raw: str | None) -> str:
    name = (raw or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    name = re.sub(r"[^A-Za-z0-9._ \-()]", "_", name).strip(" .")
    if not name:
        name = "file"
    if len(name) > 120:
        stem, dot, ext = name.rpartition(".")
        ext = ext[:12] if dot else ""
        name = (stem[: 120 - len(ext) - 1] + "." + ext) if ext else name[:120]
    return name


def _attachment_out(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["id"],
        "filename": item["filename"],
        "size_bytes": int(item.get("size_bytes") or 0),
        "content_type": item.get("content_type"),
        "uploaded_at": item.get("uploaded_at"),
    }


def _format_money(amount_minor: int, currency: str) -> str:
    if currency == "INR":
        return f"₹{amount_minor / 100:,.0f}"
    return f"${amount_minor / 100:,.2f}".rstrip("0").rstrip(".")


def _customer_name(name: str | None, email: str) -> str:
    if name and name.strip():
        return name.strip()
    local = email.split("@", 1)[0].replace(".", " ").replace("_", " ").strip()
    return local.title() if local else "Customer"


def create_checkout(
    db: Database,
    *,
    email: str,
    product_url: str,
    name: str | None,
    currency: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    product_url = product_url.strip()
    notes = (notes or "").strip() or None
    if not PRODUCT_URL_RE.match(product_url):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Product URL must start with http:// or https://")

    adapter = RazorpayAdapter()
    if not adapter.configured:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Checkout is not configured yet")

    amount, checkout_currency = resolve_checkout_amount(db, currency)
    now = utcnow()
    contact_id = new_id()
    payment_id = new_id()
    display_name = _customer_name(name, email)
    message = f"LaunchCut order — product URL: {product_url}"

    marketing_service.record_event(
        db,
        EventRequest(event="contact_click", path="/", source="launchcut"),
    )

    db["marketing_contacts"].insert_one(
        {
            "id": contact_id,
            "type": "launchcut",
            "name": display_name,
            "email": email.lower(),
            "company": None,
            "message": message,
            "product_url": product_url,
            "notes": notes,
            "attachments": [],
            "attachment_bytes": 0,
            "payment_id": payment_id,
            "payment_status": "pending",
            "status": "new",
            "created_at": now,
            "updated_at": now,
        }
    )

    db["billing_payments"].insert_one(
        {
            "id": payment_id,
            "purpose": "launchcut",
            "plan_key": "launchcut",
            "contact_id": contact_id,
            "workspace_id": None,
            "user_id": None,
            "product_url": product_url,
            "customer_email": email.lower(),
            "customer_name": display_name,
            "list_price_paise": amount,
            "discount_paise": 0,
            "amount_paise": amount,
            "currency": checkout_currency,
            "coupon_id": None,
            "coupon_code": None,
            "status": PAYMENT_STATUS_CREATED,
            "provider": "razorpay",
            "provider_order_id": None,
            "provider_payment_id": None,
            "created_at": now,
            "updated_at": now,
            "paid_at": None,
        }
    )

    checkout = adapter.create_order(
        amount_paise=amount,
        currency=checkout_currency,
        receipt=payment_id.replace("-", "")[:40],
        notes={
            "payment_id": payment_id,
            "contact_id": contact_id,
            "purpose": "launchcut",
            "product_url": product_url[:200],
        },
    )
    db["billing_payments"].update_one(
        {"id": payment_id},
        {
            "$set": {
                "provider_order_id": checkout["orderId"],
                "status": PAYMENT_STATUS_PENDING,
                "updated_at": utcnow(),
            }
        },
    )

    return {
        **checkout,
        "paymentId": payment_id,
        "contactId": contact_id,
        "amountPaise": amount,
        "currency": checkout_currency,
        "listPricePaise": amount,
    }


def _as_aware(value):
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def add_attachment(db: Database, *, payment_id: str, upload: UploadFile) -> dict[str, Any]:
    """Store one customer reference file against a LaunchCut order (private S3 object)."""
    payment = db["billing_payments"].find_one({"id": payment_id, "purpose": "launchcut"})
    if not payment or not payment.get("contact_id"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    if payment["status"] != PAYMENT_STATUS_PAID:
        created = _as_aware(payment.get("created_at"))
        if created and utcnow().replace(tzinfo=timezone.utc) - created > _UNPAID_UPLOAD_WINDOW:
            raise HTTPException(status_code=status.HTTP_410_GONE, detail="This checkout expired. Start a new order.")

    contact = db["marketing_contacts"].find_one({"id": payment["contact_id"], "type": "launchcut"})
    if not contact:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")

    filename = _safe_filename(upload.filename)
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension in _BLOCKED_EXTENSIONS:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="This file type is not accepted.")

    limit = max_attachment_bytes()
    max_files = int(settings.launchcut_max_attachment_files)
    used = int(contact.get("attachment_bytes") or 0)
    existing = contact.get("attachments") or []
    if len(existing) >= max_files:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"You can attach up to {max_files} files.",
        )
    remaining = limit - used
    if remaining <= 0:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Attachments are limited to {settings.launchcut_max_attachment_mb} MB in total.",
        )

    chunks: list[bytes] = []
    size = 0
    while True:
        chunk = upload.file.read(_UPLOAD_CHUNK)
        if not chunk:
            break
        size += len(chunk)
        if size > remaining:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Attachments are limited to {settings.launchcut_max_attachment_mb} MB in total.",
            )
        chunks.append(chunk)
    if size == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The file is empty.")
    data = b"".join(chunks)
    del chunks

    content_type = (upload.content_type or mimetypes.guess_type(filename)[0] or "application/octet-stream")[:120]
    attachment_id = new_id()
    key = f"launchcut/{contact['id']}/{attachment_id}-{filename}"

    from app.providers.storage.factory import get_storage_provider

    storage = get_storage_provider()
    storage.upload_bytes(key, data, content_type=content_type, public=False)

    item = {
        "id": attachment_id,
        "filename": filename,
        "size_bytes": size,
        "content_type": content_type,
        "key": key,
        "uploaded_at": utcnow(),
    }
    # Atomic guard so parallel uploads cannot exceed the total size / file count.
    updated = db["marketing_contacts"].find_one_and_update(
        {
            "id": contact["id"],
            "attachment_bytes": {"$lte": limit - size},
            f"attachments.{max_files - 1}": {"$exists": False},
        },
        {
            "$push": {"attachments": item},
            "$inc": {"attachment_bytes": size},
            "$set": {"updated_at": utcnow()},
        },
        return_document=True,
    )
    if updated is None:
        storage.delete_object(key)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Attachments are limited to {settings.launchcut_max_attachment_mb} MB and {max_files} files.",
        )
    return {
        "attachment": _attachment_out(item),
        "total_bytes": int(updated.get("attachment_bytes") or size),
        "file_count": len(updated.get("attachments") or []),
    }


def attachment_download(db: Database, *, contact_id: str, attachment_id: str) -> dict[str, str]:
    contact = db["marketing_contacts"].find_one({"id": contact_id, "type": "launchcut"})
    item = next((a for a in (contact or {}).get("attachments") or [] if a.get("id") == attachment_id), None)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    from app.providers.storage.factory import get_storage_provider

    url = get_storage_provider().presigned_get_url(
        item["key"], expires_in=600, download_filename=item["filename"]
    )
    return {"url": url, "filename": item["filename"]}


def _format_bytes(size: int) -> str:
    if size >= 1024 * 1024:
        return f"{size / (1024 * 1024):.1f} MB"
    return f"{max(1, round(size / 1024))} KB"


def confirm_checkout(
    db: Database,
    *,
    payment_id: str,
    razorpay_order_id: str | None,
    razorpay_payment_id: str | None,
    razorpay_signature: str | None,
) -> dict[str, Any]:
    payment = db["billing_payments"].find_one({"id": payment_id, "purpose": "launchcut"})
    if not payment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    if payment["status"] == PAYMENT_STATUS_PAID:
        return {"status": "paid", "contactId": payment.get("contact_id")}

    if not razorpay_order_id or not razorpay_payment_id or not razorpay_signature:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing Razorpay payment details")

    expected_order = payment.get("provider_order_id")
    if expected_order and expected_order != razorpay_order_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Order mismatch")

    adapter = RazorpayAdapter()
    if not adapter.verify_payment_signature(
        order_id=razorpay_order_id,
        payment_id=razorpay_payment_id,
        signature=razorpay_signature,
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment verification failed")

    return fulfill_launchcut_payment(
        db,
        payment_id=payment_id,
        provider_payment_id=razorpay_payment_id,
        provider_order_id=razorpay_order_id,
    )


def fulfill_launchcut_payment(
    db: Database,
    *,
    payment_id: str,
    provider_payment_id: str,
    provider_order_id: str | None = None,
) -> dict[str, Any]:
    payment = db["billing_payments"].find_one({"id": payment_id, "purpose": "launchcut"})
    if not payment:
        logger.warning("launchcut fulfill: payment %s not found", payment_id)
        return {"status": "missing"}

    if payment["status"] == PAYMENT_STATUS_PAID:
        return {"status": "paid", "contactId": payment.get("contact_id")}

    now = utcnow()
    # Atomic transition: if the confirm call and the Razorpay webhook race, only one wins and
    # only the winner sends the emails.
    claimed = db["billing_payments"].find_one_and_update(
        {"id": payment_id, "status": {"$ne": PAYMENT_STATUS_PAID}},
        {
            "$set": {
                "status": PAYMENT_STATUS_PAID,
                "provider_payment_id": provider_payment_id,
                "provider_order_id": provider_order_id or payment.get("provider_order_id"),
                "paid_at": now,
                "updated_at": now,
            }
        },
    )
    if claimed is None:
        return {"status": "paid", "contactId": payment.get("contact_id")}

    contact_id = payment.get("contact_id")
    contact = None
    if contact_id:
        contact = db["marketing_contacts"].find_one_and_update(
            {"id": contact_id},
            {"$set": {"payment_status": "paid", "updated_at": now}},
            return_document=True,
        )

    if contact:
        _send_launchcut_emails(
            contact,
            {**payment, "provider_payment_id": provider_payment_id,
             "provider_order_id": provider_order_id or payment.get("provider_order_id")},
            paid_at=now,
        )

    logger.info("launchcut payment fulfilled payment_id=%s contact_id=%s", payment_id, contact_id)
    return {"status": "paid", "contactId": contact_id}


def _launchcut_sender() -> str:
    address = (settings.launchcut_from_email or settings.resend_from_email or "").strip()
    if address.lower().endswith("@resend.dev"):
        logger.warning(
            "LaunchCut email is using the Resend test sender %s: it can only deliver to the Resend account "
            "owner. Set LAUNCHCUT_FROM_EMAIL to an address on a verified domain.",
            address,
        )
    return f"LaunchCut <{address}>" if "<" not in address else address


def _send_launchcut_emails(contact: dict, payment: dict, *, paid_at=None) -> None:
    """Send the customer confirmation and the internal new-order alert. Never raises."""
    recipients = parse_recipients(settings.marketing_orders_email or settings.admin_email)
    support = (settings.launchcut_support_email or (recipients[0] if recipients else "") or "").strip()
    customer_email = (contact.get("email") or payment.get("customer_email") or "").strip()
    currency = (payment.get("currency") or "USD").upper()
    when = _as_aware(paid_at or payment.get("paid_at") or utcnow())
    payment_id = str(payment.get("id") or "")
    attachments = contact.get("attachments") or []

    def build(*, signed: bool) -> OrderEmailData:
        items: list[EmailAttachment] = []
        storage = None
        if signed and attachments:
            try:
                from app.providers.storage.factory import get_storage_provider

                storage = get_storage_provider()
            except Exception:  # noqa: BLE001 — never block fulfilment on email link generation
                logger.exception("launchcut storage unavailable for email links contact_id=%s", contact.get("id"))
        for a in attachments:
            url = None
            if storage is not None:
                try:
                    url = storage.presigned_get_url(a["key"], expires_in=604800, download_filename=a["filename"])
                except Exception:  # noqa: BLE001
                    logger.exception("launchcut attachment link failed contact_id=%s", contact.get("id"))
            items.append(EmailAttachment(a["filename"], _format_bytes(int(a.get("size_bytes") or 0)), url))
        return OrderEmailData(
            name=(contact.get("name") or "").strip(),
            email=customer_email,
            product_url=contact.get("product_url") or payment.get("product_url") or "",
            notes=(contact.get("notes") or "").strip(),
            amount_label=_format_money(int(payment.get("amount_paise") or 0), currency),
            currency=currency,
            order_ref="LC-" + payment_id.replace("-", "")[:8].upper(),
            payment_id=payment_id,
            razorpay_payment_id=str(payment.get("provider_payment_id") or ""),
            razorpay_order_id=str(payment.get("provider_order_id") or ""),
            paid_at=when,
            contact_id=str(contact.get("id") or ""),
            attachments=items,
            site_url=settings.launchcut_site_url,
            support_email=support,
            admin_url=f"{settings.frontend_url.rstrip('/')}/admin/contacts?type=launchcut",
            attachment_links_note="Download links expire in 7 days. Files stay available from the admin page.",
        )

    sender = _launchcut_sender()
    if customer_email:
        try:
            mail = build_customer_email(build(signed=False))
            email_service.send_html_email(
                to=customer_email,
                subject=mail["subject"],
                html=mail["html"],
                text=mail["text"],
                from_email=sender,
                reply_to=support or None,
            )
        except Exception:  # noqa: BLE001
            logger.exception("launchcut customer email failed contact_id=%s", contact.get("id"))

    if recipients:
        try:
            mail = build_admin_email(build(signed=True))
            email_service.send_html_email(
                to=recipients,
                subject=mail["subject"],
                html=mail["html"],
                text=mail["text"],
                from_email=sender,
                reply_to=customer_email or None,
            )
        except Exception:  # noqa: BLE001
            logger.exception("launchcut admin email failed contact_id=%s", contact.get("id"))
    else:
        logger.warning("launchcut order email skipped: MARKETING_ORDERS_EMAIL / ADMIN_EMAIL not set")
