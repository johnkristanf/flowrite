import logging

logger = logging.getLogger(__name__)


class ConstructionService:
    """Transforms transcripts into polished written content via AI."""

    async def construct(self, transcript: str) -> str | None:
        # TODO: implement AI content construction
        raise NotImplementedError


construction_service = ConstructionService()
