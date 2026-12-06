from datetime import timedelta

LINKEDIN_AUTHORIZE_URL = "https://www.linkedin.com/oauth/v2/authorization"
LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken"
LINKEDIN_USERINFO_URL = "https://api.linkedin.com/v2/userinfo"
LINKEDIN_POSTS_URL = "https://api.linkedin.com/rest/posts"
LINKEDIN_IMAGES_URL = "https://api.linkedin.com/rest/images"
LINKEDIN_VIDEOS_URL = "https://api.linkedin.com/rest/videos"
OAUTH_STATE_TTL = timedelta(minutes=10)

LINKEDIN_ALLOWED_IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/gif"})
LINKEDIN_ALLOWED_VIDEO_TYPES = frozenset({"video/mp4"})
LINKEDIN_MAX_IMAGE_BYTES = 20 * 1024 * 1024
LINKEDIN_MAX_VIDEO_BYTES = 200 * 1024 * 1024
LINKEDIN_MEDIA_POLL_INTERVAL_SECONDS = 2.0
LINKEDIN_IMAGE_POLL_ATTEMPTS = 10
LINKEDIN_VIDEO_POLL_ATTEMPTS = 30
