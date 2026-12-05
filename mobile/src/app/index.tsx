/**
 * Flowrite — Voice Studio
 *
 * Hold mic to record, release to transcribe at cursor position.
 * Share button (top-right) → LinkedIn preview modal → publish.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
  AudioModule,
} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, useCallback, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/hooks/use-auth';
import { OnboardingWizard } from '@/components/onboarding-wizard';
import { SignInScreen } from '@/components/sign-in-screen';
import { useRecordingStore } from '@/store/recording-store';
import { getSupabaseAccessToken } from '@/lib/auth';
import { useCreateDraft, useUpdateDraft } from '@/hooks/api/drafts';
import { useConnectLinkedIn, useLinkedInStatus, usePublishToLinkedIn } from '@/hooks/api/linkedin';
import { useTranscribeAudio } from '@/hooks/api/transcription';

// ─── Palette ──────────────────────────────────────────────────────────────────
const C = {
  surface:     '#FFFFFF',
  ink:         '#0F172A',
  muted:       '#475569',
  blueRing:    '#BFDBFE',
  blueAccent:  '#3B82F6', // blue-500
  bluePressed: '#2563EB', // blue-600
  rule:        '#E2E8F0',
  placeholder: '#94A3B8',
  error:       '#DC2626',
  linkedIn:    '#0A66C2',
  overlay:     'rgba(0,0,0,0.45)',
} as const;

type Selection = { start: number; end: number };

const BAR_PHASES = [0, 140, 280, 100];
const BAR_WEIGHTS = [0.6, 1.0, 0.8, 0.55];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function insertAtCursor(
  prev: string,
  transcript: string,
  sel: Selection,
): { nextText: string; nextCursor: number } {
  const start = Math.max(0, Math.min(sel.start, prev.length));
  const end = Math.max(start, Math.min(sel.end, prev.length));
  const before = prev.slice(0, start);
  const after = prev.slice(end);

  const body =
    before.endsWith('\n') && transcript.startsWith('\n')
      ? transcript.slice(1)
      : transcript;

  const needLead =
    before.length > 0 && !/\s$/.test(before) && !/^[.,!?;:\n]/.test(body);
  const needTrail =
    after.length > 0 && !/^\s/.test(after) && !/^[.,!?;:]/.test(after);

  const chunk = `${needLead ? ' ' : ''}${body}${needTrail ? ' ' : ''}`;
  return {
    nextText: `${before}${chunk}${after}`,
    nextCursor: start + chunk.length,
  };
}

// ─── Inline Audio Wave ────────────────────────────────────────────────────────
function AudioWave({ level }: { level: number }) {
  const [{ anims, levelAnim, scales }] = useState(() => {
    const a = BAR_PHASES.map(() => new Animated.Value(0.35));
    const l = new Animated.Value(0.7);
    const s = a.map((val, idx) =>
      Animated.multiply(
        val.interpolate({
          inputRange: [0.25, 1],
          outputRange: [0.25, BAR_WEIGHTS[idx]],
        }),
        l,
      ),
    );
    return { anims: a, levelAnim: l, scales: s };
  });

  useEffect(() => {
    Animated.timing(levelAnim, {
      toValue: Math.max(0.45, Math.min(1, level)),
      duration: 80,
      useNativeDriver: true,
    }).start();
  }, [level, levelAnim]);

  useEffect(() => {
    const loops = anims.map((val, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(BAR_PHASES[idx]),
          Animated.timing(val, {
            toValue: 1,
            duration: 240,
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0.25,
            duration: 240,
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);

  return (
    <View style={styles.waveBox} accessibilityLabel="Recording audiowave">
      {scales.map((scale, i) => (
        <Animated.View
          key={i}
          style={[styles.waveBar, { transform: [{ scaleY: scale }] }]}
        />
      ))}
    </View>
  );
}

// ─── LinkedIn Preview Modal ───────────────────────────────────────────────────
type LinkedInModalProps = {
  visible: boolean;
  initialContent: string;
  onClose: () => void;
  onPublished?: (publishedContent: string) => void;
};

function LinkedInModal({ visible, initialContent, onClose, onPublished }: LinkedInModalProps) {
  // key prop on the parent forces a fresh mount (and fresh state) each time the modal opens,
  // so we never need to call setState inside an effect to sync initialContent.
  const [content, setContent] = useState(initialContent);
  const publishMutation = usePublishToLinkedIn();

  const charCount = content.length;
  const overLimit = charCount > 3000; // LinkedIn post limit
  const publishing = publishMutation.isPending;

  const handlePublish = useCallback(async () => {
    if (!content.trim() || overLimit) return;
    try {
      const { post_url } = await publishMutation.mutateAsync(content);
      onPublished?.(content);
      onClose();
      Alert.alert(
        'Published!',
        'Your post is live on LinkedIn.',
        [
          { text: 'View Post', onPress: () => void Linking.openURL(post_url) },
          { text: 'OK' },
        ],
      );
    } catch (err) {
      Alert.alert('Publish failed', err instanceof Error ? err.message : 'Unknown error');
    }
  }, [content, onClose, onPublished, overLimit, publishMutation]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalSheet}
        >
          {/* Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={C.ink} />
            </TouchableOpacity>
            <View style={styles.modalTitleRow}>
              <Ionicons name="logo-linkedin" size={18} color={C.linkedIn} />
              <Text style={styles.modalTitle}>Preview LinkedIn Post</Text>
            </View>
            <TouchableOpacity
              onPress={() => void handlePublish()}
              disabled={publishing || overLimit || !content.trim()}
              accessibilityLabel="Publish to LinkedIn"
              style={[
                styles.publishBtn,
                (publishing || overLimit || !content.trim()) && styles.publishBtnDisabled,
              ]}
            >
              {publishing
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={styles.publishBtnText}>Post</Text>
              }
            </TouchableOpacity>
          </View>

          {/* Editable preview */}
          <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
            <TextInput
              style={styles.modalTextInput}
              value={content}
              onChangeText={setContent}
              multiline
              scrollEnabled={false}
              textAlignVertical="top"
              placeholder="Your LinkedIn post…"
              placeholderTextColor={C.placeholder}
              selectionColor={C.linkedIn}
              autoFocus
            />
          </ScrollView>

          {/* Char count */}
          <View style={styles.modalFooter}>
            <Text style={[styles.charCount, overLimit && styles.charCountOver]}>
              {charCount} / 3000
            </Text>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
