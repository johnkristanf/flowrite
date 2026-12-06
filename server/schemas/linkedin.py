from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class LinkedInStatusResponse(BaseModel):
    connected: bool


class LinkedInConnectRequest(BaseModel):
    app_redirect_uri: str | None = None


class LinkedInConnectResponse(BaseModel):
    authorization_url: str


class LinkedInMediaUploadResponse(BaseModel):
    media_urn: str
    media_type: Literal["image", "video"]


class LinkedInPublishRequest(BaseModel):
    content: str = Field(min_length=1, max_length=3000)
    media_urn: str | None = None
    media_urns: list[str] = Field(default_factory=list, max_length=20)
    media_title: str | None = Field(default=None, max_length=200)
    media_alt_text: str | None = Field(default=None, max_length=300)

    @field_validator("content")
    @classmethod
    def content_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Post content cannot be blank")
        return value

    @staticmethod
    def _validate_urn(value: str) -> str:
        stripped = value.strip()
        if not stripped.startswith(("urn:li:image:", "urn:li:video:")):
            raise ValueError("Unsupported LinkedIn media URN")
        return stripped

    @field_validator("media_urn")
    @classmethod
    def validate_media_urn(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return cls._validate_urn(value)

    @field_validator("media_urns")
    @classmethod
    def validate_media_urns(cls, values: list[str]) -> list[str]:
        return [cls._validate_urn(v) for v in values]

    @model_validator(mode="after")
    def validate_media_combination(self) -> "LinkedInPublishRequest":
        combined = list(self.media_urns)
        if self.media_urn and self.media_urn not in combined:
            combined.insert(0, self.media_urn)
        if len(combined) > 20:
            raise ValueError("LinkedIn supports at most 20 images per post")
        if len(combined) > 1 and any(u.startswith("urn:li:video:") for u in combined):
            raise ValueError("LinkedIn supports either 1 video or up to 20 images per post")
        self.media_urns = combined
        return self


class LinkedInPublishResponse(BaseModel):
    post_url: str
