from fastapi import Request
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import is_access_authenticated, router
from app.core.config import get_settings
from app.core.paths import get_resource_root
from app.db.database import create_all_tables
from app.services.builtin_seed import seed_builtin_soups

settings = get_settings()
app = FastAPI(title=settings.app_name)
AUTH_EXEMPT_PATHS = {"/api/health", "/api/config", "/api/auth"}

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")
app.include_router(router)


@app.middleware("http")
async def require_api_access(request: Request, call_next):
    if (
        settings.access_password
        and request.url.path.startswith("/api/")
        and request.url.path not in AUTH_EXEMPT_PATHS
        and not is_access_authenticated(request, settings)
    ):
        return JSONResponse(
            status_code=401,
            content={
                "detail": "请先输入访问密码。",
                "error": "请先输入访问密码。",
                "authRequired": True,
            },
        )
    return await call_next(request)

public_dir = get_resource_root() / "public"
if public_dir.exists():
    app.mount("/", StaticFiles(directory=public_dir, html=True), name="public")


@app.on_event("startup")
async def on_startup() -> None:
    await create_all_tables()
    await seed_builtin_soups()


@app.on_event("shutdown")
async def on_shutdown() -> None:
    from app.db.database import engine

    await engine.dispose()
