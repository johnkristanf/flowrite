from routers.auth import router as auth_router
from routers.transcribe import router as transcribe_router

__all__ = [
    "auth_router",
    "transcribe_router",
]
