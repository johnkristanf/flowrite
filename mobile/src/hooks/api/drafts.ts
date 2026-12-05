import { useMutation } from '@tanstack/react-query';

import { getSupabaseAccessToken } from '@/lib/auth';
import {
  draftsApi,
  type DraftCreateRequest,
  type DraftUpdateRequest,
} from '@/lib/api/drafts';

async function requireAccessToken(): Promise<string> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in before saving drafts');
  return token;
}

export function useCreateDraft() {
  return useMutation({
    mutationFn: async (payload: DraftCreateRequest) =>
      draftsApi.create(payload, await requireAccessToken()),
  });
}

export function useUpdateDraft() {
  return useMutation({
    mutationFn: async ({
      draftId,
      payload,
    }: {
      draftId: string;
      payload: DraftUpdateRequest;
    }) => draftsApi.update(draftId, payload, await requireAccessToken()),
  });
}
