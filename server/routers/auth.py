from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from core.security import get_uid_from_token
from db.session import get_db
from models.profile import Profile
from schemas.auth import GoogleAuthRequest, UserResponse
from services.supabase import verify_supabase_user

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/google", response_model=UserResponse)
async def handle_google_signin(req: GoogleAuthRequest, db: Session = Depends(get_db)):
    user_id = req.user_id
    email = req.email
    full_name = req.full_name or "Flowrite User"
    avatar_url = req.avatar_url

    # Verify access token: local JWT decode first (fast, no network), then Auth API fallback
    if req.access_token:
        local_uid = get_uid_from_token(req.access_token)
        if local_uid:
            user_id = local_uid
        else:
            verified = await verify_supabase_user(req.access_token)
            if verified:
                user_id = verified.get("id", user_id)
                email = verified.get("email") or email
                meta = verified.get("user_metadata") or {}
                full_name = meta.get("full_name") or meta.get("name") or full_name
                avatar_url = meta.get("avatar_url") or avatar_url

    profile = db.get(Profile, user_id)
    if not profile:
        profile = Profile(
            id=user_id,
            email=email,
            full_name=full_name,
            avatar_url=avatar_url,
        )
        db.add(profile)
    else:
        if email:
            profile.email = email
        if full_name:
            profile.full_name = full_name
        if avatar_url:
            profile.avatar_url = avatar_url

    db.commit()
    db.refresh(profile)
    return profile


@router.get("/me/{user_id}", response_model=UserResponse)
def get_user_profile(user_id: str, db: Session = Depends(get_db)):
    profile = db.get(Profile, user_id)
    if not profile:
        profile = Profile(id=user_id, full_name="Flowrite User")
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile
