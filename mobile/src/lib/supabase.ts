import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const CHUNK_SIZE = 1800;
const CHUNK_PREFIX = '__chunked__:';

// Expo SecureStore warns/fails above 2048 bytes on iOS; chunk large OAuth sessions.
const chunkedSecureStore = {
  async getItem(key: string): Promise<string | null> {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw || !raw.startsWith(CHUNK_PREFIX)) return raw;

    const count = Number.parseInt(raw.slice(CHUNK_PREFIX.length), 10);
    if (!Number.isFinite(count) || count <= 0) return null;

    const parts = await Promise.all(
      Array.from({ length: count }, (_, i) => SecureStore.getItemAsync(`${key}__${i}`)),
    );
    return parts.some((part) => part === null) ? null : parts.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    const prev = await SecureStore.getItemAsync(key);
    const prevCount =
      prev && prev.startsWith(CHUNK_PREFIX)
        ? Number.parseInt(prev.slice(CHUNK_PREFIX.length), 10)
        : 0;

    if (value.length <= CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      if (prevCount > 0) {
        await Promise.all(
          Array.from({ length: prevCount }, (_, i) => SecureStore.deleteItemAsync(`${key}__${i}`)),
        );
      }
      return;
    }

    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK_SIZE) {
      chunks.push(value.slice(i, i + CHUNK_SIZE));
    }

    await Promise.all(
      chunks.map((chunk, i) => SecureStore.setItemAsync(`${key}__${i}`, chunk)),
    );
    await SecureStore.setItemAsync(key, `${CHUNK_PREFIX}${chunks.length}`);

    if (prevCount > chunks.length) {
      await Promise.all(
        Array.from({ length: prevCount - chunks.length }, (_, i) =>
          SecureStore.deleteItemAsync(`${key}__${chunks.length + i}`),
        ),
      );
    }
  },

  async removeItem(key: string): Promise<void> {
    const prev = await SecureStore.getItemAsync(key);
    const prevCount =
      prev && prev.startsWith(CHUNK_PREFIX)
        ? Number.parseInt(prev.slice(CHUNK_PREFIX.length), 10)
        : 0;

    await SecureStore.deleteItemAsync(key);
    if (prevCount > 0) {
      await Promise.all(
        Array.from({ length: prevCount }, (_, i) => SecureStore.deleteItemAsync(`${key}__${i}`)),
      );
    }
  },
};

let client: SupabaseClient | undefined;

export function getSupabaseClient(): SupabaseClient {
  if (client) return client;

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error('Supabase URL and publishable key must be configured');
  }

  const storage =
    Platform.OS === 'web'
      ? typeof window !== 'undefined'
        ? window.localStorage
        : undefined
      : chunkedSecureStore;

  client = createClient(url, publishableKey, {
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: Platform.OS === 'web',
      flowType: 'pkce',
    },
  });
  return client;
}
