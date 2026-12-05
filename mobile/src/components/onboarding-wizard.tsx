import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ComponentRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const C = {
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFC',
  ink: '#0F172A',
  muted: '#475569',
  placeholder: '#94A3B8',
  rule: '#E2E8F0',
  blueAccent: '#3B82F6',
  blueRing: '#DBEAFE',
  iceTint: '#EFF6FF',
  cobaltInk: '#2563EB',
  linkedIn: '#0A66C2',
} as const;

type Slide = {
  id: string;
  title: string;
  body: string;
};

const SLIDES: readonly Slide[] = [
  {
    id: 'capture',
    title: 'Hold the mic to speak',
    body: 'Press and hold anywhere on your draft, say what is on your mind, and release to transcribe.',
  },
  {
    id: 'edit',
    title: 'Insert at your cursor',
    body: 'Place the cursor anywhere in your text to dictate in place, edit freely, or copy in one tap.',
  },
  {
    id: 'share',
    title: 'Publish when ready',
    body: 'Review your words in a clean preview and post straight to LinkedIn without leaving the folio.',
  },
];

function SlidePreview({ slideId }: { slideId: Slide['id'] }) {
  if (slideId === 'capture') {
    return (
      <View style={styles.previewBox}>
        <View style={styles.waveRow}>
          <View style={[styles.waveBar, { height: 12 }]} />
          <View style={[styles.waveBar, { height: 22 }]} />
          <View style={[styles.waveBar, { height: 16 }]} />
          <View style={[styles.waveBar, { height: 10 }]} />
        </View>
        <View style={styles.micHalo}>
          <View style={styles.micCore}>
            <Ionicons name="mic" size={24} color="#FFFFFF" />
          </View>
        </View>
        <Text style={styles.previewCaption}>Release to insert text</Text>
      </View>
    );
  }

  if (slideId === 'edit') {
    return (
      <View style={styles.previewBox}>
        <View style={styles.folioSample}>
          <Text style={styles.sampleText}>
            Shipped the core flow today.{' '}
            <Text style={styles.sampleInserted}>Spoken thoughts land right here</Text>
            <Text style={styles.sampleCaret}>|</Text>
          </Text>
        </View>
        <View style={styles.sampleActions}>
          <View style={styles.sampleChip}>
            <Ionicons name="copy-outline" size={13} color={C.ink} />
            <Text style={styles.sampleChipText}>Copy</Text>
          </View>
          <View style={styles.sampleChip}>
            <Ionicons name="trash-outline" size={13} color={C.muted} />
            <Text style={styles.sampleChipMuted}>Clear</Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.previewBox}>
      <View style={styles.linkedInRow}>
        <View style={styles.linkedInBadge}>
          <Ionicons name="logo-linkedin" size={14} color={C.linkedIn} />
          <Text style={styles.linkedInBadgeText}>Share</Text>
        </View>
        <Text style={styles.charStamp}>142 / 3000</Text>
      </View>
      <View style={styles.folioSample}>
        <View style={[styles.lineRule, { width: '92%' }]} />
        <View style={[styles.lineRule, { width: '74%' }]} />
      </View>
    </View>
  );
}

export function OnboardingWizard({ onComplete }: { onComplete: () => void }) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [pageWidth, setPageWidth] = useState(windowWidth);
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const isLast = index === SLIDES.length - 1;

  const goToIndex = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(nextIndex, SLIDES.length - 1));
    setIndex(clamped);
    scrollRef.current?.scrollTo({ x: clamped * pageWidth, animated: true });
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (pageWidth <= 0) return;
    const nextIndex = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
    if (nextIndex >= 0 && nextIndex < SLIDES.length) {
      setIndex(nextIndex);
    }
  };

  return (
    <View
      style={[
        styles.root,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 },
      ]}
    >
      <View style={styles.frame}>
        {/* Top bar */}
        <View style={styles.topBar}>
          <Text style={styles.stepCounter}>
            {index + 1} of {SLIDES.length}
          </Text>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onComplete}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Skip introduction"
            style={styles.skipBtn}
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        </View>

        {/* Slides */}
        <View
          style={styles.pagerWrap}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && w !== pageWidth) {
              setPageWidth(w);
              scrollRef.current?.scrollTo({ x: index * w, animated: false });
            }
          }}
        >
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handleMomentumEnd}
            scrollEventThrottle={16}
          >
            {SLIDES.map((slide) => (
              <View key={slide.id} style={[styles.slide, { width: pageWidth }]}>
                <SlidePreview slideId={slide.id} />
                <View style={styles.copyBlock}>
                  <Text style={styles.title}>{slide.title}</Text>
                  <Text style={styles.body}>{slide.body}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <View style={styles.dots} accessibilityRole="tablist">
            {SLIDES.map((slide, i) => (
              <TouchableOpacity
                key={slide.id}
                activeOpacity={0.7}
                onPress={() => goToIndex(i)}
                hitSlop={8}
                accessibilityRole="tab"
                accessibilityState={{ selected: i === index }}
                accessibilityLabel={`Slide ${i + 1}`}
                style={[styles.dot, i === index && styles.dotActive]}
              />
            ))}
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              if (isLast) {
                onComplete();
              } else {
                goToIndex(index + 1);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Start writing' : 'Next slide'}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {isLast ? 'Start writing' : 'Next'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.surface,
    alignItems: 'center',
  },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    minHeight: 44,
  },
  stepCounter: {
    fontSize: 13,
    fontWeight: '600',
    color: C.muted,
    fontVariant: ['tabular-nums'],
  },
  skipBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  skipText: {
    fontSize: 15,
    fontWeight: '600',
    color: C.muted,
  },
  pagerWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  slide: {
    paddingHorizontal: 24,
    justifyContent: 'center',
    gap: 28,
  },
  previewBox: {
    borderWidth: 1,
    borderColor: C.rule,
    borderRadius: 12,
    backgroundColor: C.surfaceSubtle,
    padding: 24,
    minHeight: 196,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 24,
  },
  waveBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: C.blueAccent,
  },
  micHalo: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: C.blueRing,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCore: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCaption: {
    fontSize: 13,
    fontWeight: '500',
    color: C.muted,
  },
  folioSample: {
    width: '100%',
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.rule,
    borderRadius: 8,
    padding: 16,
    gap: 10,
  },
  sampleText: {
    fontSize: 15,
    lineHeight: 22,
    color: C.ink,
  },
  sampleInserted: {
    backgroundColor: C.iceTint,
    color: C.cobaltInk,
  },
  sampleCaret: {
    color: C.blueAccent,
    fontWeight: '700',
  },
  sampleActions: {
    flexDirection: 'row',
    gap: 10,
  },
  sampleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  sampleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.ink,
  },
  sampleChipMuted: {
    fontSize: 12,
    fontWeight: '600',
    color: C.muted,
  },
  linkedInRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkedInBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.linkedIn,
    backgroundColor: C.surface,
  },
  linkedInBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.linkedIn,
  },
  charStamp: {
    fontSize: 12,
    color: C.muted,
    fontVariant: ['tabular-nums'],
  },
  lineRule: {
    height: 10,
    borderRadius: 4,
    backgroundColor: C.rule,
  },
  copyBlock: {
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.5,
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
    color: C.muted,
  },
  footer: {
    paddingHorizontal: 24,
    gap: 20,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.rule,
  },
  dotActive: {
    width: 20,
    backgroundColor: C.blueAccent,
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: 10,
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
