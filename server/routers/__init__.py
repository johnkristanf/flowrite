from routers.auth import router as auth_router
from routers.recordings import router as recordings_router
from routers.drafts import router as drafts_router

__all__ = [
    "auth_router",
    "recordings_router",
    "drafts_router",
]
