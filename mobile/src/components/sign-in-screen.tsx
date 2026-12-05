import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/hooks/use-auth';

const C = {
  surface: '#FFFFFF',
  ink: '#0F172A',
  muted: '#475569',
  rule: '#E2E8F0',
  blueAccent: '#3B82F6',
  bluePressed: '#2563EB',
  error: '#DC2626',
  errorBg: '#FEF2F2',
  errorBorder: '#FECACA',
} as const;

export function SignInScreen() {
  const insets = useSafeAreaInsets();
  const { signInWithGoogle, signingIn, authError } = useAuth();

  return (
    <View
      style={[
        styles.root,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View style={styles.container}>
        <View style={styles.brandBlock}>
          <Image
            source={require('@/assets/images/flowrite-icon.png')}
            style={styles.icon}
          />
          <Text style={styles.title}>Flowrite</Text>
          <Text style={styles.subtitle}>
            Speak your thoughts into clean, editable text.
          </Text>
        </View>

        {authError ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Text style={styles.errorText}>{authError}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            void signInWithGoogle().catch(() => {
              // Error state is captured in authError and displayed inline.
            });
          }}
          disabled={signingIn}
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          style={[styles.googleBtn, signingIn && styles.googleBtnDisabled]}
        >
          {signingIn ? (
            <>
              <ActivityIndicator size="small" color={C.blueAccent} />
              <Text style={styles.googleBtnText}>Signing in…</Text>
            </>
          ) : (
            <>
              <Image
                source={require('@/assets/images/google-logo.png')}
                style={styles.googleIcon}
              />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.surface,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  container: {
    width: '100%',
    maxWidth: 360,
    gap: 24,
  },
  brandBlock: {
    gap: 10,
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 10,
    marginBottom: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.6,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 24,
    color: C.muted,
  },
  errorBox: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: C.errorBg,
    borderWidth: 1,
    borderColor: C.errorBorder,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 20,
    color: C.error,
    fontWeight: '500',
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  googleBtnDisabled: {
    opacity: 0.65,
  },
  googleIcon: {
    width: 18,
    height: 18,
  },
  googleBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: C.ink,
  },
});
