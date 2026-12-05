from routers.auth import router as auth_router
from routers.drafts import router as drafts_router
from routers.linkedin import router as linkedin_router
from routers.transcribe import router as transcribe_router

__all__ = [
    "auth_router",
    "drafts_router",
    "linkedin_router",
    "transcribe_router",
]
