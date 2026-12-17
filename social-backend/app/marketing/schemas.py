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
MarketingSource = Literal["earnedvoice", "launchcut"]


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
    path: Literal["/", "/checkout"]
    source: MarketingSource = "earnedvoice"


class EventReceivedOut(BaseModel):
    status: Literal["received"] = "received"


class ContactStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ContactStatus


class CamelOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


LaunchCutCurrency = Literal["USD", "INR"]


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
    currency: LaunchCutCurrency | None = None
    notes: str | None = Field(default=None, max_length=2000)
    website: str | None = Field(default=None, max_length=2048)


class LaunchCutAttachmentOut(CamelOut):
    id: str
    filename: str
    size_bytes: int
    content_type: str | None = None
    uploaded_at: datetime | None = None


class LaunchCutAttachmentUploadOut(CamelOut):
    attachment: LaunchCutAttachmentOut
    total_bytes: int
    file_count: int


class LaunchCutAttachmentDownloadOut(CamelOut):
    url: str
    filename: str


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


class LaunchCutReadyOut(CamelOut):
    ready: bool


class LaunchCutPublicConfigOut(CamelOut):
    ready: bool
    price_usd_cents: int
    price_inr_paise: int
    default_currency: LaunchCutCurrency
    max_attachment_bytes: int
    max_attachment_files: int


class LaunchCutAdminPricingOut(CamelOut):
    price_usd_cents: int
    price_inr_paise: int
    default_currency: LaunchCutCurrency
    is_override: bool
    env_price_usd_cents: int
    env_price_inr_paise: int


class LaunchCutAdminPricingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, alias_generator=to_camel)

    price_usd_cents: int | None = Field(default=None, ge=100, le=10_000_000)
    price_inr_paise: int | None = Field(default=None, ge=100, le=1_000_000_000)
    default_currency: LaunchCutCurrency | None = None


class ContactOut(CamelOut):
    id: uuid.UUID
    type: ContactType = "enquiry"
    name: str
    email: str
    company: str | None
    message: str
    product_url: str | None = None
    notes: str | None = None
    attachments: list[LaunchCutAttachmentOut] = Field(default_factory=list)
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


class MarketingSiteMetricsOut(CamelOut):
    page_views: int = 0
    signup_clicks: int = 0
    contact_clicks: int = 0
    submissions: int = 0
    paid_orders: int = 0


class MarketingDailyOut(CamelOut):
    date: date
    page_views: int
    signup_clicks: int
    contact_clicks: int
    contacts: int
    enquiries: int = 0
    launchcut_orders: int = Field(default=0, alias="launchcutOrders")
    launchcut_paid: int = Field(default=0, alias="launchcutPaid")
    earned_voice: MarketingSiteMetricsOut = Field(default_factory=MarketingSiteMetricsOut, alias="earnedVoice")
    launch_cut: MarketingSiteMetricsOut = Field(default_factory=MarketingSiteMetricsOut, alias="launchCut")


class MarketingStatusCountsOut(CamelOut):
    new: int = 0
    in_progress: int = Field(default=0, alias="inProgress")
    resolved: int = 0


class MarketingAnalyticsOut(CamelOut):
    page_views_30d: int = Field(alias="pageViews30d")
    signup_clicks_30d: int = Field(alias="signupClicks30d")
    contact_clicks_30d: int = Field(alias="contactClicks30d")
    contacts_30d: int = Field(alias="contacts30d")
    enquiries_30d: int = Field(default=0, alias="enquiries30d")
    launchcut_orders_30d: int = Field(default=0, alias="launchcutOrders30d")
    launchcut_paid_30d: int = Field(default=0, alias="launchcutPaid30d")
    earned_voice: MarketingSiteMetricsOut = Field(default_factory=MarketingSiteMetricsOut, alias="earnedVoice")
    launch_cut: MarketingSiteMetricsOut = Field(default_factory=MarketingSiteMetricsOut, alias="launchCut")
    new_contacts: int
    in_progress_contacts: int
    resolved_contacts: int
    enquiry_status: MarketingStatusCountsOut = Field(
        default_factory=MarketingStatusCountsOut, alias="enquiryStatus"
    )
    launchcut_status: MarketingStatusCountsOut = Field(
        default_factory=MarketingStatusCountsOut, alias="launchcutStatus"
    )
    daily: list[MarketingDailyOut]

# ── Admin: LaunchCut workspace (overview + orders) ─────────────────────────────

LaunchCutPaymentFilter = Literal["all", "paid", "pending", "failed"]
LaunchCutAttentionFilter = Literal["overdue", "due_soon", "not_started"]


class LaunchCutMoneyOut(CamelOut):
    currency: str
    paid_minor: int
    orders: int
    average_minor: int


class LaunchCutPipelineOut(CamelOut):
    new: int = 0
    in_progress: int = 0
    resolved: int = 0


class LaunchCutAttentionOut(CamelOut):
    overdue: int = 0
    due_soon: int = 0
    not_started: int = 0


class LaunchCutFilesOut(CamelOut):
    orders_with_files: int = 0
    orders_with_notes: int = 0
    total_files: int = 0
    total_bytes: int = 0


class LaunchCutFunnelOut(CamelOut):
    page_views: int = 0
    checkout_clicks: int = 0
    checkouts_started: int = 0
    paid: int = 0


class LaunchCutDailyOut(CamelOut):
    date: date
    page_views: int = 0
    checkouts: int = 0
    paid: int = 0
    revenue_usd_minor: int = 0
    revenue_inr_minor: int = 0


class LaunchCutOverviewOut(CamelOut):
    generated_at: datetime
    revenue_all_time: list[LaunchCutMoneyOut]
    revenue_30d: list[LaunchCutMoneyOut] = Field(alias="revenue30d")
    paid_all_time: int
    paid_30d: int = Field(alias="paid30d")
    checkouts_all_time: int
    checkouts_30d: int = Field(alias="checkouts30d")
    pending_checkouts: int
    abandoned_checkouts: int
    failed_payments: int
    conversion_30d: float = Field(alias="conversion30d")
    conversion_all_time: float
    pipeline: LaunchCutPipelineOut
    attention: LaunchCutAttentionOut
    files: LaunchCutFilesOut
    funnel_30d: LaunchCutFunnelOut = Field(alias="funnel30d")
    daily: list[LaunchCutDailyOut]


class LaunchCutPaymentOut(CamelOut):
    id: str
    status: str
    amount_minor: int
    list_price_minor: int
    discount_minor: int = 0
    currency: str
    coupon_code: str | None = None
    provider_order_id: str | None = None
    provider_payment_id: str | None = None
    created_at: datetime | None = None
    paid_at: datetime | None = None


class LaunchCutOrderOut(CamelOut):
    id: str
    order_ref: str
    name: str
    email: str
    product_url: str | None = None
    notes: str | None = None
    attachments: list[LaunchCutAttachmentOut] = Field(default_factory=list)
    attachment_bytes: int = 0
    status: ContactStatus
    payment_status: str
    payment: LaunchCutPaymentOut | None = None
    due_at: datetime | None = None
    overdue: bool = False
    due_soon: bool = False
    abandoned: bool = False
    created_at: datetime
    updated_at: datetime


class LaunchCutOrderListOut(CamelOut):
    items: list[LaunchCutOrderOut]
    total: int
    page: int
    page_size: int
    total_pages: int
