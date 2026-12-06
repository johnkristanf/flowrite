import asyncio
import base64
import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import quote, urlencode, urlparse

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from constants.linkedin import (
    LINKEDIN_ALLOWED_IMAGE_TYPES,
    LINKEDIN_ALLOWED_VIDEO_TYPES,
    LINKEDIN_AUTHORIZE_URL,
    LINKEDIN_IMAGE_POLL_ATTEMPTS,
    LINKEDIN_IMAGES_URL,
    LINKEDIN_MAX_IMAGE_BYTES,
    LINKEDIN_MAX_VIDEO_BYTES,
    LINKEDIN_MEDIA_POLL_INTERVAL_SECONDS,
    LINKEDIN_POSTS_URL,
    LINKEDIN_TOKEN_URL,
    LINKEDIN_USERINFO_URL,
    LINKEDIN_VIDEO_POLL_ATTEMPTS,
    LINKEDIN_VIDEOS_URL,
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

    def _require_connection_token(
        self, db: Session, user_id: str
    ) -> tuple[LinkedInConnection, str]:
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

        return connection, access_token

    @staticmethod
    def _rest_headers(access_token: str) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Linkedin-Version": settings.LINKEDIN_API_VERSION,
            "X-Restli-Protocol-Version": "2.0.0",
        }

    @staticmethod
    def _raise_linkedin_http_error(exc: httpx.HTTPStatusError, action: str) -> None:
        if exc.response.status_code == 401:
            logger.info("LinkedIn rejected an access token; user must reconnect")
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="LinkedIn access expired; reconnect your account",
            ) from None
        logger.warning(
            "LinkedIn %s failed with status %d: %s",
            action,
            exc.response.status_code,
            exc.response.text[:500],
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"LinkedIn could not {action}",
        ) from None

    async def _poll_media_until_available(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        media_urn: str,
        access_token: str,
        max_attempts: int,
        media_label: str,
    ) -> None:
        status_url = f"{base_url}/{quote(media_urn, safe='')}"
        headers = self._rest_headers(access_token)
        for attempt in range(max_attempts):
            resp = await client.get(status_url, headers=headers)
            if resp.status_code in (401, 403):
                # Write-only w_member_social tokens may not allow versioned GETs on assets.
                return
            resp.raise_for_status()
            asset_status = resp.json().get("status")
            if asset_status == "AVAILABLE":
                return
            if asset_status == "PROCESSING_FAILED":
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"LinkedIn failed to process this {media_label}",
                )
            if attempt + 1 < max_attempts:
                await asyncio.sleep(LINKEDIN_MEDIA_POLL_INTERVAL_SECONDS)

        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=f"LinkedIn {media_label} processing timed out; try again",
        )

    async def _upload_image(
        self,
        client: httpx.AsyncClient,
        owner_urn: str,
        access_token: str,
        file_bytes: bytes,
    ) -> str:
        init_resp = await client.post(
            LINKEDIN_IMAGES_URL,
            params={"action": "initializeUpload"},
            json={"initializeUploadRequest": {"owner": owner_urn}},
            headers=self._rest_headers(access_token),
        )
        init_resp.raise_for_status()
        value = init_resp.json()["value"]
        image_urn = value["image"]
        upload_url = value["uploadUrl"]

        put_resp = await client.put(
            upload_url,
            content=file_bytes,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/octet-stream",
            },
        )
        put_resp.raise_for_status()

        await self._poll_media_until_available(
            client,
            LINKEDIN_IMAGES_URL,
            image_urn,
            access_token,
            LINKEDIN_IMAGE_POLL_ATTEMPTS,
            "image",
        )
        return image_urn

    async def _upload_video(
        self,
        client: httpx.AsyncClient,
        owner_urn: str,
        access_token: str,
        file_bytes: bytes,
    ) -> str:
        headers = self._rest_headers(access_token)
        init_resp = await client.post(
            LINKEDIN_VIDEOS_URL,
            params={"action": "initializeUpload"},
            json={
                "initializeUploadRequest": {
                    "owner": owner_urn,
                    "fileSizeBytes": len(file_bytes),
                    "uploadCaptions": False,
                    "uploadThumbnail": False,
                }
            },
            headers=headers,
        )
        init_resp.raise_for_status()
        value = init_resp.json()["value"]
        video_urn = value["video"]
        upload_token = value.get("uploadToken", "")
        instructions = value["uploadInstructions"]
        if not instructions:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="LinkedIn did not return video upload instructions",
            )

        uploaded_part_ids: list[str] = []
        for instruction in instructions:
            first_byte = int(instruction["firstByte"])
            last_byte = int(instruction["lastByte"])
            chunk = file_bytes[first_byte : last_byte + 1]
            part_resp = await client.put(
                instruction["uploadUrl"],
                content=chunk,
                headers={"Content-Type": "application/octet-stream"},
            )
            part_resp.raise_for_status()
            etag = (
                part_resp.headers.get("etag") or part_resp.headers.get("ETag") or ""
            ).strip().strip('"')
            if not etag:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="LinkedIn did not return a video part ETag",
                )
            uploaded_part_ids.append(etag)

        finalize_resp = await client.post(
            LINKEDIN_VIDEOS_URL,
            params={"action": "finalizeUpload"},
            json={
                "finalizeUploadRequest": {
                    "video": video_urn,
                    "uploadToken": upload_token,
                    "uploadedPartIds": uploaded_part_ids,
                }
            },
            headers=headers,
        )
        finalize_resp.raise_for_status()

        await self._poll_media_until_available(
            client,
            LINKEDIN_VIDEOS_URL,
            video_urn,
            access_token,
            LINKEDIN_VIDEO_POLL_ATTEMPTS,
            "video",
        )
        return video_urn

    async def upload_media(
        self,
        db: Session,
        user_id: str,
        file_bytes: bytes,
        content_type: str,
    ) -> tuple[str, Literal["image", "video"]]:
        if not file_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Media file is empty",
            )

        mime = content_type.split(";", 1)[0].strip().lower()
        if mime == "image/jpg":
            mime = "image/jpeg"

        if mime in LINKEDIN_ALLOWED_IMAGE_TYPES:
            media_type: Literal["image", "video"] = "image"
            if len(file_bytes) > LINKEDIN_MAX_IMAGE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Image exceeds the 20 MB LinkedIn limit",
                )
        elif mime in LINKEDIN_ALLOWED_VIDEO_TYPES:
            media_type = "video"
            if len(file_bytes) > LINKEDIN_MAX_VIDEO_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Video exceeds the 200 MB LinkedIn limit",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported media type. Use JPG, PNG, GIF images or MP4 videos.",
            )

        connection, access_token = self._require_connection_token(db, user_id)
        owner_urn = f"urn:li:person:{connection.linkedin_member_id}"

        try:
            async with httpx.AsyncClient(timeout=120.0) as client:
                if media_type == "image":
                    media_urn = await self._upload_image(
                        client, owner_urn, access_token, file_bytes
                    )
                else:
                    media_urn = await self._upload_video(
                        client, owner_urn, access_token, file_bytes
                    )
        except HTTPException:
            raise
        except httpx.HTTPStatusError as exc:
            self._raise_linkedin_http_error(exc, f"upload this {media_type}")
        except (httpx.HTTPError, KeyError, TypeError, ValueError):
            logger.warning("LinkedIn %s upload failed", media_type)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Could not upload {media_type} to LinkedIn; try again",
            ) from None

        return media_urn, media_type

    async def publish(
        self,
        db: Session,
        user_id: str,
        content: str,
        media_urn: str | None = None,
        media_urns: list[str] | None = None,
        media_title: str | None = None,
        media_alt_text: str | None = None,
    ) -> str:
        connection, access_token = self._require_connection_token(db, user_id)

        urns = list(media_urns or [])
        if media_urn and media_urn not in urns:
            urns.insert(0, media_urn)

        payload: dict[str, object] = {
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
        if len(urns) == 1:
            single_urn = urns[0]
            media_obj: dict[str, str] = {"id": single_urn}
            if single_urn.startswith("urn:li:video:") and media_title and media_title.strip():
                media_obj["title"] = media_title.strip()
            elif single_urn.startswith("urn:li:image:") and media_alt_text and media_alt_text.strip():
                media_obj["altText"] = media_alt_text.strip()
            payload["content"] = {"media": media_obj}
        elif len(urns) > 1:
            images: list[dict[str, str]] = []
            for urn in urns:
                item: dict[str, str] = {"id": urn}
                if media_alt_text and media_alt_text.strip():
                    item["altText"] = media_alt_text.strip()
                images.append(item)
            payload["content"] = {"multiImage": {"images": images}}

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                response = await client.post(
                    LINKEDIN_POSTS_URL,
                    json=payload,
                    headers=self._rest_headers(access_token),
                )
                response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            self._raise_linkedin_http_error(exc, "publish this post")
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
