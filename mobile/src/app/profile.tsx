import Ionicons from '@expo/vector-icons/Ionicons';
import * as Linking from 'expo-linking';
import { Redirect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useConnectLinkedIn, useLinkedInStatus } from '@/hooks/api/linkedin';
import { useNotes } from '@/hooks/api/notes';
import { useAuth } from '@/hooks/use-auth';
import { getAccountSummary } from '@/lib/account';

const C = {
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFC',
  ink: '#0F172A',
  muted: '#475569',
  placeholder: '#94A3B8',
  rule: '#E2E8F0',
  blueAccent: '#3B82F6',
  bluePressed: '#2563EB',
  iceTint: '#EFF6FF',
  blueRing: '#BFDBFE',
  linkedIn: '#0A66C2',
  error: '#DC2626',
  errorTint: '#FEF2F2',
  errorBorder: '#FECACA',
} as const;

function countWords(value: string | null | undefined): number {
  const trimmed = value?.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatMemberSince(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString([], { month: 'short', year: 'numeric' });
}

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, user, loading, signOut } = useAuth();
  const notesQuery = useNotes(user?.id);
  const linkedInStatusQuery = useLinkedInStatus(user?.id, { enabled: true });
  const connectLinkedInMutation = useConnectLinkedIn();
  const [signingOut, setSigningOut] = useState(false);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  const handleConnectLinkedIn = useCallback(async () => {
    try {
      const appRedirectUri =
        Platform.OS === 'web' && typeof window !== 'undefined'
          ? window.location.origin
          : Linking.createURL('/profile');
      const authUrl = await connectLinkedInMutation.mutateAsync(appRedirectUri);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.location.assign(authUrl);
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(authUrl, appRedirectUri);
      if (result.type === 'success') {
        await linkedInStatusQuery.refetch();
      }
    } catch (err) {
      Alert.alert('LinkedIn unavailable', err instanceof Error ? err.message : 'Unknown error');
    }
  }, [connectLinkedInMutation, linkedInStatusQuery]);

  const handleSignOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      router.replace('/');
    } catch (err) {
      setSigningOut(false);
      Alert.alert('Sign out failed', err instanceof Error ? err.message : 'Unknown error');
    }
  }, [router, signOut, signingOut]);

  if (loading) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator size="small" color={C.blueAccent} />
      </View>
    );
  }

  if (!session || !user) {
    return <Redirect href="/" />;
  }

  const { name, initial, email, avatarUrl } = getAccountSummary(user);
  const memberSince = formatMemberSince(user.created_at);
  const notes = notesQuery.data ?? [];
  const draftsCount = notes.filter((n) => n.status === 'draft').length;
  const postedCount = notes.filter((n) => n.status === 'published').length;
  const totalWords = notes.reduce(
    (sum, note) => sum + countWords(note.content ?? note.original_transcript),
    0,
  );

  const linkedInConnected = linkedInStatusQuery.data?.connected ?? false;
  const linkedInChecking =
    linkedInStatusQuery.isLoading || connectLinkedInMutation.isPending;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={20} color={C.bluePressed} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profile</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(28, insets.bottom + 20) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Identity Folio Card ── */}
        <View style={[styles.card, styles.identityCard]}>
          <View style={styles.identityRow}>
            <View style={styles.avatar}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarInitial}>{initial}</Text>
              )}
            </View>
            <View style={styles.identityText}>
              <Text numberOfLines={1} style={styles.displayName}>
                {name}
              </Text>
              {email ? (
                <Text numberOfLines={1} style={styles.emailText}>
                  {email}
                </Text>
              ) : null}
              {memberSince ? (
                <View style={styles.memberBadge}>
                  <Text style={styles.memberBadgeText}>Member since {memberSince}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* ── Writing Summary ── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Writing</Text>
          <View style={styles.statsCard}>
            <View style={styles.statCell}>
              <Text style={styles.statValue}>{draftsCount}</Text>
              <Text style={styles.statLabel}>Drafts</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statValue}>{postedCount}</Text>
              <Text style={styles.statLabel}>Posted</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statValue}>{totalWords}</Text>
              <Text style={styles.statLabel}>Words</Text>
            </View>
          </View>
        </View>

        {/* ── Connected Accounts ── */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Connected Accounts</Text>
          <View style={styles.card}>
            <View style={styles.connectionRow}>
              <View style={styles.connectionLeft}>
                <View style={styles.connectionIconBox}>
                  <Image
                    source={require('@/assets/images/google-logo.png')}
                    style={styles.googleIcon}
                  />
                </View>
                <View style={styles.connectionMeta}>
                  <Text style={styles.connectionName}>Google</Text>
                  <Text numberOfLines={1} style={styles.connectionDetail}>
                    {email ?? 'Signed in'}
                  </Text>
                </View>
              </View>
              <View style={styles.connectedPill}>
                <Text style={styles.connectedPillText}>ACTIVE</Text>
              </View>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.connectionRow}>
              <View style={styles.connectionLeft}>
                <View style={styles.connectionIconBox}>
                  <Ionicons name="logo-linkedin" size={18} color={C.linkedIn} />
                </View>
                <View style={styles.connectionMeta}>
                  <Text style={styles.connectionName}>LinkedIn</Text>
                  <Text style={styles.connectionDetail}>
                    {linkedInChecking
                      ? 'Checking connection…'
                      : linkedInConnected
                        ? 'Ready to publish'
                        : 'Not connected'}
                  </Text>
                </View>
              </View>

              {linkedInChecking ? (
                <ActivityIndicator size="small" color={C.linkedIn} />
              ) : linkedInConnected ? (
                <View style={styles.connectedPill}>
                  <Text style={styles.connectedPillText}>CONNECTED</Text>
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => void handleConnectLinkedIn()}
                  accessibilityRole="button"
                  accessibilityLabel="Connect LinkedIn"
                  style={styles.connectBtn}
                >
                  <Text style={styles.connectBtnText}>Connect</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        {/* ── Sign Out ── */}
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => void handleSignOut()}
          disabled={signingOut}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={styles.signOutBtn}
        >
          {signingOut ? (
            <ActivityIndicator size="small" color={C.error} />
          ) : (
            <>
              <Ionicons name="log-out-outline" size={18} color={C.error} />
              <Text style={styles.signOutText}>Sign out</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingRoot: {
    flex: 1,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  root: {
    flex: 1,
    backgroundColor: C.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
    backgroundColor: C.surface,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    minWidth: 68,
    paddingHorizontal: 4,
  },
  backText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.bluePressed,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.2,
  },
  headerSpacer: {
    minWidth: 68,
  },
  scroll: {
    flex: 1,
    backgroundColor: C.surfaceSubtle,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 20,
  },
  card: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.rule,
    padding: 18,
  },
  identityCard: {
    borderColor: C.blueRing,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: C.blueRing,
    backgroundColor: C.iceTint,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  avatarInitial: {
    fontSize: 24,
    fontWeight: '700',
    color: C.bluePressed,
  },
  identityText: {
    flex: 1,
    gap: 3,
  },
  displayName: {
    fontSize: 20,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.3,
  },
  emailText: {
    fontSize: 14,
    color: C.muted,
  },
  memberBadge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: C.iceTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.blueRing,
  },
  memberBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.bluePressed,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: C.muted,
    paddingHorizontal: 4,
  },
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.blueRing,
    paddingVertical: 16,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '700',
    color: C.bluePressed,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: C.muted,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 32,
    backgroundColor: C.rule,
  },
  connectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  connectionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  connectionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: C.iceTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.blueRing,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleIcon: {
    width: 18,
    height: 18,
  },
  connectionMeta: {
    flex: 1,
    gap: 2,
  },
  connectionName: {
    fontSize: 15,
    fontWeight: '600',
    color: C.ink,
  },
  connectionDetail: {
    fontSize: 13,
    color: C.muted,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.rule,
    marginVertical: 12,
  },
  connectedPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: C.iceTint,
  },
  connectedPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: C.bluePressed,
  },
  connectBtn: {
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: 999,
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.surface,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.errorBorder,
    backgroundColor: C.errorTint,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.error,
  },
});
