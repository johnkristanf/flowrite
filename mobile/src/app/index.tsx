/**
 * Flowrite — Voice Studio
 *
 * Hold mic to record, release to transcribe at cursor position.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import {
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
  AudioModule,
} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState, useCallback, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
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

import { useRecordingStore } from '@/store/recording-store';
import { transcribeAudio } from '@/lib/api';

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

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function VoiceStudio() {
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 100);

  const { status, error, setStatus, setError, reset } = useRecordingStore();

  const [text, setText] = useState('');
  const [cursorSnapshot, setCursorSnapshot] = useState<Selection>({ start: 0, end: 0 });

  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const textRef = useRef('');
  const selectionRef = useRef<Selection>({ start: 0, end: 0 });
  const holdingRef = useRef(false); // guards async start against quick release
  const startedRef = useRef(false); // true once recorder.record() has started

  useEffect(() => {
    textRef.current = text;
  }, [text]);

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
      const { transcript } = await transcribeAudio(uri);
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
  }, [recorder, setError, setStatus]);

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
    reset();
    textRef.current = '';
    setText('');
    selectionRef.current = { start: 0, end: 0 };
    setCursorSnapshot({ start: 0, end: 0 });
  }, [reset, status]);

  const copyText = useCallback(async () => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Text copied to clipboard.');
  }, [text]);

  const isRecording = status === 'recording';
  const isBusy      = isRecording || status === 'transcribing';
  const canCopy     = Boolean(text) && !isBusy;
  const canClear    = Boolean(text) && !isBusy;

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
          onPress={copyText}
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
          onPressIn={handlePressIn}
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
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.surface,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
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
});
