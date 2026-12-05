import type { Session, User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import { useSyncGoogleSession } from '@/hooks/api/auth';
import {
  createSessionFromUrl,
  extractAuthError,
  signInWithGoogle as signInWithGoogleOAuth,
  signOut as signOutSupabase,
} from '@/lib/auth';
import { getSupabaseClient } from '@/lib/supabase';

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<Session | null>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { mutate: syncGoogleSession } = useSyncGoogleSession();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const syncedUserIdRef = useRef<string | null>(null);

  const syncUserIfNeeded = useCallback((nextSession: Session | null) => {
    if (!nextSession) {
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current === nextSession.user.id) return;
    syncedUserIdRef.current = nextSession.user.id;
    syncGoogleSession(nextSession, {
      onError: (error) => {
        // Keep sign-in available offline, but allow a later auth event to retry sync.
        syncedUserIdRef.current = null;
        console.error('Failed to sync the signed-in user with the backend', error);
      },
    });
  }, [syncGoogleSession]);

  useEffect(() => {
    let active = true;
    let urlError: string | null = null;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      urlError = extractAuthError(window.location.href);
      if (urlError) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    }

    const bootstrap = async () => {
      try {
        const supabase = getSupabaseClient();
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;

        if (error) {
          setAuthError(error.message);
        } else if (urlError && !data.session) {
          setAuthError(urlError);
        } else {
          setSession(data.session);
          syncUserIfNeeded(data.session);
        }
        setLoading(false);
      } catch (err) {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : 'Supabase is not configured');
        setLoading(false);
      }
    };

    void bootstrap();

    let supabase: ReturnType<typeof getSupabaseClient> | null = null;
    try {
      supabase = getSupabaseClient();
    } catch {
      return () => {
        active = false;
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setLoading(false);
      if (nextSession) {
        setAuthError(null);
        syncUserIfNeeded(nextSession);
      } else if (event === 'SIGNED_OUT') {
        syncedUserIdRef.current = null;
        queryClient.removeQueries({ queryKey: ['linkedin'] });
      }
    });

    if (Platform.OS === 'web') {
      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    const handleIncomingUrl = (url: string) => {
      void createSessionFromUrl(url).catch((err: unknown) => {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed');
      });
    };

    void Linking.getInitialURL().then((url) => {
      if (active && url) handleIncomingUrl(url);
    });
    const linkingSub = Linking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url);
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (!supabase) return;
      if (state === 'active') {
        void supabase.auth.startAutoRefresh();
      } else {
        void supabase.auth.stopAutoRefresh();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      linkingSub.remove();
      appStateSub.remove();
    };
  }, [queryClient, syncUserIfNeeded]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const nextSession = await signInWithGoogleOAuth();
      if (nextSession) {
        setSession(nextSession);
        syncUserIfNeeded(nextSession);
      }
      return nextSession;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed';
      setAuthError(message);
      throw err;
    } finally {
      setSigningIn(false);
    }
  }, [syncUserIfNeeded]);

  const signOut = useCallback(async () => {
    setAuthError(null);
    await signOutSupabase();
    syncedUserIdRef.current = null;
    setSession(null);
    queryClient.removeQueries({ queryKey: ['linkedin'] });
  }, [queryClient]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        signingIn,
        authError,
        signInWithGoogle,
        signOut,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
