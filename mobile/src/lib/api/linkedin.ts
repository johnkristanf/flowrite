import { authorizationHeader, getApiError, getBaseUrl } from './client';

export type LinkedInStatusResponse = { connected: boolean };
export type LinkedInPublishResponse = { post_url: string };

export class LinkedInApiService {
  async checkConnection(bearerToken: string): Promise<LinkedInStatusResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/linkedin/status`, {
      headers: { Authorization: authorizationHeader(bearerToken) },
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'LinkedIn status check failed'));
    }
    return res.json() as Promise<LinkedInStatusResponse>;
  }

  async getAuthorizationUrl(
    bearerToken: string,
    appRedirectUri?: string,
  ): Promise<string> {
    const res = await fetch(`${getBaseUrl()}/api/v1/linkedin/connect`, {
      method: 'POST',
      headers: {
        Authorization: authorizationHeader(bearerToken),
        ...(appRedirectUri ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(appRedirectUri
        ? { body: JSON.stringify({ app_redirect_uri: appRedirectUri }) }
        : {}),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'LinkedIn connection failed'));
    }
    const body = (await res.json()) as { authorization_url: string };
    return body.authorization_url;
  }

  async publish(
    content: string,
    bearerToken: string,
  ): Promise<LinkedInPublishResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/publish/linkedin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'LinkedIn publish failed'));
    }
    return res.json() as Promise<LinkedInPublishResponse>;
  }
}

export const linkedInApi = new LinkedInApiService();