function onboardingStorageKey(userId: string): string {
  return `flowrite_onboarding_v1_${userId}`;
}

export default function HomeScreen() {
  const { session, loading } = useAuth();
  const userId = session?.user.id ?? null;
  const [onboarding, setOnboarding] = useState<{
    checkedUserId: string | null;
    completed: boolean;
  }>({ checkedUserId: null, completed: false });

  useEffect(() => {
    if (!userId) return;
    let active = true;

    const loadStatus = async () => {
      try {
        const key = onboardingStorageKey(userId);
        const value =
          Platform.OS === 'web'
            ? typeof window !== 'undefined'
              ? window.localStorage.getItem(key)
              : '1'
            : await SecureStore.getItemAsync(key);
        if (active) {
          setOnboarding({ checkedUserId: userId, completed: value === '1' });
        }
      } catch {
        if (active) {
          setOnboarding({ checkedUserId: userId, completed: true });
        }
      }
    };

    void loadStatus();
    return () => {
      active = false;
    };
  }, [userId]);

  const completeOnboarding = useCallback(() => {
    if (!userId) return;
    setOnboarding({ checkedUserId: userId, completed: true });
    const key = onboardingStorageKey(userId);
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(key, '1');
      }
    } else {
      void SecureStore.setItemAsync(key, '1').catch(() => {});
    }
  }, [userId]);

  if (loading || (userId !== null && onboarding.checkedUserId !== userId)) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator size="small" color={C.blueAccent} />
      </View>
    );
  }

  if (!session) {
    return <SignInScreen />;
  }

  if (!onboarding.completed) {
    return <OnboardingWizard onComplete={completeOnboarding} />;
  }

  return <VoiceStudio />;
}

