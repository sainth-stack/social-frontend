from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.admin.router import router as admin_router
from app.billing.router import admin_coupons_router
from app.billing.router import router as billing_router
from app.billing.router import webhooks_router as billing_webhooks_router
from app.auth.router import router as auth_router
from app.dayflow.ai import router as dayflow_ai_router
from app.dayflow.assistant import router as dayflow_assistant_router
from app.dayflow.money import router as dayflow_money_router
from app.dayflow.router import router as dayflow_router
from app.core.bootstrap import seed_platform_admin
from app.core.config import settings
from app.core.cors_origins import resolved_cors_origins
from app.core.database import init_db
from app.core.exceptions import register_exception_handlers
from app.core.logging_config import configure_logging
from app.core.request_logging import RequestLoggingMiddleware
from app.marketing.router import router as marketing_router
from app.plans.router import router as plans_router
from app.social.router import oauth_callback_router as social_oauth_callback_router
from app.social.router import router as social_router
from app.workspaces.router import router as workspaces_router
from workers.redis.client import ping_redis

logger = logging.getLogger(__name__)


def create_app() -> FastAPI:
    configure_logging(json_logs=settings.json_logs)

    if settings.jwt_secret_key == "CHANGE_ME_IN_PRODUCTION" and not settings.debug:
        logger.warning(
            "JWT_SECRET_KEY is still the insecure default. Set a strong secret before production."
        )

    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        debug=settings.debug,
    )

    register_exception_handlers(app)
    app.add_middleware(RequestLoggingMiddleware)

    origins, cors_allow_all = resolved_cors_origins()
    cors_kwargs: dict = {
        "allow_credentials": True,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
        "allow_private_network": True,
    }

    def _add_cors(**extra: object) -> None:
        try:
            app.add_middleware(CORSMiddleware, **cors_kwargs, **extra)
        except TypeError:
            slim = {k: v for k, v in cors_kwargs.items() if k != "allow_private_network"}
            app.add_middleware(CORSMiddleware, **slim, **extra)

    if cors_allow_all:
        if not settings.debug:
            logger.warning("CORS_ORIGINS allows any origin — use explicit hosts if you need a tighter policy.")
        # file:// and some editor previews send Origin: null; allow in debug only.
        origin_regex = r"(https?://.*|null)" if settings.debug else r"https?://.*"
        _add_cors(allow_origin_regex=origin_regex)
    else:
        _add_cors(allow_origins=origins)
    app.add_middleware(GZipMiddleware, minimum_size=1024)

    @app.get("/health", tags=["health"])
    def health() -> dict:
        db_ok = False
        redis_ok = False
        try:
            from app.core.database import get_database
            get_database().command("ping")
            db_ok = True
        except Exception as exc:
            logger.warning("Health DB check failed: %s", exc)
        try:
            redis_ok = ping_redis()
        except Exception as exc:
            logger.warning("Health Redis check failed: %s", exc)

        status_str = "ok" if db_ok else "degraded"
        return {
            "status": status_str,
            "service": settings.app_name,
            "checks": {
                "database": "ok" if db_ok else "error",
                "redis": "ok" if redis_ok else "error",
            },
        }

    @app.on_event("startup")
    def _startup() -> None:
        import concurrent.futures

        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(init_db)
            try:
                future.result(timeout=15)
            except concurrent.futures.TimeoutError:
                print("[db] startup check timed out (non-fatal) — continuing anyway")
            except Exception as exc:
                print(f"[db] startup check failed (non-fatal): {exc}")

        try:
            seed_platform_admin()
        except Exception as exc:
            print(f"[bootstrap] platform admin seed failed (non-fatal): {exc}")

        from app.auth.google import google_oauth_configured
        from app.core.config import settings as app_settings

        print(
            "[auth] Google sign-in:",
            "enabled" if google_oauth_configured() else "disabled (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)",
        )
        print(
            f"[ai] Image provider: {app_settings.image_provider.upper()} "
            f"(env IMAGE_PROVIDER=auto|gemini|bedrock; restart after change)",
        )

    app.include_router(auth_router, prefix=settings.api_v1_prefix)
    app.include_router(workspaces_router, prefix=settings.api_v1_prefix)
    app.include_router(plans_router, prefix=settings.api_v1_prefix)
    app.include_router(billing_router, prefix=settings.api_v1_prefix)
    app.include_router(billing_webhooks_router, prefix=settings.api_v1_prefix)
    app.include_router(admin_coupons_router, prefix=settings.api_v1_prefix)
    app.include_router(admin_router, prefix=settings.api_v1_prefix)
    app.include_router(marketing_router, prefix=settings.api_v1_prefix)
    app.include_router(social_router, prefix=settings.api_v1_prefix)
    app.include_router(social_oauth_callback_router)
    app.include_router(dayflow_router, prefix=settings.api_v1_prefix)
    app.include_router(dayflow_ai_router, prefix=settings.api_v1_prefix)
    app.include_router(dayflow_money_router, prefix=settings.api_v1_prefix)
    app.include_router(dayflow_assistant_router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
