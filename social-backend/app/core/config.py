"""Application settings for the OpsBrain AI Social Media Manager backend."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[2] / ".env"),
        env_ignore_empty=True,
        extra="ignore",
    )

    # ── App ───────────────────────────────────────────────────────────────────
    app_name: str = Field(default="OpsBrain AI Social Media Manager", validation_alias="APP_NAME")
    debug: bool = Field(default=False, validation_alias="DEBUG")
    json_logs: bool = Field(default=False, validation_alias="JSON_LOGS")
    api_v1_prefix: str = Field(default="/api/v1", validation_alias="API_V1_PREFIX")
    cors_origins: str = Field(
        default="http://localhost:3001,http://localhost:3000",
        validation_alias="CORS_ORIGINS",
    )
    frontend_url: str = Field(default="http://localhost:3001", validation_alias="FRONTEND_URL")

    # ── Auth ──────────────────────────────────────────────────────────────────
    jwt_secret_key: str = Field(default="CHANGE_ME_IN_PRODUCTION", validation_alias="JWT_SECRET_KEY")
    jwt_algorithm: str = Field(default="HS256", validation_alias="JWT_ALGORITHM")
    access_token_exp_minutes: int = Field(default=60 * 24 * 7, validation_alias="ACCESS_TOKEN_EXP_MINUTES")
    credential_encryption_key: str = Field(default="", validation_alias="CREDENTIAL_ENCRYPTION_KEY")

    # ── Google OAuth (user sign-in) ───────────────────────────────────────────
    google_client_id: str = Field(default="", validation_alias="GOOGLE_CLIENT_ID")
    google_client_secret: str = Field(default="", validation_alias="GOOGLE_CLIENT_SECRET")
    google_redirect_uri: str = Field(
        default="http://localhost:8000/api/v1/auth/google/callback",
        validation_alias="GOOGLE_REDIRECT_URI",
    )

    @property
    def resolved_google_redirect_uri(self) -> str:
        """OAuth callback on the API host. Same domain as FRONTEND_URL when nginx proxies /api."""
        explicit = (self.google_redirect_uri or "").strip()
        default_local = "http://localhost:8000/api/v1/auth/google/callback"
        if explicit and explicit != default_local:
            return explicit
        front = self.frontend_url.rstrip("/")
        if front.startswith("https://") and "localhost" not in front and "127.0.0.1" not in front:
            return f"{front}{self.api_v1_prefix}/auth/google/callback"
        return explicit or default_local

    # ── Platform admin bootstrap ──────────────────────────────────────────────
    admin_email: Optional[str] = Field(default=None, validation_alias="ADMIN_EMAIL")
    admin_password: Optional[str] = Field(default=None, validation_alias="ADMIN_PASSWORD")

    # ── Database — MongoDB ────────────────────────────────────────────────────
    mongodb_url: str = Field(default="mongodb://localhost:27017", validation_alias="MONGODB_URL")
    mongodb_db_name: str = Field(default="social_media", validation_alias="MONGODB_DB_NAME")

    # ── Cache / Queue — Redis ──────────────────────────────────────────────────
    redis_url: str = Field(default="redis://localhost:6379/0", validation_alias="REDIS_URL")
    celery_broker_url: Optional[str] = Field(default=None, validation_alias="CELERY_BROKER_URL")
    celery_result_backend: Optional[str] = Field(default=None, validation_alias="CELERY_RESULT_BACKEND")

    @property
    def resolved_celery_broker_url(self) -> str:
        return self.celery_broker_url or self.redis_url

    @property
    def resolved_celery_result_backend(self) -> str:
        return self.celery_result_backend or self.redis_url

    # ── LLM — AWS Bedrock ─────────────────────────────────────────────────────
    bedrock_model_id: str = Field(default="", validation_alias="BEDROCK_MODEL_ID")
    bedrock_region: Optional[str] = Field(default=None, validation_alias="BEDROCK_REGION")
    bedrock_aws_access_key_id: Optional[str] = Field(
        default=None, validation_alias="BEDROCK_AWS_ACCESS_KEY_ID"
    )
    bedrock_aws_secret_access_key: Optional[str] = Field(
        default=None, validation_alias="BEDROCK_AWS_SECRET_ACCESS_KEY"
    )
    bedrock_image_model_id: str = Field(
        default="stability.stable-image-ultra-v1:1",
        validation_alias="BEDROCK_IMAGE_MODEL_ID",
    )
    bedrock_image_quality: str = Field(
        default="premium",
        validation_alias="BEDROCK_IMAGE_QUALITY",
    )
    # Stability SD3.5 → usually us-west-2. Nova Canvas (Legacy) → us-east-1.
    bedrock_image_region: Optional[str] = Field(
        default=None,
        validation_alias="BEDROCK_IMAGE_REGION",
    )
    image_candidates: int = Field(default=2, ge=1, le=4, validation_alias="IMAGE_CANDIDATES")
    bedrock_vision_model_id: str = Field(default="", validation_alias="BEDROCK_VISION_MODEL_ID")
    bedrock_image_services_region: str = Field(default="us-west-2", validation_alias="BEDROCK_IMAGE_SERVICES_REGION")
    gemini_api_key: str = Field(default="", validation_alias="GEMINI_API_KEY", repr=False)
    gemini_image_model_id: str = Field(
        default="gemini-3.1-flash-lite-image",
        validation_alias="GEMINI_IMAGE_MODEL_ID",
    )
    gemini_image_size: str = Field(default="1K", validation_alias="GEMINI_IMAGE_SIZE")
    # Image backend when the client does not send X-AI-Image-Model: auto | gemini | bedrock
    image_provider: str = Field(default="auto", validation_alias="IMAGE_PROVIDER")
    video_generation_enabled: bool = Field(default=False, validation_alias="VIDEO_GENERATION_ENABLED")
    pexels_api_key: str = Field(default="", validation_alias="PEXELS_API_KEY", repr=False)
    ai_provider_pricing_json: str = Field(default="{}", validation_alias="AI_PROVIDER_PRICING_JSON")

    # ── Dayflow planner app ───────────────────────────────────────────────────
    dayflow_bedrock_model_id: str = Field(
        default="global.anthropic.claude-sonnet-4-6",
        validation_alias="DAYFLOW_BEDROCK_MODEL_ID",
    )
    dayflow_bedrock_region: Optional[str] = Field(default=None, validation_alias="DAYFLOW_BEDROCK_REGION")
    dayflow_ai_plans_per_hour: int = Field(default=20, ge=1, validation_alias="DAYFLOW_AI_PLANS_PER_HOUR")
    dayflow_statement_uploads_per_hour: int = Field(default=30, ge=1, validation_alias="DAYFLOW_STATEMENT_UPLOADS_PER_HOUR")
    dayflow_money_ai_per_hour: int = Field(default=30, ge=1, validation_alias="DAYFLOW_MONEY_AI_PER_HOUR")
    dayflow_assistant_messages_per_hour: int = Field(default=60, ge=1, validation_alias="DAYFLOW_ASSISTANT_MESSAGES_PER_HOUR")

    @field_validator("image_provider", mode="before")
    @classmethod
    def normalize_image_provider(cls, value: object) -> str:
        raw = str(value or "auto").strip().lower()
        if raw in ("auto", ""):
            return "auto"
        if raw in ("gemini", "google"):
            return "gemini"
        if raw in ("bedrock", "aws", "stability", "ultra"):
            return "bedrock"
        raise ValueError("IMAGE_PROVIDER must be one of: auto, gemini, bedrock (aliases: google, aws, stability)")

    @field_validator("ai_provider_pricing_json")
    @classmethod
    def validate_provider_pricing(cls, value: str) -> str:
        import json
        from decimal import Decimal, InvalidOperation
        import math

        configuration = json.loads(value)
        if not isinstance(configuration, dict):
            raise ValueError("AI_PROVIDER_PRICING_JSON must be a model-keyed object")
        for model, entry in configuration.items():
            if not model or not isinstance(entry, dict) or entry.get("currency", "USD") != "USD":
                raise ValueError("Invalid USD provider pricing entry")
            for key in ("inputPerMillionUsd", "outputPerMillionUsd", "cacheReadPerMillionUsd",
                        "cacheWritePerMillionUsd", "imagePerUnitUsd"):
                if key in entry:
                    try:
                        rate = Decimal(str(entry[key]))
                    except InvalidOperation as exc:
                        raise ValueError("Provider rates must be valid numbers") from exc
                    if isinstance(entry[key], bool) or not rate.is_finite() or rate < 0 or not math.isfinite(float(rate)):
                        raise ValueError("Provider rates must be finite and nonnegative")
            for key in ("region", "version", "source", "aliasOf"):
                if key in entry and (not isinstance(entry[key], str) or not entry[key].strip()):
                    raise ValueError(f"{key} must be a nonempty string")
        return value

    @property
    def resolved_bedrock_region(self) -> str:
        """Text models (Converse). Default us-east-1 — not S3 region."""
        return (self.bedrock_region or "us-east-1").strip()

    @property
    def resolved_bedrock_image_region(self) -> str:
        """Region must match where the image model is enabled in Model access."""
        explicit = (self.bedrock_image_region or "").strip()
        if explicit:
            return explicit
        model = (self.bedrock_image_model_id or "stability.stable-image-ultra-v1:1").strip()
        if model.startswith("stability."):
            return "us-west-2"
        if "nova-canvas" in model.lower():
            return "us-east-1"
        return (self.bedrock_region or "us-west-2").strip()

    @property
    def resolved_bedrock_access_key_id(self) -> Optional[str]:
        return self.bedrock_aws_access_key_id or self.aws_access_key_id

    @property
    def resolved_bedrock_secret_access_key(self) -> Optional[str]:
        return self.bedrock_aws_secret_access_key or self.aws_secret_access_key

    # ── Object Storage — Amazon S3 ────────────────────────────────────────────
    aws_access_key_id: Optional[str] = Field(default=None, validation_alias="AWS_ACCESS_KEY_ID")
    aws_secret_access_key: Optional[str] = Field(
        default=None, validation_alias="AWS_SECRET_ACCESS_KEY"
    )
    aws_region: str = Field(default="ap-south-1", validation_alias="AWS_REGION")
    aws_bucket_name: Optional[str] = Field(default=None, validation_alias="AWS_BUCKET_NAME")
    aws_storage_prefix: str = Field(default="peers", validation_alias="AWS_STORAGE_PREFIX")

    # ── Meta (Facebook + Instagram) OAuth ─────────────────────────────────────
    meta_app_id: str = Field(default="", validation_alias="META_APP_ID")
    meta_app_secret: str = Field(default="", validation_alias="META_APP_SECRET")
    meta_api_version: str = Field(default="v19.0", validation_alias="META_API_VERSION")
    meta_social_redirect_uri: str = Field(
        default="http://localhost:8000/api/v1/social/oauth/{platform}/callback",
        validation_alias="META_SOCIAL_REDIRECT_URI",
    )
    meta_instagram_app_id: str = Field(default="", validation_alias="META_INSTAGRAM_APP_ID")
    meta_instagram_app_secret: str = Field(default="", validation_alias="META_INSTAGRAM_APP_SECRET")
    meta_instagram_redirect_uri: str = Field(default="", validation_alias="META_INSTAGRAM_REDIRECT_URI")

    # ── LinkedIn OAuth ─────────────────────────────────────────────────────────
    linkedin_client_id: str = Field(default="", validation_alias="LINKEDIN_CLIENT_ID")
    linkedin_client_secret: str = Field(default="", validation_alias="LINKEDIN_CLIENT_SECRET")
    linkedin_redirect_uri: str = Field(
        default="http://localhost:8000/api/v1/social/oauth/linkedin/callback",
        validation_alias="LINKEDIN_REDIRECT_URI",
    )
    linkedin_organization_scopes: bool = Field(
        default=False, validation_alias="LINKEDIN_ORGANIZATION_SCOPES"
    )

    # ── X (Twitter) OAuth 2.0 PKCE ─────────────────────────────────────────────
    x_client_id: str = Field(default="", validation_alias="X_CLIENT_ID")
    x_client_secret: str = Field(default="", validation_alias="X_CLIENT_SECRET")
    x_redirect_uri: str = Field(
        default="http://localhost:8000/api/v1/social/oauth/x/callback",
        validation_alias="X_REDIRECT_URI",
    )

    # ── Email — Resend (shared with OpsBrain-Backend) ─────────────────────────
    resend_api_key: Optional[str] = Field(default=None, validation_alias="RESEND_API_KEY")
    resend_from_email: str = Field(
        default="noreply@opsbrainai.com", validation_alias="RESEND_FROM_EMAIL"
    )

    # ── Billing — Razorpay (Pro ₹499 / Growth ₹999 per month) ─────────────────
    razorpay_key_id: Optional[str] = Field(default=None, validation_alias="RAZORPAY_KEY_ID")
    razorpay_key_secret: Optional[str] = Field(
        default=None, validation_alias="RAZORPAY_KEY_SECRET"
    )
    razorpay_webhook_secret: Optional[str] = Field(
        default=None, validation_alias="RAZORPAY_WEBHOOK_SECRET"
    )
    billing_pro_monthly_paise: int = Field(default=49900, validation_alias="BILLING_PRO_MONTHLY_PAISE")
    billing_growth_monthly_paise: int = Field(
        default=99900, validation_alias="BILLING_GROWTH_MONTHLY_PAISE"
    )

    # ── LaunchCut (one-time $99 USD via Razorpay + marketing_contacts) ───────
    launchcut_price_usd_cents: int = Field(
        default=9900, validation_alias="LAUNCHCUT_PRICE_USD_CENTS"
    )
    launchcut_price_inr_paise: int = Field(
        default=829900, validation_alias="LAUNCHCUT_PRICE_INR_PAISE"
    )
    launchcut_default_currency: str = Field(
        default="USD", validation_alias="LAUNCHCUT_DEFAULT_CURRENCY"
    )
    launchcut_currency: str = Field(default="USD", validation_alias="LAUNCHCUT_CURRENCY")
    # Customer reference files uploaded on the LaunchCut checkout page (total per order).
    launchcut_max_attachment_mb: int = Field(
        default=50, ge=1, le=200, validation_alias="LAUNCHCUT_MAX_ATTACHMENT_MB"
    )
    launchcut_max_attachment_files: int = Field(
        default=10, ge=1, le=50, validation_alias="LAUNCHCUT_MAX_ATTACHMENT_FILES"
    )
    # Comma-separated list of internal recipients for "new paid order" emails.
    marketing_orders_email: Optional[str] = Field(
        default=None, validation_alias="MARKETING_ORDERS_EMAIL"
    )
    # Customer-facing sender for LaunchCut mail, e.g. "orders@launch-cut.com". Must be on a domain
    # verified in Resend; falls back to RESEND_FROM_EMAIL. Display name is added automatically.
    launchcut_from_email: Optional[str] = Field(default=None, validation_alias="LAUNCHCUT_FROM_EMAIL")
    # Reply-To on customer emails (a monitored inbox). Falls back to the first order-notification address.
    launchcut_support_email: Optional[str] = Field(
        default=None, validation_alias="LAUNCHCUT_SUPPORT_EMAIL"
    )
    launchcut_site_url: str = Field(default="https://launch-cut.com", validation_alias="LAUNCHCUT_SITE_URL")

    # ── Misc ──────────────────────────────────────────────────────────────────
    default_workspace_timezone: str = Field(
        default="Asia/Kolkata", validation_alias="DEFAULT_WORKSPACE_TIMEZONE"
    )


settings = Settings()
