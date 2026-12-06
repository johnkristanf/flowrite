import type { User } from '@supabase/supabase-js';

export type AccountSummary = {
  name: string;
  initial: string;
  email: string | null;
  avatarUrl: string | null;
};

/** Extract display name, initial, email, and avatar URL from a Supabase user. */
export function getAccountSummary(user: User | null): AccountSummary {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    user?.email?.split('@')[0] ||
    'Account';
  const avatarUrl =
    typeof meta.avatar_url === 'string'
      ? meta.avatar_url
      : typeof meta.picture === 'string'
        ? meta.picture
        : null;

  return {
    name,
    initial: name.charAt(0).toUpperCase(),
    email: user?.email ?? null,
    avatarUrl,
  };
}
