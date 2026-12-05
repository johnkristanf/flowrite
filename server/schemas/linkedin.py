from pydantic import BaseModel, Field, field_validator


class LinkedInStatusResponse(BaseModel):
    connected: bool


class LinkedInConnectRequest(BaseModel):
    app_redirect_uri: str | None = None


class LinkedInConnectResponse(BaseModel):
    authorization_url: str


class LinkedInPublishRequest(BaseModel):
    content: str = Field(min_length=1, max_length=3000)

    @field_validator("content")
    @classmethod
    def content_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Post content cannot be blank")
        return value


class LinkedInPublishResponse(BaseModel):
    post_url: str
