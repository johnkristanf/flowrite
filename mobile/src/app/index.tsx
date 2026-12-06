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
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, useCallback, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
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
import { NoteAssistant } from '@/components/note-assistant';
import { NotesBrowser, type NotesTab } from '@/components/notes-browser';
import { OnboardingWizard } from '@/components/onboarding-wizard';
import { SignInScreen } from '@/components/sign-in-screen';
import { useRecordingStore } from '@/store/recording-store';
import { getAccountSummary } from '@/lib/account';
import { getSupabaseAccessToken } from '@/lib/auth';
import type { ChatSuggestion, NoteResponse, NoteStatus } from '@/lib/api/notes';
import {
  useChatOnNote,
  useCreateNote,
  useDeleteNote,
  useNotes,
  useUpdateNote,
} from '@/hooks/api/notes';
import type { LinkedInMediaAsset } from '@/lib/api/linkedin';
import {
  useConnectLinkedIn,
  useLinkedInStatus,
  usePublishToLinkedIn,
  useUploadLinkedInMedia,
} from '@/hooks/api/linkedin';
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
const DOT_PHASES = [0, 160, 320];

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

// ─── Inline Transcribing Dots ─────────────────────────────────────────────────
function TranscribingDots() {
  const [anims] = useState(() => DOT_PHASES.map(() => new Animated.Value(0.3)));

  useEffect(() => {
    const loops = anims.map((val, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(DOT_PHASES[idx]),
          Animated.timing(val, {
            toValue: 1,
            duration: 280,
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0.3,
            duration: 280,
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);

  return (
    <View style={styles.dotsBox} accessibilityLabel="Transcribing">
      {anims.map((opacity, i) => (
        <Animated.View key={i} style={[styles.dot, { opacity }]} />
      ))}
    </View>
  );
}

// ─── LinkedIn Preview Modal ───────────────────────────────────────────────────
const SUPPORTED_LINKEDIN_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'video/mp4',
]);

function normalizePickedMedia(
  picked: ImagePicker.ImagePickerAsset,
): { asset: LinkedInMediaAsset; durationMs: number | null } {
  const rawMime = (picked.mimeType ?? picked.file?.type ?? '').split(';')[0].trim().toLowerCase();
  const fileName = picked.fileName ?? picked.file?.name ?? '';
  const ext = (fileName || picked.uri).split('?')[0].split('.').pop()?.toLowerCase() ?? '';
  const inferredMime =
    rawMime === 'image/jpg'
      ? 'image/jpeg'
      : rawMime ||
        (ext === 'png'
          ? 'image/png'
          : ext === 'gif'
            ? 'image/gif'
            : ext === 'mp4'
              ? 'video/mp4'
              : picked.type === 'video'
                ? 'video/mp4'
                : 'image/jpeg');

  const isVideo = picked.type === 'video' || inferredMime.startsWith('video/');
  const mediaType = isVideo ? 'video' : 'image';
  const fallbackName = isVideo
    ? `linkedin-video.${ext || 'mp4'}`
    : `linkedin-image.${ext || (inferredMime === 'image/png' ? 'png' : 'jpg')}`;

  return {
    asset: {
      uri: picked.uri,
      mediaType,
      mimeType: inferredMime,
      fileName: fileName || fallbackName,
      file: picked.file,
    },
    durationMs: picked.duration ?? null,
  };
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const MAX_LINKEDIN_IMAGES = 20;

type SelectedMediaItem = {
  asset: LinkedInMediaAsset;
  durationMs: number | null;
};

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
  const [selectedMedia, setSelectedMedia] = useState<SelectedMediaItem[]>([]);
  const [uploadedMap, setUploadedMap] = useState<Record<string, string>>({});
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [modalError, setModalError] = useState<string | null>(null);

  const uploadMediaMutation = useUploadLinkedInMedia();
  const publishMutation = usePublishToLinkedIn();

  const charCount = content.length;
  const overLimit = charCount > 3000; // LinkedIn post limit
  const uploading = uploadProgress !== null || uploadMediaMutation.isPending;
  const publishing = uploading || publishMutation.isPending;
  const hasVideo = selectedMedia.some((item) => item.asset.mediaType === 'video');
  const canAddMoreMedia = !hasVideo && selectedMedia.length < MAX_LINKEDIN_IMAGES;

  const handlePickMedia = useCallback(async () => {
    if (publishing) return;
    setModalError(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setModalError('Allow photo library access in Settings to attach media.');
          return;
        }
      }

      const remaining = hasVideo ? 1 : MAX_LINKEDIN_IMAGES - selectedMedia.length;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: hasVideo ? ['images', 'videos'] : selectedMedia.length > 0 ? ['images'] : ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: Math.max(1, remaining),
        quality: 0.9,
        videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
      });
      if (result.canceled || !result.assets.length) return;

      const normalized = result.assets.map(normalizePickedMedia);
      const unsupported = normalized.find(
        (item) => !SUPPORTED_LINKEDIN_MIMES.has(item.asset.mimeType),
      );
      if (unsupported) {
        setModalError('Unsupported format. Select JPG, PNG, GIF images or MP4 videos.');
        return;
      }

      const pickedHasVideo = normalized.some((item) => item.asset.mediaType === 'video');
      if (pickedHasVideo) {
        if (normalized.length > 1 || (!hasVideo && selectedMedia.length > 0)) {
          setModalError('LinkedIn supports either 1 video or up to 20 images per post.');
          return;
        }
        setSelectedMedia([normalized[0]]);
        return;
      }

      setSelectedMedia((prev) => {
        const base = prev.some((item) => item.asset.mediaType === 'video') ? [] : prev;
        const existingUris = new Set(base.map((item) => item.asset.uri));
        const nextItems = normalized.filter((item) => !existingUris.has(item.asset.uri));
        const combined = [...base, ...nextItems];
        if (combined.length > MAX_LINKEDIN_IMAGES) {
          setModalError(`LinkedIn allows at most ${MAX_LINKEDIN_IMAGES} images per post.`);
        }
        return combined.slice(0, MAX_LINKEDIN_IMAGES);
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not pick media');
    }
  }, [hasVideo, publishing, selectedMedia.length]);

  const handleRemoveMediaAt = useCallback(
    (uri: string) => {
      if (publishing) return;
      setSelectedMedia((prev) => prev.filter((item) => item.asset.uri !== uri));
      setModalError(null);
    },
    [publishing],
  );

  const handlePublish = useCallback(async () => {
    if (!content.trim() || overLimit || publishing) return;
    setModalError(null);
    try {
      const nextMap: Record<string, string> = { ...uploadedMap };
      const pending = selectedMedia.filter((item) => !nextMap[item.asset.uri]);

      if (pending.length > 0) {
        let done = 0;
        const total = pending.length;
        setUploadProgress({ done: 0, total });
        const uploadedEntries = await Promise.all(
          pending.map(async (item) => {
            const uploaded = await uploadMediaMutation.mutateAsync(item.asset);
            done += 1;
            setUploadProgress({ done, total });
            return [item.asset.uri, uploaded.media_urn] as const;
          }),
        );
        for (const [uri, urn] of uploadedEntries) {
          nextMap[uri] = urn;
        }
        setUploadedMap(nextMap);
      }

      const mediaUrns = selectedMedia.map((item) => nextMap[item.asset.uri]);
      const { post_url } = await publishMutation.mutateAsync({
        content,
        mediaUrns: mediaUrns.length > 0 ? mediaUrns : undefined,
        mediaTitle:
          selectedMedia.length === 1 && selectedMedia[0].asset.mediaType === 'video'
            ? selectedMedia[0].asset.fileName
            : undefined,
      });
      onPublished?.(content);
      onClose();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if (window.confirm('Your post is live on LinkedIn. Open it now?')) {
          window.open(post_url, '_blank', 'noopener,noreferrer');
        }
        return;
      }
      Alert.alert(
        'Published!',
        'Your post is live on LinkedIn.',
        [
          { text: 'View Post', onPress: () => void Linking.openURL(post_url) },
          { text: 'OK' },
        ],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setModalError(msg);
      if (Platform.OS !== 'web') {
        Alert.alert('Publish failed', msg);
      }
    } finally {
      setUploadProgress(null);
    }
  }, [
    content,
    onClose,
    onPublished,
    overLimit,
    publishMutation,
    publishing,
    selectedMedia,
    uploadMediaMutation,
    uploadedMap,
  ]);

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
            <TouchableOpacity
              onPress={onClose}
              disabled={publishing}
              hitSlop={12}
              accessibilityLabel="Close"
            >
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

          {modalError ? (
            <View style={styles.modalErrorBanner}>
              <Text style={styles.modalErrorText}>{modalError}</Text>
            </View>
          ) : null}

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
              editable={!publishing}
              autoFocus
            />

            {selectedMedia.length === 1 && selectedMedia[0].asset.mediaType === 'video' ? (
              <View style={styles.mediaPreviewCard}>
                <View style={styles.mediaVideoRow}>
                  <View style={styles.mediaVideoIconBox}>
                    <Ionicons name="videocam" size={20} color={C.linkedIn} />
                  </View>
                  <View style={styles.mediaVideoMeta}>
                    <Text numberOfLines={1} style={styles.mediaVideoName}>
                      {selectedMedia[0].asset.fileName}
                    </Text>
                    <Text style={styles.mediaVideoDetail}>
                      {selectedMedia[0].durationMs !== null
                        ? `MP4 video · ${formatDurationMs(selectedMedia[0].durationMs)}`
                        : 'MP4 video attached'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleRemoveMediaAt(selectedMedia[0].asset.uri)}
                    disabled={publishing}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Remove video attachment"
                    style={styles.mediaRemoveInlineBtn}
                  >
                    <Ionicons name="close" size={18} color={C.muted} />
                  </TouchableOpacity>
                </View>
              </View>
            ) : selectedMedia.length === 1 ? (
              <View style={styles.mediaPreviewCard}>
                <View style={styles.mediaImageWrap}>
                  <Image
                    source={{ uri: selectedMedia[0].asset.uri }}
                    style={styles.mediaPreviewImage}
                    resizeMode="cover"
                  />
                  <TouchableOpacity
                    onPress={() => handleRemoveMediaAt(selectedMedia[0].asset.uri)}
                    disabled={publishing}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Remove image attachment"
                    style={styles.mediaRemoveOverlayBtn}
                  >
                    <Ionicons name="close" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            ) : selectedMedia.length > 1 ? (
              <View style={styles.mediaGalleryWrap}>
                <Text style={styles.mediaGalleryCount}>
                  {selectedMedia.length} / {MAX_LINKEDIN_IMAGES} images
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.mediaGalleryStrip}
                >
                  {selectedMedia.map((item, idx) => (
                    <View key={item.asset.uri} style={styles.mediaGalleryTile}>
                      <Image
                        source={{ uri: item.asset.uri }}
                        style={styles.mediaGalleryImage}
                        resizeMode="cover"
                      />
                      <View style={styles.mediaGalleryIndexBadge}>
                        <Text style={styles.mediaGalleryIndexText}>{idx + 1}</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleRemoveMediaAt(item.asset.uri)}
                        disabled={publishing}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove image ${idx + 1}`}
                        style={styles.mediaGalleryRemoveBtn}
                      >
                        <Ionicons name="close" size={14} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer */}
          <View style={styles.modalFooter}>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => void handlePickMedia()}
              disabled={publishing || (!hasVideo && !canAddMoreMedia)}
              accessibilityRole="button"
              accessibilityLabel={
                hasVideo
                  ? 'Replace video'
                  : selectedMedia.length > 0
                    ? 'Add more photos'
                    : 'Attach photos or video'
              }
              style={[
                styles.mediaAttachBtn,
                (publishing || (!hasVideo && !canAddMoreMedia)) && styles.mediaAttachBtnDisabled,
              ]}
            >
              <Ionicons name="image-outline" size={18} color={C.ink} />
              <Text style={styles.mediaAttachBtnText}>
                {uploadProgress
                  ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
                  : publishMutation.isPending
                    ? 'Posting…'
                    : hasVideo
                      ? 'Replace video'
                      : selectedMedia.length > 0
                        ? `Add photos (${selectedMedia.length}/${MAX_LINKEDIN_IMAGES})`
                        : 'Photos / Video'}
              </Text>
            </TouchableOpacity>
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
  const router = useRouter();
  const { user, signInWithGoogle, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 100);

  const { status, error, setStatus, setError, reset } = useRecordingStore();
  const transcribeMutation = useTranscribeAudio();
  const notesQuery = useNotes(user?.id);
  const { mutateAsync: createNote } = useCreateNote();
  const { mutateAsync: updateNote } = useUpdateNote();
  const deleteNoteMutation = useDeleteNote();
  const chatMutation = useChatOnNote();
  const linkedInStatusQuery = useLinkedInStatus(user?.id);
  const connectLinkedInMutation = useConnectLinkedIn();

  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [cursorSnapshot, setCursorSnapshot] = useState<Selection>({ start: 0, end: 0 });
  const [linkedInModalVisible, setLinkedInModalVisible] = useState(false);
  const [accountMenuVisible, setAccountMenuVisible] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [applyingMessageId, setApplyingMessageId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'list' | 'editor'>('list');
  const [notesTab, setNotesTab] = useState<NotesTab>('draft');
  const [noteId, setNoteId] = useState<string | null>(null);
  const [noteStatus, setNoteStatus] = useState<NoteStatus>('draft');
  const [lastSavedTitle, setLastSavedTitle] = useState('');
  const [lastSavedText, setLastSavedText] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const shareLoading = linkedInStatusQuery.isFetching || connectLinkedInMutation.isPending;

  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const titleRef = useRef('');
  const textRef = useRef('');
  const selectionRef = useRef<Selection>({ start: 0, end: 0 });
  const holdingRef = useRef(false); // guards async start against quick release
  const startedRef = useRef(false); // true once recorder.record() has started
  const noteIdRef = useRef<string | null>(null);
  const lastSavedTitleRef = useRef('');
  const lastSavedTextRef = useRef('');
  const originalTranscriptRef = useRef('');
  const noteSessionRef = useRef(0);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  const cancelPendingAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  const persistNote = useCallback(async () => {
    cancelPendingAutoSave();
    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
      if (
        (!titleRef.current.trim() && !textRef.current.trim()) ||
        (titleRef.current === lastSavedTitleRef.current &&
          textRef.current === lastSavedTextRef.current)
      ) {
        return;
      }
    }

    const run = (async () => {
      setIsSavingNote(true);
      try {
        while (true) {
          const snapshotTitle = titleRef.current;
          const snapshot = textRef.current;
          if (
            (!snapshotTitle.trim() && !snapshot.trim()) ||
            (snapshotTitle === lastSavedTitleRef.current &&
              snapshot === lastSavedTextRef.current)
          ) {
            break;
          }
          const normalizedTitle = snapshotTitle.trim() ? snapshotTitle : null;
          const sessionAtStart = noteSessionRef.current;
          const currentId = noteIdRef.current;
          const saved = currentId
            ? await updateNote({
                noteId: currentId,
                payload: { title: normalizedTitle, content: snapshot },
              })
            : await createNote({
                title: normalizedTitle,
                content: snapshot || null,
                original_transcript: originalTranscriptRef.current || snapshot || null,
              });

          if (noteSessionRef.current !== sessionAtStart) {
            break;
          }
          noteIdRef.current = saved.id;
          setNoteId(saved.id);
          setNoteStatus(saved.status);
          lastSavedTitleRef.current = snapshotTitle;
          lastSavedTextRef.current = snapshot;
          setLastSavedTitle(snapshotTitle);
          setLastSavedText(snapshot);
          if (
            titleRef.current === lastSavedTitleRef.current &&
            textRef.current === lastSavedTextRef.current
          ) {
            break;
          }
        }
      } finally {
        setIsSavingNote(false);
        saveInFlightRef.current = null;
      }
    })();

    saveInFlightRef.current = run;
    try {
      await run;
    } catch {
      // Auto-save fails silently; local edits stay intact for next retry.
    }
  }, [cancelPendingAutoSave, createNote, updateNote]);

  // Auto-save note 1 second after any title or content change.
  useEffect(() => {
    cancelPendingAutoSave();
    if (status === 'recording' || status === 'transcribing') return;
    if (!title.trim() && !text.trim()) return;
    if (title === lastSavedTitle && text === lastSavedText) return;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistNote();
    }, 1000);

    return () => {
      cancelPendingAutoSave();
    };
  }, [cancelPendingAutoSave, lastSavedText, lastSavedTitle, persistNote, status, text, title]);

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
    setAssistantOpen(false);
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

  // ── Clear / Switch / Copy ──
  const clearAll = useCallback(() => {
    if (status === 'recording' || status === 'transcribing') return;
    cancelPendingAutoSave();
    noteSessionRef.current += 1;
    noteIdRef.current = null;
    titleRef.current = '';
    lastSavedTitleRef.current = '';
    lastSavedTextRef.current = '';
    originalTranscriptRef.current = '';
    setNoteId(null);
    setNoteStatus('draft');
    setTitle('');
    setLastSavedTitle('');
    setLastSavedText('');
    setAssistantOpen(false);
    setAssistantError(null);
    reset();
    textRef.current = '';
    setText('');
    selectionRef.current = { start: 0, end: 0 };
    setCursorSnapshot({ start: 0, end: 0 });
  }, [cancelPendingAutoSave, reset, status]);

  const confirmClear = useCallback(() => {
    if (status === 'recording' || status === 'transcribing') return;
    if (!titleRef.current && !textRef.current) return;

    const message = noteIdRef.current
      ? 'This clears the editor so you can start a blank note. Unsaved changes will be discarded.'
      : 'This will clear the current title and text.';

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Clear note?\n\n${message}`)) {
        clearAll();
      }
      return;
    }

    Alert.alert(
      'Clear note?',
      message,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: clearAll },
      ],
      { cancelable: true },
    );
  }, [clearAll, status]);

  const flushBeforeSwitch = useCallback(async () => {
    const hasUnsaved =
      titleRef.current !== lastSavedTitleRef.current ||
      textRef.current !== lastSavedTextRef.current;
    const hasAnyContent = Boolean(titleRef.current.trim() || textRef.current.trim());
    if (hasUnsaved && hasAnyContent) {
      await persistNote();
    }
  }, [persistNote]);

  const handleSelectNote = useCallback(
    async (note: NoteResponse) => {
      if (status === 'recording' || status === 'transcribing') return;
      if (note.id === noteIdRef.current) {
        setActiveView('editor');
        return;
      }
      await flushBeforeSwitch();
      cancelPendingAutoSave();
      noteSessionRef.current += 1;
      const nextTitle = note.title ?? '';
      const nextContent = note.content ?? '';
      noteIdRef.current = note.id;
      titleRef.current = nextTitle;
      textRef.current = nextContent;
      lastSavedTitleRef.current = nextTitle;
      lastSavedTextRef.current = nextContent;
      originalTranscriptRef.current = note.original_transcript ?? nextContent;
      setNoteId(note.id);
      setNoteStatus(note.status);
      setTitle(nextTitle);
      setText(nextContent);
      setLastSavedTitle(nextTitle);
      setLastSavedText(nextContent);
      selectionRef.current = { start: nextContent.length, end: nextContent.length };
      setCursorSnapshot({ start: nextContent.length, end: nextContent.length });
      reset();
      setNotesTab(note.status === 'published' ? 'published' : 'draft');
      setAssistantOpen(false);
      setAssistantError(null);
      setActiveView('editor');
    },
    [cancelPendingAutoSave, flushBeforeSwitch, reset, status],
  );

  const handleNewNote = useCallback(async () => {
    if (status === 'recording' || status === 'transcribing') return;
    await flushBeforeSwitch();
    clearAll();
    setNotesTab('draft');
    setActiveView('editor');
  }, [clearAll, flushBeforeSwitch, status]);

  const handleDeleteNote = useCallback(
    (note: NoteResponse) => {
      if (deleteNoteMutation.isPending) return;
      const label = note.title?.trim() || 'Untitled note';

      const performDelete = () => {
        void deleteNoteMutation
          .mutateAsync(note.id)
          .then(() => {
            if (note.id === noteIdRef.current) {
              clearAll();
            }
          })
          .catch((err: unknown) => {
            Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unknown error');
          });
      };

      if (Platform.OS === 'web') {
        if (globalThis.confirm(`Delete "${label}"?`)) {
          performDelete();
        }
        return;
      }

      Alert.alert('Delete note', `Delete "${label}"? This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: performDelete },
      ]);
    },
    [clearAll, deleteNoteMutation],
  );

  const handleBackToList = useCallback(async () => {
    if (status === 'recording' || status === 'transcribing') return;
    setAssistantOpen(false);
    setAssistantError(null);
    cancelPendingAutoSave();
    await flushBeforeSwitch();
    setActiveView('list');
  }, [cancelPendingAutoSave, flushBeforeSwitch, status]);

  useEffect(() => {
    if (Platform.OS !== 'android' || activeView !== 'editor') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void handleBackToList();
      return true;
    });
    return () => subscription.remove();
  }, [activeView, handleBackToList]);

  const copyText = useCallback(async () => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Text copied to clipboard.');
  }, [text]);

  // ── Account ──
  const handleOpenProfile = useCallback(() => {
    setAccountMenuVisible(false);
    router.push('/profile');
  }, [router]);

  const handleSignOut = useCallback(() => {
    setAccountMenuVisible(false);
    void signOut().catch((err: unknown) => {
      Alert.alert('Sign out failed', err instanceof Error ? err.message : 'Unknown error');
    });
  }, [signOut]);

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

  const {
    name: accountName,
    initial: accountInitial,
    avatarUrl,
  } = getAccountSummary(user);

  const isRecording    = status === 'recording';
  const isTranscribing = status === 'transcribing';
  const isBusy         = isRecording || isTranscribing;
  const hasNoteContent = Boolean(title.trim() || text.trim());
  const canCopy     = Boolean(text) && !isBusy;
  const canClear    = Boolean(title || text) && !isBusy;
  const canShare    = Boolean(text) && !isBusy;
  const isNoteSaved =
    noteId !== null && title === lastSavedTitle && text === lastSavedText && hasNoteContent;

  const handleNotePublished = useCallback(
    (publishedContent: string) => {
      const currentId = noteIdRef.current;
      if (!currentId) return;
      void updateNote({
        noteId: currentId,
        payload: { content: publishedContent, status: 'published' },
      })
        .then(() => {
          setNoteStatus('published');
          setNotesTab('published');
        })
        .catch(() => {});
    },
    [updateNote],
  );

  const notesList = notesQuery.data ?? [];
  const notesError = notesQuery.error instanceof Error ? notesQuery.error.message : null;
  const activeNote = noteId ? notesList.find((n) => n.id === noteId) : undefined;
  const activeChatMessages = activeNote?.chat_history ?? [];

  const ensureNoteForChat = useCallback(async (): Promise<string> => {
    if (noteIdRef.current) return noteIdRef.current;
    cancelPendingAutoSave();
    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
      if (noteIdRef.current) return noteIdRef.current;
    }
    const normalizedTitle = titleRef.current.trim() ? titleRef.current : null;
    const saved = await createNote({
      title: normalizedTitle,
      content: textRef.current || null,
      original_transcript: originalTranscriptRef.current || textRef.current || null,
    });
    noteIdRef.current = saved.id;
    setNoteId(saved.id);
    setNoteStatus(saved.status);
    lastSavedTitleRef.current = titleRef.current;
    lastSavedTextRef.current = textRef.current;
    setLastSavedTitle(titleRef.current);
    setLastSavedText(textRef.current);
    return saved.id;
  }, [cancelPendingAutoSave, createNote]);

  const handleSendAssistantMessage = useCallback(
    async (message: string): Promise<boolean> => {
      if (status === 'recording' || status === 'transcribing') return false;
      setAssistantError(null);
      try {
        const targetNoteId = await ensureNoteForChat();
        await chatMutation.mutateAsync({
          noteId: targetNoteId,
          payload: {
            message,
            current_title: titleRef.current.trim() ? titleRef.current : null,
            current_content: textRef.current || null,
          },
        });
        return true;
      } catch (err) {
        setAssistantError(err instanceof Error ? err.message : 'Assistant request failed');
        return false;
      }
    },
    [chatMutation, ensureNoteForChat, status],
  );

  const syncEditorNote = useCallback((nextTitle: string, nextContent: string) => {
    titleRef.current = nextTitle;
    textRef.current = nextContent;
    lastSavedTitleRef.current = nextTitle;
    lastSavedTextRef.current = nextContent;
    setTitle(nextTitle);
    setText(nextContent);
    setLastSavedTitle(nextTitle);
    setLastSavedText(nextContent);
    selectionRef.current = { start: nextContent.length, end: nextContent.length };
    setCursorSnapshot({ start: nextContent.length, end: nextContent.length });
  }, []);

  const handleApplySuggestion = useCallback(
    async (messageId: string, suggestion: ChatSuggestion) => {
      const currentId = noteIdRef.current;
      if (!currentId || status === 'recording' || status === 'transcribing') return;
      cancelPendingAutoSave();
      setAssistantError(null);
      setApplyingMessageId(messageId);
      const prevSnapshot = {
        title: titleRef.current.trim() ? titleRef.current : null,
        content: textRef.current,
      };
      const nextTitle =
        suggestion.title !== null && suggestion.title.trim()
          ? suggestion.title
          : titleRef.current;
      const nextContent = suggestion.content;

      try {
        await updateNote({
          noteId: currentId,
          payload: {
            title: nextTitle.trim() ? nextTitle : null,
            content: nextContent,
            applied_message_id: messageId,
            previous_note: prevSnapshot,
          },
        });
        syncEditorNote(nextTitle, nextContent);
      } catch (err) {
        setAssistantError(err instanceof Error ? err.message : 'Could not apply suggestion');
      } finally {
        setApplyingMessageId(null);
      }
    },
    [cancelPendingAutoSave, status, syncEditorNote, updateNote],
  );

  const handleRevertSuggestion = useCallback(
    async (messageId: string) => {
      const currentId = noteIdRef.current;
      if (!currentId || status === 'recording' || status === 'transcribing') return;
      cancelPendingAutoSave();
      setAssistantError(null);
      setApplyingMessageId(messageId);
      try {
        const updated = await updateNote({
          noteId: currentId,
          payload: { reverted_message_id: messageId },
        });
        syncEditorNote(updated.title ?? '', updated.content ?? '');
      } catch (err) {
        setAssistantError(err instanceof Error ? err.message : 'Could not revert suggestion');
      } finally {
        setApplyingMessageId(null);
      }
    },
    [cancelPendingAutoSave, status, syncEditorNote, updateNote],
  );
  const selStart = Math.max(0, Math.min(cursorSnapshot.start, text.length));
  const selEnd   = Math.max(selStart, Math.min(cursorSnapshot.end, text.length));
  const beforeCursor = text.slice(0, selStart);
  const afterCursor  = text.slice(selEnd);

  const statusStamp =
    noteId !== null ? (
      <View
        style={[
          styles.statusStamp,
          noteStatus === 'published' && styles.statusStampPosted,
        ]}
      >
        <Text
          style={[
            styles.statusStampText,
            noteStatus === 'published' && styles.statusStampTextPosted,
          ]}
        >
          {noteStatus === 'published' ? 'POSTED' : 'DRAFT'}
        </Text>
      </View>
    ) : null;

  const saveStatusLabel = isSavingNote ? (
    <Text style={styles.saveStatusText} accessibilityLiveRegion="polite">
      Saving...
    </Text>
  ) : isNoteSaved ? (
    <Text
      style={[styles.saveStatusText, styles.saveStatusSaved]}
      accessibilityLiveRegion="polite"
    >
      Saved
    </Text>
  ) : null;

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
            onPress={() => setAccountMenuVisible((prev) => !prev)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityState={{ expanded: accountMenuVisible }}
            accessibilityLabel={`Account menu for ${accountName}`}
            style={styles.accountCapsule}
          >
            <View style={styles.avatarCircle}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarInitial}>{accountInitial}</Text>
              )}
            </View>
            <Text numberOfLines={1} style={styles.accountName}>
              {accountName}
            </Text>
            <Ionicons
              name={accountMenuVisible ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={C.muted}
            />
          </TouchableOpacity>
        </View>
      </View>

      {activeView === 'list' ? (
        <NotesBrowser
          notes={notesList}
          activeTab={notesTab}
          onTabChange={setNotesTab}
          selectedNoteId={noteId}
          onSelectNote={(n) => void handleSelectNote(n)}
          onDeleteNote={handleDeleteNote}
          onNewNote={() => void handleNewNote()}
          deletingNoteId={deleteNoteMutation.isPending ? deleteNoteMutation.variables ?? null : null}
          isLoading={notesQuery.isLoading}
          errorMessage={notesError}
          onRetry={() => void notesQuery.refetch()}
          bottomInset={insets.bottom}
        />
      ) : (
        <>
          {/* ── Document Bar ── */}
          <View style={styles.folioStrip}>
            <View style={styles.folioLeft}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => void handleBackToList()}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel="Back to notes list"
                style={styles.notesTrigger}
              >
                <Ionicons name="chevron-back" size={18} color={C.ink} />
                <Text style={styles.notesTriggerText}>Notes</Text>
              </TouchableOpacity>
              {statusStamp}
              {saveStatusLabel}
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => void handleShare()}
              disabled={!canShare || shareLoading}
              hitSlop={6}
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
          </View>

          {/* ── Error banner ── */}
          {error ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          {/* ── Transcript canvas ── */}
          <View style={styles.canvasWrap}>
            <ScrollView
              style={styles.canvas}
              contentContainerStyle={styles.canvasContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.titleSection}>
                <TextInput
                  style={styles.titleInput}
                  value={title}
                  onChangeText={(next) => {
                    titleRef.current = next;
                    setTitle(next);
                  }}
                  placeholder="Title"
                  placeholderTextColor={C.placeholder}
                  selectionColor={C.blueAccent}
                  cursorColor={C.blueAccent}
                  maxLength={512}
                  returnKeyType="next"
                  onSubmitEditing={() => inputRef.current?.focus()}
                  editable={!isBusy}
                  accessibilityLabel="Note title"
                />
              </View>

              {/* Keep TextInput mounted so cursor selection survives hold-to-record */}
              <TextInput
                ref={inputRef}
                style={[styles.textInput, (isRecording || isTranscribing) && styles.hiddenInput]}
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

              {/* Inline recording wave or transcribing dots at exact cursor position */}
              {isRecording || isTranscribing ? (
                <Text style={styles.textInput}>
                  {text ? (
                    <>
                      {beforeCursor}
                      {isRecording ? <AudioWave level={audioLevel} /> : <TranscribingDots />}
                      {afterCursor}
                    </>
                  ) : (
                    <>
                      {isRecording ? <AudioWave level={audioLevel} /> : <TranscribingDots />}
                      <Text style={styles.recordingPlaceholder}>
                        {isRecording ? ' Listening… release to transcribe.' : ' Transcribing…'}
                      </Text>
                    </>
                  )}
                </Text>
              ) : null}
            </ScrollView>

            <NoteAssistant
              visible={assistantOpen}
              onToggle={() => {
                setAssistantError(null);
                setAssistantOpen((prev) => !prev);
              }}
              onClose={() => setAssistantOpen(false)}
              messages={activeChatMessages}
              disabled={isBusy}
              isSending={chatMutation.isPending}
              applyingMessageId={applyingMessageId}
              errorMessage={assistantError}
              onSendMessage={handleSendAssistantMessage}
              onApplySuggestion={handleApplySuggestion}
              onRevertSuggestion={handleRevertSuggestion}
            />
          </View>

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
              onPress={confirmClear}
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
            onPublished={handleNotePublished}
          />
        </>
      )}

      {/* ── Account Dropdown Menu ── */}
      <Modal
        visible={accountMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountMenuVisible(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setAccountMenuVisible(false)}
          accessibilityLabel="Close account menu"
        >
          <View
            style={[styles.accountMenu, { top: insets.top + 60 }]}
            onStartShouldSetResponder={() => true}
          >
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={handleOpenProfile}
              accessibilityRole="menuitem"
              accessibilityLabel="Profile"
              style={styles.accountMenuItem}
            >
              <Ionicons name="person-outline" size={18} color={C.ink} />
              <Text style={styles.accountMenuLabel}>Profile</Text>
            </TouchableOpacity>

            <View style={styles.accountMenuDivider} />

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={handleSignOut}
              accessibilityRole="menuitem"
              accessibilityLabel="Sign out"
              style={styles.accountMenuItem}
            >
              <Ionicons name="log-out-outline" size={18} color={C.error} />
              <Text style={[styles.accountMenuLabel, styles.accountMenuLabelDanger]}>
                Sign out
              </Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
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
  folioStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 6,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
    backgroundColor: C.surface,
    gap: 12,
  },
  folioLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  notesTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingRight: 6,
  },
  notesTriggerText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.ink,
  },
  statusStamp: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  statusStampPosted: {
    backgroundColor: '#EFF6FF',
  },
  statusStampText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: C.muted,
  },
  statusStampTextPosted: {
    color: C.bluePressed,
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
    gap: 12,
  },
  saveStatusText: {
    fontSize: 13,
    fontWeight: '500',
    color: C.muted,
  },
  saveStatusSaved: {
    color: C.bluePressed,
    fontWeight: '600',
  },
  accountCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    minHeight: 40,
    maxWidth: 196,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  menuBackdrop: {
    flex: 1,
  },
  accountMenu: {
    position: 'absolute',
    right: 20,
    minWidth: 184,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
    paddingVertical: 4,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 6,
  },
  accountMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  accountMenuLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: C.ink,
  },
  accountMenuLabelDanger: {
    color: C.error,
  },
  accountMenuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.rule,
    marginHorizontal: 10,
  },
  avatarCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  avatarInitial: {
    fontSize: 13,
    fontWeight: '700',
    color: C.bluePressed,
  },
  accountName: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
    flexShrink: 1,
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
    gap: 10,
  },
  brandIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 36,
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
  canvasWrap: {
    flex: 1,
    position: 'relative',
  },
  canvas: {
    flex: 1,
  },
  canvasContent: {
    padding: 20,
    paddingBottom: 92,
    flexGrow: 1,
  },
  titleSection: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
    paddingBottom: 12,
    marginBottom: 14,
  },
  titleInput: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.3,
    paddingTop: 0,
    paddingBottom: 0,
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

  // Inline transcribing dots
  dotsBox: {
    height: 18,
    paddingHorizontal: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    transform: [{ translateY: 2 }],
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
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
  modalErrorBanner: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FEF2F2',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#FECACA',
  },
  modalErrorText: {
    fontSize: 13,
    color: C.error,
    fontWeight: '500',
  },
  modalTextInput: {
    fontSize: 16,
    lineHeight: 24,
    color: C.ink,
    minHeight: 140,
    textAlignVertical: 'top',
  },
  mediaPreviewCard: {
    marginTop: 12,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  mediaImageWrap: {
    position: 'relative',
  },
  mediaPreviewImage: {
    width: '100%',
    height: 220,
    backgroundColor: '#F1F5F9',
  },
  mediaGalleryWrap: {
    marginTop: 12,
    marginBottom: 8,
    gap: 8,
  },
  mediaGalleryCount: {
    fontSize: 12,
    fontWeight: '600',
    color: C.muted,
    fontVariant: ['tabular-nums'],
  },
  mediaGalleryStrip: {
    gap: 10,
    paddingRight: 4,
  },
  mediaGalleryTile: {
    width: 124,
    height: 124,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.rule,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#F1F5F9',
  },
  mediaGalleryImage: {
    width: '100%',
    height: '100%',
  },
  mediaGalleryIndexBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(15,23,42,0.72)',
  },
  mediaGalleryIndexText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  mediaGalleryRemoveBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(15,23,42,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaRemoveOverlayBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaVideoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
  },
  mediaVideoIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.blueRing,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaVideoMeta: {
    flex: 1,
    gap: 2,
  },
  mediaVideoName: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
  mediaVideoDetail: {
    fontSize: 12,
    color: C.muted,
    fontVariant: ['tabular-nums'],
  },
  mediaRemoveInlineBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.rule,
    gap: 12,
  },
  mediaAttachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  mediaAttachBtnDisabled: {
    opacity: 0.5,
  },
  mediaAttachBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
  },
  charCount: {
    fontSize: 12,
    color: C.muted,
    fontVariant: ['tabular-nums'],
  },
  charCountOver: {
    color: C.error,
    fontWeight: '600',
  },
});
