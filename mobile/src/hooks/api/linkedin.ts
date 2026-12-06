import { useMutation, useQuery } from '@tanstack/react-query';

import { getSupabaseAccessToken } from '@/lib/auth';
import {
  linkedInApi,
  type LinkedInMediaAsset,
  type LinkedInPublishOptions,
} from '@/lib/api/linkedin';

async function requireAccessToken(): Promise<string> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in before connecting to LinkedIn');
  return token;
}

export function useLinkedInStatus(
  userId: string | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ['linkedin', 'status', userId],
    queryFn: async () => linkedInApi.checkConnection(await requireAccessToken()),
    enabled: (options?.enabled ?? false) && Boolean(userId),
  });
}

export function useConnectLinkedIn() {
  return useMutation({
    mutationFn: async (appRedirectUri?: string) =>
      linkedInApi.getAuthorizationUrl(await requireAccessToken(), appRedirectUri),
  });
}

export type PublishLinkedInInput = LinkedInPublishOptions & {
  content: string;
};

export function useUploadLinkedInMedia() {
  return useMutation({
    mutationFn: async (asset: LinkedInMediaAsset) =>
      linkedInApi.uploadMedia(asset, await requireAccessToken()),
  });
}

export function usePublishToLinkedIn() {
  return useMutation({
    mutationFn: async ({ content, ...options }: PublishLinkedInInput) =>
      linkedInApi.publish(content, await requireAccessToken(), options),
  });
}
