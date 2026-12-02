from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from pydantic.alias_generators import to_camel

ContactStatus = Literal["new", "in_progress", "resolved"]
ContactType = Literal["enquiry", "launchcut"]
ContactPaymentStatus = Literal["pending", "paid"]
MarketingEvent = Literal["page_view", "signup_click", "contact_click"]


class ContactRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    company: str | None = Field(default=None, max_length=160)
    message: str = Field(min_length=10, max_length=5000)
    website: str | None = Field(default=None, max_length=2048)

    @field_validator("name", "email", "company", "message", "website", mode="before")
    @classmethod
    def strip_fields(cls, value):
        return value.strip() if isinstance(value, str) else value


class ContactReceivedOut(BaseModel):
    id: uuid.UUID
    status: Literal["received"] = "received"


class EventRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event: MarketingEvent
    path: Literal["/"]


class EventReceivedOut(BaseModel):
    status: Literal["received"] = "received"


class ContactStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ContactStatus


class CamelOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class LaunchCutCheckoutRequest(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
        populate_by_name=True,
        alias_generator=to_camel,
    )

    email: EmailStr
    product_url: str = Field(min_length=8, max_length=2048)
    name: str | None = Field(default=None, max_length=100)
    website: str | None = Field(default=None, max_length=2048)


class LaunchCutCheckoutOut(CamelOut):
    mode: Literal["checkout"] = "checkout"
    provider: str = "razorpay"
    payment_id: str
    contact_id: str
    order_id: str
    key_id: str
    amount_paise: int
    currency: str
    list_price_paise: int


class LaunchCutConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, alias_generator=to_camel)

    payment_id: str
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class LaunchCutConfirmOut(CamelOut):
    status: Literal["paid"]
    contact_id: str


class ContactOut(CamelOut):
    id: uuid.UUID
    type: ContactType = "enquiry"
    name: str
    email: str
    company: str | None
    message: str
    product_url: str | None = None
    payment_status: ContactPaymentStatus | None = None
    payment_id: str | None = None
    status: ContactStatus
    created_at: datetime
    updated_at: datetime


class ContactListOut(CamelOut):
    items: list[ContactOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class MarketingDailyOut(CamelOut):
    date: date
    page_views: int
    signup_clicks: int
    contact_clicks: int
    contacts: int


class MarketingAnalyticsOut(CamelOut):
    page_views_30d: int = Field(alias="pageViews30d")
    signup_clicks_30d: int = Field(alias="signupClicks30d")
    contact_clicks_30d: int = Field(alias="contactClicks30d")
    contacts_30d: int = Field(alias="contacts30d")
    new_contacts: int
    in_progress_contacts: int
    resolved_contacts: int
    daily: list[MarketingDailyOut]