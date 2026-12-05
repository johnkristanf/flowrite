import base64
import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlparse

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from constants.linkedin import (
    LINKEDIN_AUTHORIZE_URL,
    LINKEDIN_POSTS_URL,
    LINKEDIN_TOKEN_URL,
    LINKEDIN_USERINFO_URL,
    OAUTH_STATE_TTL,
)
from core.config import settings
from models.linkedin import LinkedInConnection, LinkedInOAuthState

logger = logging.getLogger(__name__)


class LinkedInService:
    def _require_oauth_settings(self) -> tuple[str, str, str]:
        client_id = settings.LINKEDIN_CLIENT_ID
        client_secret = settings.LINKEDIN_CLIENT_SECRET
        redirect_uri = settings.LINKEDIN_REDIRECT_URI
        if not client_id or not client_secret or not redirect_uri:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="LinkedIn OAuth is not configured",
            )
        return client_id, client_secret, redirect_uri

    @staticmethod
    def _fernet() -> Fernet:
        key = settings.LINKEDIN_TOKEN_ENCRYPTION_KEY
        if not key:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="LinkedIn token encryption is not configured",
            )
        try:
            return Fernet(key.encode("ascii"))
        except (ValueError, UnicodeEncodeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="LinkedIn token encryption key is invalid",
            ) from exc

    @staticmethod
    def _validate_app_redirect_uri(uri: str) -> str:
        parsed = urlparse(uri)
        scheme = parsed.scheme.lower()
        if scheme in {"flowrite", "exp", "exps"}:
            return uri
        if scheme in {"http", "https"} and parsed.hostname in {"localhost", "127.0.0.1"}:
            return uri
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported app redirect URI",
        )

    def create_authorization_url(
        self,
        db: Session,
        user_id: str,
        app_redirect_uri: str | None = None,
    ) -> str:
        client_id, _, redirect_uri = self._require_oauth_settings()
        self._fernet()
        if app_redirect_uri:
            validated = self._validate_app_redirect_uri(app_redirect_uri)
            encoded_redirect = (
                base64.urlsafe_b64encode(validated.encode("utf-8"))
                .decode("ascii")
                .rstrip("=")
            )
            state = f"{secrets.token_urlsafe(24)}.{encoded_redirect}"
        else:
            state = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc)
        db.execute(
            delete(LinkedInOAuthState).where(LinkedInOAuthState.expires_at <= now)
        )
        db.add(
            LinkedInOAuthState(
                state_hash=hashlib.sha256(state.encode("utf-8")).hexdigest(),
                user_id=user_id,
                expires_at=now + OAUTH_STATE_TTL,
            )
        )
        db.commit()
        params = {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "openid profile w_member_social",
            "state": state,
        }
        return f"{LINKEDIN_AUTHORIZE_URL}?{urlencode(params)}"

    async def handle_callback(self, db: Session, code: str, state: str) -> str:
        client_id, client_secret, redirect_uri = self._require_oauth_settings()
        state_hash = hashlib.sha256(state.encode("utf-8")).hexdigest()
        now = datetime.now(timezone.utc)
        oauth_state = db.scalar(
            select(LinkedInOAuthState)
            .where(
                LinkedInOAuthState.state_hash == state_hash,
                LinkedInOAuthState.expires_at > now,
            )
            .with_for_update()
        )
        if oauth_state is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired LinkedIn OAuth state",
            )

        user_id = oauth_state.user_id
        db.delete(oauth_state)
        db.commit()

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                token_response = await client.post(
                    LINKEDIN_TOKEN_URL,
                    data={
                        "grant_type": "authorization_code",
                        "code": code,
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "redirect_uri": redirect_uri,
                    },
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
                token_response.raise_for_status()
                token_data = token_response.json()
                access_token = token_data["access_token"]
                expires_in = int(token_data["expires_in"])
                userinfo_response = await client.get(
                    LINKEDIN_USERINFO_URL,
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                userinfo_response.raise_for_status()
                member_id = userinfo_response.json()["sub"]
        except (httpx.HTTPError, KeyError, TypeError, ValueError):
            logger.warning("LinkedIn OAuth callback failed while exchanging credentials")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="LinkedIn authorization failed; please reconnect",
            ) from None

        if (
            not isinstance(access_token, str)
            or not access_token
            or not isinstance(member_id, str)
            or not member_id
            or expires_in <= 0
        ):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="LinkedIn returned invalid authorization data",
            )

        fernet = self._fernet()
        connection = db.get(LinkedInConnection, user_id)
        if connection is None:
            connection = LinkedInConnection(
                user_id=user_id,
                linkedin_member_id=member_id,
                encrypted_access_token=fernet.encrypt(access_token.encode()).decode("ascii"),
                expires_at=datetime.now(timezone.utc) + timedelta(seconds=expires_in),
            )
            db.add(connection)
        else:
            connection.linkedin_member_id = member_id
            connection.encrypted_access_token = fernet.encrypt(access_token.encode()).decode("ascii")
            connection.expires_at = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
        db.commit()
        if "." in state:
            _, encoded_redirect = state.split(".", 1)
            padding = "=" * (-len(encoded_redirect) % 4)
            decoded = base64.urlsafe_b64decode(encoded_redirect + padding).decode("utf-8")
            return self._validate_app_redirect_uri(decoded)
        return settings.LINKEDIN_APP_REDIRECT_URI

    @staticmethod
    def is_connected(db: Session, user_id: str) -> bool:
        connection = db.get(LinkedInConnection, user_id)
        if connection is None:
            return False
        expires_at = connection.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        return expires_at > datetime.now(timezone.utc)

    async def publish(self, db: Session, user_id: str, content: str) -> str:
        connection = db.get(LinkedInConnection, user_id)
        if connection is None or not self.is_connected(db, user_id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="LinkedIn account is not connected or its access token expired",
            )

        try:
            access_token = self._fernet().decrypt(
                connection.encrypted_access_token.encode("ascii")
            ).decode("utf-8")
        except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError):
            logger.error("Stored LinkedIn access token could not be decrypted")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Stored LinkedIn connection is unavailable; reconnect your account",
            ) from None

        payload = {
            "author": f"urn:li:person:{connection.linkedin_member_id}",
            "commentary": content,
            "visibility": "PUBLIC",
            "distribution": {
                "feedDistribution": "MAIN_FEED",
                "targetEntities": [],
                "thirdPartyDistributionChannels": [],
            },
            "lifecycleState": "PUBLISHED",
            "isReshareDisabledByAuthor": False,
        }
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.post(
                    LINKEDIN_POSTS_URL,
                    json=payload,
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "Content-Type": "application/json",
                        "Linkedin-Version": settings.LINKEDIN_API_VERSION,
                        "X-Restli-Protocol-Version": "2.0.0",
                    },
                )
                response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 401:
                logger.info("LinkedIn rejected an access token; user must reconnect")
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="LinkedIn access expired; reconnect your account",
                ) from None
            logger.warning("LinkedIn post request failed with status %d", exc.response.status_code)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="LinkedIn could not publish this post",
            ) from None
        except httpx.HTTPError:
            logger.warning("LinkedIn post request failed due to a network error")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Could not reach LinkedIn; try again",
            ) from None

        post_id = response.headers.get("x-restli-id")
        if not post_id:
            logger.error("LinkedIn created a post without returning x-restli-id")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="LinkedIn published the post but did not return its URL",
            )
        return f"https://www.linkedin.com/feed/update/{post_id}/"


linkedin_service = LinkedInService()
