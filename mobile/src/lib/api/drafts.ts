import { authorizationHeader, getApiError, getBaseUrl } from './client';

export type DraftStatus = 'draft' | 'published' | 'archived';

export type DraftResponse = {
  id: string;
  user_id: string;
  title: string | null;
  content: string | null;
  original_transcript: string | null;
  status: DraftStatus;
  created_at: string;
  updated_at: string;
};

export type DraftCreateRequest = {
  title?: string | null;
  content?: string | null;
  original_transcript?: string | null;
};

export type DraftUpdateRequest = {
  title?: string | null;
  content?: string | null;
  status?: DraftStatus | null;
};

export class DraftsApiService {
  async create(
    payload: DraftCreateRequest,
    bearerToken: string,
  ): Promise<DraftResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/drafts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Save draft failed'));
    }
    return res.json() as Promise<DraftResponse>;
  }

  async update(
    draftId: string,
    payload: DraftUpdateRequest,
    bearerToken: string,
  ): Promise<DraftResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Update draft failed'));
    }
    return res.json() as Promise<DraftResponse>;
  }
}

export const draftsApi = new DraftsApiService();
