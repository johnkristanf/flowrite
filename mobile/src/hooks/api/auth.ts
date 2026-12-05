import { useMutation } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';

import { authApi } from '@/lib/api/auth';

export function useSyncGoogleSession() {
  return useMutation({
    mutationFn: (session: Session) => authApi.syncGoogleSession(session),
  });
}
