"""LaunchCut one-time checkout prices (USD + INR) with DB admin overrides."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException, status
from pymongo.database import Database

from app.core.config import settings
from app.core.mongo_utils import utcnow

LaunchCutCurrency = Literal["USD", "INR"]
_SETTINGS_ID = "default"


@dataclass(frozen=True)
class LaunchCutPricing:
    price_usd_cents: int
    price_inr_paise: int
    default_currency: LaunchCutCurrency
    is_override: bool


def _env_usd() -> int:
    return max(int(settings.launchcut_price_usd_cents), 100)


def _env_inr() -> int:
    return max(int(settings.launchcut_price_inr_paise), 100)


def _env_default_currency() -> LaunchCutCurrency:
    cur = (settings.launchcut_default_currency or "USD").upper()
    return "INR" if cur == "INR" else "USD"


def get_launchcut_pricing(db: Database) -> LaunchCutPricing:
    doc = db["launchcut_settings"].find_one({"_id": _SETTINGS_ID})
    if not doc:
        return LaunchCutPricing(
            price_usd_cents=_env_usd(),
            price_inr_paise=_env_inr(),
            default_currency=_env_default_currency(),
            is_override=False,
        )
    return LaunchCutPricing(
        price_usd_cents=max(int(doc.get("price_usd_cents", _env_usd())), 100),
        price_inr_paise=max(int(doc.get("price_inr_paise", _env_inr())), 100),
        default_currency="INR" if doc.get("default_currency") == "INR" else "USD",
        is_override=True,
    )


def resolve_checkout_amount(
    db: Database,
    currency: LaunchCutCurrency | str | None,
) -> tuple[int, LaunchCutCurrency]:
    pricing = get_launchcut_pricing(db)
    if currency and str(currency).upper() == "INR":
        chosen: LaunchCutCurrency = "INR"
    elif currency and str(currency).upper() == "USD":
        chosen = "USD"
    else:
        chosen = pricing.default_currency
    if chosen == "INR":
        return pricing.price_inr_paise, "INR"
    return pricing.price_usd_cents, "USD"


def upsert_launchcut_pricing(
    db: Database,
    *,
    price_usd_cents: int | None,
    price_inr_paise: int | None,
    default_currency: LaunchCutCurrency | None,
) -> LaunchCutPricing:
    if (
        price_usd_cents is not None
        and (price_usd_cents < 100 or price_usd_cents > 10_000_000)
    ):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="USD price must be between $1.00 and $100,000.00")
    if price_inr_paise is not None and (price_inr_paise < 100 or price_inr_paise > 1_000_000_000):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="INR price must be between ₹1 and ₹10,000,000")

    existing = db["launchcut_settings"].find_one({"_id": _SETTINGS_ID}) or {}
    now = utcnow()
    doc = {
        "_id": _SETTINGS_ID,
        "price_usd_cents": price_usd_cents if price_usd_cents is not None else int(existing.get("price_usd_cents", _env_usd())),
        "price_inr_paise": price_inr_paise if price_inr_paise is not None else int(existing.get("price_inr_paise", _env_inr())),
        "default_currency": default_currency or existing.get("default_currency") or _env_default_currency(),
        "updated_at": now,
    }
    if doc["default_currency"] not in ("USD", "INR"):
        doc["default_currency"] = "USD"
    db["launchcut_settings"].update_one({"_id": _SETTINGS_ID}, {"$set": doc}, upsert=True)
    return get_launchcut_pricing(db)


def reset_launchcut_pricing(db: Database) -> LaunchCutPricing:
    db["launchcut_settings"].delete_one({"_id": _SETTINGS_ID})
    return get_launchcut_pricing(db)


def admin_pricing_payload(db: Database) -> dict:
    pricing = get_launchcut_pricing(db)
    return {
        "price_usd_cents": pricing.price_usd_cents,
        "price_inr_paise": pricing.price_inr_paise,
        "default_currency": pricing.default_currency,
        "is_override": pricing.is_override,
        "env_price_usd_cents": _env_usd(),
        "env_price_inr_paise": _env_inr(),
    }