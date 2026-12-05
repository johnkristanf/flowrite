import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { getSupabaseClient } from '@/lib/supabase';

if (Platform.OS !== 'web') {
  WebBrowser.maybeCompleteAuthSession();
}

const handledAuthCodes = new Set<string>();

function parseUrlParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const parsed = Linking.parse(url);
  if (parsed.queryParams) {
    for (const [key, value] of Object.entries(parsed.queryParams)) {
      if (typeof value === 'string') params[key] = value;
    }
  }

  const hashIndex = url.indexOf('#');
  if (hashIndex !== -1) {
    const hashParams = new URLSearchParams(url.slice(hashIndex + 1));
    hashParams.forEach((value, key) => {
      if (!(key in params)) params[key] = value;
    });
  }
  return params;
}

export function extractAuthError(url: string): string | null {
  const params = parseUrlParams(url);
  if (params.error_description) return params.error_description;
  if (params.error) return params.error;
  return null;
}

export async function createSessionFromUrl(url: string): Promise<Session | null> {
  const params = parseUrlParams(url);
  const oauthError = params.error_description || params.error;
  if (oauthError) {
    throw new Error(oauthError);
  }

  const supabase = getSupabaseClient();

  if (params.code) {
    if (handledAuthCodes.has(params.code)) return null;
    handledAuthCodes.add(params.code);
    const { data, error } = await supabase.auth.exchangeCodeForSession(params.code);
    if (error) {
      handledAuthCodes.delete(params.code);
      throw error;
    }
    return data.session;
  }

  if (params.access_token && params.refresh_token) {
    const { data, error } = await supabase.auth.setSession({
      access_token: params.access_token,
      refresh_token: params.refresh_token,
    });
    if (error) throw error;
    return data.session;
  }

  return null;
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}

export async function signInWithGoogle(): Promise<Session | null> {
  const supabase = getSupabaseClient();

  if (Platform.OS === 'web') {
    const redirectTo =
      typeof window !== 'undefined' ? window.location.origin : Linking.createURL('/');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;
    return null;
  }

  const redirectTo = Linking.createURL('/');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Supabase did not return a Google sign-in URL');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') {
    return null;
  }

  const session = await createSessionFromUrl(result.url);
  if (!session) {
    throw new Error('Google sign-in did not return an authorization code');
  }
  return session;
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabaseClient().auth.signOut();
  if (error) throw error;
}
