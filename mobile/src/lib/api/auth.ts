import type { Session } from '@supabase/supabase-js';

import { authorizationHeader, getApiError, getBaseUrl } from './client';

export type GoogleAuthSyncRequest = {
  user_id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  access_token: string;
};

export type UserResponse = {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
};

export class AuthApiService {
  async syncGoogleSession(session: Session): Promise<UserResponse> {
    const meta = (session.user.user_metadata ?? {}) as Record<string, unknown>;
    const fullName =
      typeof meta.full_name === 'string'
        ? meta.full_name
        : typeof meta.name === 'string'
          ? meta.name
          : null;
    const avatarUrl =
      typeof meta.avatar_url === 'string'
        ? meta.avatar_url
        : typeof meta.picture === 'string'
          ? meta.picture
          : null;

    const payload: GoogleAuthSyncRequest = {
      user_id: session.user.id,
      email: session.user.email ?? null,
      full_name: fullName,
      avatar_url: avatarUrl,
      access_token: session.access_token,
    };

    const res = await fetch(`${getBaseUrl()}/api/v1/auth/google`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(session.access_token),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'User sync failed'));
    }
    return res.json() as Promise<UserResponse>;
  }
}

export const authApi = new AuthApiService();
