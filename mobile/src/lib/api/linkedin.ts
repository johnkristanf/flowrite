import { Platform } from 'react-native';

import { authorizationHeader, getApiError, getBaseUrl } from './client';

const MEDIA_UPLOAD_TIMEOUT_MS = 180_000;

export type LinkedInStatusResponse = { connected: boolean };
export type LinkedInMediaType = 'image' | 'video';
export type LinkedInMediaUploadResponse = {
  media_urn: string;
  media_type: LinkedInMediaType;
};
export type LinkedInMediaAsset = {
  uri: string;
  mediaType: LinkedInMediaType;
  mimeType: string;
  fileName: string;
  file?: File;
};
export type LinkedInPublishOptions = {
  mediaUrn?: string;
  mediaUrns?: string[];
  mediaTitle?: string;
  mediaAltText?: string;
};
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

  async uploadMedia(
    asset: LinkedInMediaAsset,
    bearerToken: string,
  ): Promise<LinkedInMediaUploadResponse> {
    const form = new FormData();

    if (Platform.OS === 'web') {
      if (asset.file) {
        form.append('file', asset.file, asset.fileName);
      } else {
        const blob = await (await fetch(asset.uri)).blob();
        form.append('file', blob, asset.fileName);
      }
    } else {
      // React Native FormData file parts require XHR; Expo fetch rejects them.
      form.append('file', {
        uri: asset.uri,
        name: asset.fileName,
        type: asset.mimeType,
      } as unknown as Blob);
    }

    return new Promise<LinkedInMediaUploadResponse>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${getBaseUrl()}/api/v1/linkedin/media`);
      xhr.setRequestHeader('Authorization', authorizationHeader(bearerToken));
      xhr.timeout = MEDIA_UPLOAD_TIMEOUT_MS;
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as LinkedInMediaUploadResponse);
          } catch {
            reject(new Error('Invalid server response'));
          }
          return;
        }
        let detail = `HTTP ${xhr.status}`;
        try {
          const body = JSON.parse(xhr.responseText) as { detail?: string };
          if (body.detail) detail = `HTTP ${xhr.status}: ${body.detail}`;
        } catch {
          // Keep the HTTP status when the server does not return JSON.
        }
        reject(new Error(`Media upload failed — ${detail}`));
      };
      xhr.onerror = () => reject(new Error('Network request failed'));
      xhr.ontimeout = () => reject(new Error('Media upload timed out'));
      xhr.send(form);
    });
  }

  async publish(
    content: string,
    bearerToken: string,
    options?: LinkedInPublishOptions,
  ): Promise<LinkedInPublishResponse> {
    const payload: Record<string, unknown> = { content };
    if (options?.mediaUrns?.length) {
      payload.media_urns = options.mediaUrns;
    } else if (options?.mediaUrn) {
      payload.media_urn = options.mediaUrn;
    }
    if (options?.mediaTitle) payload.media_title = options.mediaTitle;
    if (options?.mediaAltText) payload.media_alt_text = options.mediaAltText;

    const res = await fetch(`${getBaseUrl()}/api/v1/publish/linkedin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'LinkedIn publish failed'));
    }
    return res.json() as Promise<LinkedInPublishResponse>;
  }
}

export const linkedInApi = new LinkedInApiService();
