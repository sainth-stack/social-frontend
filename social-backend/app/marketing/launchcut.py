from __future__ import annotations

import logging
import re
from html import escape
from typing import Any

from fastapi import HTTPException, status
from pymongo.database import Database

from app.billing.razorpay import RazorpayAdapter
from app.billing.service import PAYMENT_STATUS_PAID, PAYMENT_STATUS_PENDING, PAYMENT_STATUS_CREATED
from app.core.config import settings
from app.core.mongo_utils import new_id, utcnow
from app.email.service import email_service
from app.marketing.launchcut_pricing import resolve_checkout_amount
from app.marketing.schemas import EventRequest
from app.marketing import service as marketing_service

logger = logging.getLogger(__name__)

PRODUCT_URL_RE = re.compile(r"^https?://", re.I)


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
) -> dict[str, Any]:
    product_url = product_url.strip()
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
    db["billing_payments"].update_one(
        {"id": payment_id},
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

    contact_id = payment.get("contact_id")
    contact = None
    if contact_id:
        contact = db["marketing_contacts"].find_one_and_update(
            {"id": contact_id},
            {"$set": {"payment_status": "paid", "updated_at": now}},
            return_document=True,
        )

    if contact:
        _send_launchcut_emails(contact, payment)

    logger.info("launchcut payment fulfilled payment_id=%s contact_id=%s", payment_id, contact_id)
    return {"status": "paid", "contactId": contact_id}


def _send_launchcut_emails(contact: dict, payment: dict) -> None:
    name = escape(contact.get("name") or "there")
    email = contact.get("email") or payment.get("customer_email")
    product_url = escape(contact.get("product_url") or payment.get("product_url") or "")
    amount_minor = int(payment.get("amount_paise") or 0)
    currency = (payment.get("currency") or "USD").upper()
    amount_label = _format_money(amount_minor, currency)

    if email:
        customer_html = f"""
        <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1e293b">
          <h2 style="margin:0 0 12px;font-size:20px">Thanks — your LaunchCut order is in</h2>
          <p style="margin:0 0 16px;line-height:1.5">Hi {name},</p>
          <p style="margin:0 0 16px;line-height:1.5">
            We received your payment of <strong>{amount_label}</strong> for a 30-second launch video.
            Your 48-hour window starts now (weekend orders start Monday).
          </p>
          <p style="margin:0 0 8px;line-height:1.5"><strong>Product URL:</strong></p>
          <p style="margin:0 0 16px;line-height:1.5;word-break:break-all"><a href="{product_url}">{product_url}</a></p>
          <p style="margin:0;font-size:13px;color:#64748b;line-height:1.5">
            One round of changes is included. Reply to this email if you need anything else.
          </p>
        </div>
        """
        email_service.send_html_email(
            to=email,
            subject="LaunchCut order confirmed",
            html=customer_html,
        )

    notify_to = (settings.marketing_orders_email or settings.admin_email or "").strip()
    if notify_to:
        admin_html = f"""
        <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1e293b">
          <h2 style="margin:0 0 12px;font-size:20px">New LaunchCut order</h2>
          <p style="margin:0 0 8px"><strong>Customer:</strong> {name} &lt;{escape(email or "")}&gt;</p>
          <p style="margin:0 0 8px"><strong>Amount:</strong> {amount_label} ({currency})</p>
          <p style="margin:0 0 8px"><strong>Product URL:</strong> <a href="{product_url}">{product_url}</a></p>
          <p style="margin:0 0 8px"><strong>Submission ID:</strong> {escape(str(contact.get("id") or ""))}</p>
          <p style="margin:0 0 8px"><strong>Payment ID:</strong> {escape(str(payment.get("id") or ""))}</p>
        </div>
        """
        email_service.send_html_email(
            to=notify_to,
            subject="LaunchCut: new paid order",
            html=admin_html,
        )