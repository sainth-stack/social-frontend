from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pymongo.database import Database

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import enforce_rate_limit
from app.billing.razorpay import RazorpayAdapter
from app.marketing import launchcut, service
from app.marketing.launchcut_pricing import get_launchcut_pricing
from app.marketing.schemas import (
    ContactReceivedOut,
    ContactRequest,
    EventReceivedOut,
    EventRequest,
    LaunchCutAttachmentUploadOut,
    LaunchCutCheckoutOut,
    LaunchCutCheckoutRequest,
    LaunchCutConfirmOut,
    LaunchCutConfirmRequest,
    LaunchCutPublicConfigOut,
    LaunchCutReadyOut,
)

router = APIRouter(prefix="/public", tags=["marketing"])


@router.post("/contact", response_model=ContactReceivedOut)
def submit_contact(
    payload: ContactRequest, request: Request, db: Database = Depends(get_db)
) -> ContactReceivedOut:
    enforce_rate_limit(request, key_prefix="marketing_contact", limit=5, window_seconds=60)
    return service.create_contact(db, payload)


@router.post("/events", response_model=EventReceivedOut)
def submit_event(
    payload: EventRequest, request: Request, db: Database = Depends(get_db)
) -> EventReceivedOut:
    enforce_rate_limit(request, key_prefix="marketing_events", limit=120, window_seconds=60)
    service.record_event(db, payload)
    return EventReceivedOut()


@router.get("/launchcut/ready", response_model=LaunchCutReadyOut)
def launchcut_ready() -> LaunchCutReadyOut:
    return LaunchCutReadyOut(ready=RazorpayAdapter().configured)


@router.get("/launchcut/config", response_model=LaunchCutPublicConfigOut)
def launchcut_public_config(db: Database = Depends(get_db)) -> LaunchCutPublicConfigOut:
    pricing = get_launchcut_pricing(db)
    return LaunchCutPublicConfigOut(
        ready=RazorpayAdapter().configured,
        price_usd_cents=pricing.price_usd_cents,
        price_inr_paise=pricing.price_inr_paise,
        default_currency=pricing.default_currency,
        max_attachment_bytes=launchcut.max_attachment_bytes(),
        max_attachment_files=settings.launchcut_max_attachment_files,
    )


@router.post("/launchcut/checkout", response_model=LaunchCutCheckoutOut)
def launchcut_checkout(
    payload: LaunchCutCheckoutRequest, request: Request, db: Database = Depends(get_db)
) -> LaunchCutCheckoutOut:
    if payload.website and payload.website.strip():
        raise HTTPException(status_code=400, detail="Invalid request")
    enforce_rate_limit(request, key_prefix="launchcut_checkout", limit=8, window_seconds=60)
    session = launchcut.create_checkout(
        db,
        email=str(payload.email).lower(),
        product_url=payload.product_url.strip(),
        name=payload.name,
        currency=payload.currency,
        notes=payload.notes,
    )
    return LaunchCutCheckoutOut(
        payment_id=session["paymentId"],
        contact_id=session["contactId"],
        order_id=session["orderId"],
        key_id=session["keyId"],
        amount_paise=session["amountPaise"],
        currency=session["currency"],
        list_price_paise=session["listPricePaise"],
    )


@router.post(
    "/launchcut/orders/{payment_id}/attachments",
    response_model=LaunchCutAttachmentUploadOut,
)
def launchcut_upload_attachment(
    payment_id: str,
    request: Request,
    file: UploadFile = File(...),
    db: Database = Depends(get_db),
) -> LaunchCutAttachmentUploadOut:
    enforce_rate_limit(request, key_prefix="launchcut_upload", limit=20, window_seconds=60)
    result = launchcut.add_attachment(db, payment_id=payment_id, upload=file)
    return LaunchCutAttachmentUploadOut(**result)


@router.post("/launchcut/confirm", response_model=LaunchCutConfirmOut)
def launchcut_confirm(
    payload: LaunchCutConfirmRequest, request: Request, db: Database = Depends(get_db)
) -> LaunchCutConfirmOut:
    enforce_rate_limit(request, key_prefix="launchcut_confirm", limit=20, window_seconds=60)
    result = launchcut.confirm_checkout(
        db,
        payment_id=payload.payment_id,
        razorpay_order_id=payload.razorpay_order_id,
        razorpay_payment_id=payload.razorpay_payment_id,
        razorpay_signature=payload.razorpay_signature,
    )
    contact_id = result.get("contactId") or ""
    return LaunchCutConfirmOut(status="paid", contact_id=str(contact_id))