function VoiceStudio() {
  const { user, signInWithGoogle, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 100);

  const { status, error, setStatus, setError, reset } = useRecordingStore();
  const transcribeMutation = useTranscribeAudio();
  const { mutateAsync: createDraft } = useCreateDraft();
  const { mutateAsync: updateDraft } = useUpdateDraft();
  const linkedInStatusQuery = useLinkedInStatus(user?.id);
  const connectLinkedInMutation = useConnectLinkedIn();

  const [text, setText] = useState('');
  const [cursorSnapshot, setCursorSnapshot] = useState<Selection>({ start: 0, end: 0 });
  const [linkedInModalVisible, setLinkedInModalVisible] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [lastSavedText, setLastSavedText] = useState('');
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const shareLoading = linkedInStatusQuery.isFetching || connectLinkedInMutation.isPending;

  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const textRef = useRef('');
  const selectionRef = useRef<Selection>({ start: 0, end: 0 });
  const holdingRef = useRef(false); // guards async start against quick release
  const startedRef = useRef(false); // true once recorder.record() has started
  const draftIdRef = useRef<string | null>(null);
  const lastSavedTextRef = useRef('');
  const originalTranscriptRef = useRef('');
  const draftSessionRef = useRef(0);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  const cancelPendingAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  const persistDraft = useCallback(
    async (showErrorAlert: boolean) => {
      cancelPendingAutoSave();
      if (saveInFlightRef.current) {
        await saveInFlightRef.current;
        if (!textRef.current.trim() || textRef.current === lastSavedTextRef.current) {
          return;
        }
      }

      const run = (async () => {
        setIsSavingDraft(true);
        try {
          while (true) {
            const snapshot = textRef.current;
            if (!snapshot.trim() || snapshot === lastSavedTextRef.current) {
              break;
            }
            const sessionAtStart = draftSessionRef.current;
            const currentId = draftIdRef.current;
            const saved = currentId
              ? await updateDraft({
                  draftId: currentId,
                  payload: { content: snapshot, status: 'draft' },
                })
              : await createDraft({
                  content: snapshot,
                  original_transcript: originalTranscriptRef.current || snapshot,
                });

            if (draftSessionRef.current !== sessionAtStart) {
              break;
            }
            draftIdRef.current = saved.id;
            setDraftId(saved.id);
            lastSavedTextRef.current = snapshot;
            setLastSavedText(snapshot);
            if (textRef.current === lastSavedTextRef.current) {
              break;
            }
          }
        } finally {
          setIsSavingDraft(false);
          saveInFlightRef.current = null;
        }
      })();

      saveInFlightRef.current = run;
      try {
        await run;
      } catch (err) {
        if (showErrorAlert) {
          Alert.alert(
            'Save draft failed',
            err instanceof Error ? err.message : 'Unknown error',
          );
        }
      }
    },
    [cancelPendingAutoSave, createDraft, updateDraft],
  );

  // Auto-save draft 1 second after any content change.
  useEffect(() => {
    cancelPendingAutoSave();
    if (status === 'recording' || status === 'transcribing') return;
    if (!text.trim() || text === lastSavedText) return;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistDraft(false);
    }, 1000);

    return () => {
      cancelPendingAutoSave();
    };
  }, [cancelPendingAutoSave, lastSavedText, persistDraft, status, text]);

  // Normalize dBFS metering (-60..0) -> 0.2..1.0
  const audioLevel =
    recorderState.metering !== undefined
      ? Math.max(0.2, Math.min(1, (recorderState.metering + 55) / 48))
      : 0.75;

  // ── Stop + Transcribe ──
  const stopAndTranscribe = useCallback(async () => {
    startedRef.current = false;
    setStatus('transcribing');

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setStatus('done');
        return;
      }
      const { transcript, raw_transcript } = await transcribeMutation.mutateAsync(uri);
      const rawChunk = raw_transcript?.trim();
      if (rawChunk) {
        originalTranscriptRef.current = originalTranscriptRef.current
          ? `${originalTranscriptRef.current} ${rawChunk}`
          : rawChunk;
      }
      // Preserve intentional leading newlines (e.g. "\n- item") while trimming edges.
      const clean = transcript?.replace(/^[ \t]+|\s+$/g, '');
      if (clean) {
        const { nextText, nextCursor } = insertAtCursor(
          textRef.current,
          clean,
          selectionRef.current,
        );
        textRef.current = nextText;
        selectionRef.current = { start: nextCursor, end: nextCursor };
        setText(nextText);
        setCursorSnapshot({ start: nextCursor, end: nextCursor });
        requestAnimationFrame(() => {
          inputRef.current?.setSelection?.(nextCursor, nextCursor);
        });
      }
      setStatus('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription failed');
      setStatus('error');
    }
  }, [recorder, setError, setStatus, transcribeMutation]);

  // ── Hold Start ──
  const handlePressIn = useCallback(async () => {
    if (status === 'transcribing' || holdingRef.current) return;
    holdingRef.current = true;
    startedRef.current = false;
    setError(null);
    setCursorSnapshot(selectionRef.current);

    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        holdingRef.current = false;
        Alert.alert('Microphone permission required', 'Allow microphone access in Settings.');
        return;
      }
      if (!holdingRef.current) return;

      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (!holdingRef.current) return;

      await recorder.prepareToRecordAsync();
      if (!holdingRef.current) return;

      recorder.record();
      startedRef.current = true;
      setStatus('recording');
    } catch (err) {
      holdingRef.current = false;
      startedRef.current = false;
      setError(err instanceof Error ? err.message : 'Could not start recording');
      setStatus('error');
    }
  }, [recorder, setError, setStatus, status]);

  // ── Release → Transcribe ──
  const handlePressOut = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    if (startedRef.current) {
      void stopAndTranscribe();
    }
  }, [stopAndTranscribe]);

  // ── Clear / Copy ──
  const clearAll = useCallback(() => {
    if (status === 'recording' || status === 'transcribing') return;
    cancelPendingAutoSave();
    draftSessionRef.current += 1;
    draftIdRef.current = null;
    lastSavedTextRef.current = '';
    originalTranscriptRef.current = '';
    setDraftId(null);
    setLastSavedText('');
    reset();
    textRef.current = '';
    setText('');
    selectionRef.current = { start: 0, end: 0 };
    setCursorSnapshot({ start: 0, end: 0 });
  }, [cancelPendingAutoSave, reset, status]);

  const copyText = useCallback(async () => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Text copied to clipboard.');
  }, [text]);

  // ── Account ──
  const handleAccountPress = useCallback(() => {
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const fullName = typeof meta.full_name === 'string' ? meta.full_name : null;
    const label = user?.email ?? fullName ?? 'Signed in';

    const performSignOut = () => {
      void signOut().catch((err: unknown) => {
        Alert.alert('Sign out failed', err instanceof Error ? err.message : 'Unknown error');
      });
    };

    if (Platform.OS === 'web') {
      if (globalThis.confirm(`Sign out of ${label}?`)) {
        performSignOut();
      }
      return;
    }

    Alert.alert(label, 'Signed in with Google', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: performSignOut },
    ]);
  }, [signOut, user]);

  // ── Share → LinkedIn ──
  const handleShare = useCallback(async () => {
    const busy = status === 'recording' || status === 'transcribing';
    if (!textRef.current || busy) return;
    try {
      let bearerToken = await getSupabaseAccessToken();
      if (!bearerToken) {
        const nextSession = await signInWithGoogle();
        if (!nextSession) return;
        bearerToken = nextSession.access_token;
      }

      const { data: connection } = await linkedInStatusQuery.refetch({ throwOnError: true });
      if (!connection) throw new Error('Could not check LinkedIn connection status');
      const { connected } = connection;
      if (!connected) {
        const appRedirectUri =
          Platform.OS === 'web' && typeof window !== 'undefined'
            ? window.location.origin
            : Linking.createURL('/');
        const authUrl = await connectLinkedInMutation.mutateAsync(appRedirectUri);
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          window.location.assign(authUrl);
          return;
        }
        const result = await WebBrowser.openAuthSessionAsync(authUrl, appRedirectUri);
        if (result.type !== 'success') return;
        const refreshed = await linkedInStatusQuery.refetch({ throwOnError: true });
        if (refreshed.data?.connected) {
          setLinkedInModalVisible(true);
        }
        return;
      }
      setLinkedInModalVisible(true);
    } catch (err) {
      Alert.alert('LinkedIn unavailable', err instanceof Error ? err.message : 'Unknown error');
    }
  }, [connectLinkedInMutation, linkedInStatusQuery, signInWithGoogle, status]);

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const avatarUrl =
    typeof meta.avatar_url === 'string'
      ? meta.avatar_url
      : typeof meta.picture === 'string'
        ? meta.picture
        : null;
  const accountInitial = (
    (typeof meta.full_name === 'string' ? meta.full_name : null) ??
    user?.email ??
    'F'
  )
    .trim()
    .charAt(0)
    .toUpperCase();

  const isRecording = status === 'recording';
  const isBusy      = isRecording || status === 'transcribing';
  const canCopy     = Boolean(text) && !isBusy;
  const canClear    = Boolean(text) && !isBusy;
  const canShare    = Boolean(text) && !isBusy;
  const isDraftSaved = draftId !== null && text === lastSavedText && Boolean(text.trim());
  const canSaveDraft = Boolean(text.trim()) && !isBusy && !isSavingDraft && !isDraftSaved;

  const handleDraftPublished = useCallback(
    (publishedContent: string) => {
      const currentId = draftIdRef.current;
      if (!currentId) return;
      void updateDraft({
        draftId: currentId,
        payload: { content: publishedContent, status: 'published' },
      }).catch(() => {});
    },
    [updateDraft],
  );

  const selStart = Math.max(0, Math.min(cursorSnapshot.start, text.length));
  const selEnd   = Math.max(selStart, Math.min(cursorSnapshot.end, text.length));
  const beforeCursor = text.slice(0, selStart);
  const afterCursor  = text.slice(selEnd);

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      {/* ── Header ── */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image
            source={require('@/assets/images/flowrite-icon.png')}
            style={styles.brandIcon}
          />
          <Text style={styles.brand}>Flowrite</Text>
        </View>

        {/* Header actions — top-right */}
        <View style={styles.headerActions}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => void persistDraft(true)}
            disabled={!canSaveDraft}
            hitSlop={8}
            accessibilityLabel="Save as draft"
            style={[
              styles.draftBtn,
              isDraftSaved && styles.draftBtnSaved,
              !canSaveDraft && !isDraftSaved && !isSavingDraft && styles.draftBtnDisabled,
            ]}
          >
            {isSavingDraft ? (
              <>
                <ActivityIndicator size="small" color={C.ink} />
                <Text style={styles.draftBtnText}>Saving…</Text>
              </>
            ) : isDraftSaved ? (
              <>
                <Ionicons name="checkmark" size={14} color={C.bluePressed} />
                <Text style={styles.draftBtnTextSaved}>Saved</Text>
              </>
            ) : (
              <Text style={[styles.draftBtnText, !canSaveDraft && styles.disabledText]}>
                Save draft
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => void handleShare()}
            disabled={!canShare || shareLoading}
            hitSlop={8}
            accessibilityLabel="Share to LinkedIn"
            style={[styles.shareBtn, (!canShare || shareLoading) && styles.shareBtnDisabled]}
          >
            {shareLoading
              ? <ActivityIndicator size="small" color={C.linkedIn} />
              : (
                <>
                  <Ionicons name="logo-linkedin" size={16} color={canShare ? C.linkedIn : C.muted} />
                  <Text style={[styles.shareBtnText, !canShare && styles.disabledText]}>Share</Text>
                </>
              )
            }
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={handleAccountPress}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Account options"
            style={styles.avatarBtn}
          >
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
            ) : (
              <Text style={styles.avatarInitial}>{accountInitial}</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Error banner ── */}
      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{error}</Text>
        </View>
      ) : null}

      {/* ── Transcript canvas ── */}
      <ScrollView
        style={styles.canvas}
        contentContainerStyle={styles.canvasContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Keep TextInput mounted so cursor selection survives hold-to-record */}
        <TextInput
          ref={inputRef}
          style={[styles.textInput, isRecording && styles.hiddenInput]}
          value={text}
          onChangeText={(next) => {
            textRef.current = next;
            setText(next);
            const clamp = Math.min(selectionRef.current.start, next.length);
            if (next.length === 0) {
              selectionRef.current = { start: 0, end: 0 };
            } else if (selectionRef.current.start > next.length) {
              selectionRef.current = { start: clamp, end: clamp };
            }
          }}
          onSelectionChange={(e) => {
            const sel = e.nativeEvent.selection;
            selectionRef.current = sel;
            setCursorSnapshot(sel);
          }}
          placeholder="Hold the mic button and speak."
          placeholderTextColor={C.placeholder}
          selectionColor={C.blueAccent}
          cursorColor={C.blueAccent}
          multiline
          scrollEnabled={false}
          textAlignVertical="top"
          returnKeyType="default"
          blurOnSubmit={false}
          editable={!isBusy}
        />

        {/* Inline recording view showing blue audiowave at exact cursor position */}
        {isRecording ? (
          text ? (
            <Text style={styles.textInput}>
              {beforeCursor}
              <AudioWave level={audioLevel} />
              {afterCursor}
            </Text>
          ) : (
            <Text style={styles.textInput}>
              <AudioWave level={audioLevel} />
              <Text style={styles.recordingPlaceholder}> Listening… release to transcribe.</Text>
            </Text>
          )
        ) : null}
      </ScrollView>

      {/* ── Action dock ── */}
      <View style={[styles.dock, { paddingBottom: insets.bottom + 16 }]}>
        {/* Copy */}
        <TouchableOpacity
          activeOpacity={0.75}
          style={[styles.dockSecondary, !canCopy && styles.dockSecondaryDisabled]}
          onPress={() => void copyText()}
          disabled={!canCopy}
          hitSlop={8}
          accessibilityLabel="Copy transcript"
        >
          <Ionicons name="copy-outline" size={18} color={canCopy ? C.ink : C.muted} />
          <Text style={[styles.dockSecondaryText, !canCopy && styles.disabledText]}>
            Copy
          </Text>
        </TouchableOpacity>

        {/* Hold-to-record rounded mic button */}
        <Pressable
          onPressIn={() => void handlePressIn()}
          onPressOut={handlePressOut}
          disabled={status === 'transcribing'}
          pressRetentionOffset={{ top: 40, left: 40, right: 40, bottom: 40 }}
          accessibilityRole="button"
          accessibilityLabel={
            isRecording
              ? 'Release to transcribe'
              : status === 'transcribing'
              ? 'Transcribing'
              : 'Hold to speak'
          }
          style={[styles.micOuter, isRecording && styles.micOuterActive]}
        >
          <View
            style={[
              styles.micButton,
              isRecording && styles.micButtonActive,
              status === 'transcribing' && styles.micButtonBusy,
            ]}
          >
            {status === 'transcribing' ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Ionicons name="mic" size={28} color="#FFFFFF" />
            )}
          </View>
        </Pressable>

        {/* Clear */}
        <TouchableOpacity
          activeOpacity={0.75}
          style={[styles.dockSecondary, !canClear && styles.dockSecondaryDisabled]}
          onPress={clearAll}
          disabled={!canClear}
          hitSlop={8}
          accessibilityLabel="Clear transcript"
        >
          <Ionicons name="trash-outline" size={18} color={canClear ? C.ink : C.muted} />
          <Text style={[styles.dockSecondaryText, !canClear && styles.disabledText]}>
            Clear
          </Text>
        </TouchableOpacity>
      </View>

      {/* ── LinkedIn Preview Modal ── */}
      <LinkedInModal
        key={linkedInModalVisible ? 'open' : 'closed'}
        visible={linkedInModalVisible}
        initialContent={text}
        onClose={() => setLinkedInModalVisible(false)}
        onPublished={handleDraftPublished}
      />
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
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

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  draftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  draftBtnSaved: {
    borderColor: C.blueRing,
    backgroundColor: '#EFF6FF',
  },
  draftBtnDisabled: {
    opacity: 0.4,
  },
  draftBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
  },
  draftBtnTextSaved: {
    fontSize: 13,
    fontWeight: '600',
    color: C.bluePressed,
  },
  avatarBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  avatarInitial: {
    fontSize: 13,
    fontWeight: '700',
    color: C.bluePressed,
  },
  brand: {
    fontSize: 20,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.linkedIn,
  },
  shareBtnDisabled: {
    borderColor: C.rule,
    opacity: 0.4,
  },
  shareBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.linkedIn,
  },

  // Canvas
  canvas: {
    flex: 1,
  },
  canvasContent: {
    padding: 20,
    flexGrow: 1,
  },
  textInput: {
    flex: 1,
    fontSize: 18,
    lineHeight: 28,
    color: C.ink,
    fontWeight: '400',
    minHeight: 200,
    paddingTop: 0,
    paddingBottom: 0,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    left: 20,
    right: 20,
    top: 20,
  },
  recordingPlaceholder: {
    color: C.placeholder,
  },

  // Inline audiowave
  waveBox: {
    width: 22,
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    transform: [{ translateY: 2 }],
  },
  waveBar: {
    width: 2.5,
    height: 16,
    borderRadius: 2,
    backgroundColor: C.blueAccent,
  },

  // Dock
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.rule,
    gap: 12,
    backgroundColor: C.surface,
  },
  dockSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
    minWidth: 84,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  dockSecondaryDisabled: {
    opacity: 0.4,
  },
  dockSecondaryText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
  disabledText: {
    color: C.muted,
  },
  micOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  micOuterActive: {
    backgroundColor: C.blueRing,
  },
  micButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButtonActive: {
    backgroundColor: C.bluePressed,
    transform: [{ scale: 1.06 }],
  },
  micButtonBusy: {
    opacity: 0.7,
  },
  errorBanner: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: '#FEF2F2',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#FECACA',
  },
  errorBannerText: {
    fontSize: 13,
    color: C.error,
    fontWeight: '500',
  },

  // LinkedIn modal
  modalOverlay: {
    flex: 1,
    backgroundColor: C.overlay,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: C.ink,
  },
  publishBtn: {
    backgroundColor: C.linkedIn,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    minWidth: 54,
    alignItems: 'center',
  },
  publishBtnDisabled: {
    opacity: 0.4,
  },
  publishBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalBody: {
    padding: 16,
  },
  modalTextInput: {
    fontSize: 16,
    lineHeight: 24,
    color: C.ink,
    minHeight: 160,
    textAlignVertical: 'top',
  },
  modalFooter: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.rule,
    alignItems: 'flex-end',
  },
  charCount: {
    fontSize: 12,
    color: C.muted,
  },
  charCountOver: {
    color: C.error,
    fontWeight: '600',
  },
});
