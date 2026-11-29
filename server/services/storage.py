import logging

logger = logging.getLogger(__name__)


class StorageService:
    """Handles audio file uploads to Supabase Storage."""

    async def upload(self, file_bytes: bytes, filename: str) -> str | None:
        # TODO: implement Supabase Storage upload
        raise NotImplementedError


storage_service = StorageService()
