from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from core.config import settings
from core.security import get_current_user
from db.session import get_db
from schemas.linkedin import (
    LinkedInConnectRequest,
    LinkedInConnectResponse,
    LinkedInMediaUploadResponse,
    LinkedInPublishRequest,
    LinkedInPublishResponse,
    LinkedInStatusResponse,
)
from services.linkedin import linkedin_service

router = APIRouter(tags=["linkedin"])


@router.post("/linkedin/connect", response_model=LinkedInConnectResponse)
def connect_linkedin(
    request: LinkedInConnectRequest | None = Body(default=None),
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LinkedInConnectResponse:
    app_redirect_uri = request.app_redirect_uri if request else None
    return LinkedInConnectResponse(
        authorization_url=linkedin_service.create_authorization_url(
            db, user_id, app_redirect_uri=app_redirect_uri
        )
    )


@router.get("/linkedin/callback")
async def linkedin_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    if error:
        detail = error_description or f"LinkedIn authorization failed ({error})"
        raise HTTPException(status_code=400, detail=detail)
    if not code or not state:
        raise HTTPException(status_code=400, detail="LinkedIn authorization response is incomplete")
    redirect_uri = await linkedin_service.handle_callback(db, code, state)
    return RedirectResponse(url=redirect_uri, status_code=303)


@router.get("/linkedin/status", response_model=LinkedInStatusResponse)
def linked_in_status(
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LinkedInStatusResponse:
    return LinkedInStatusResponse(connected=linkedin_service.is_connected(db, user_id))


@router.post("/linkedin/media", response_model=LinkedInMediaUploadResponse)
async def upload_linkedin_media(
    file: UploadFile = File(...),
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LinkedInMediaUploadResponse:
    file_bytes = await file.read()
    content_type = file.content_type or "application/octet-stream"
    media_urn, media_type = await linkedin_service.upload_media(
        db, user_id, file_bytes=file_bytes, content_type=content_type
    )
    return LinkedInMediaUploadResponse(media_urn=media_urn, media_type=media_type)


@router.post("/publish/linkedin", response_model=LinkedInPublishResponse)
async def publish_to_linkedin(
    request: LinkedInPublishRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LinkedInPublishResponse:
    post_url = await linkedin_service.publish(
        db,
        user_id,
        request.content,
        media_urns=request.media_urns,
        media_title=request.media_title,
        media_alt_text=request.media_alt_text,
    )
    return LinkedInPublishResponse(post_url=post_url)
