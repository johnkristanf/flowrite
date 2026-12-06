import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import type { NoteResponse } from '@/lib/api/notes';

export type NotesTab = 'draft' | 'published';

const C = {
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFC',
  tabTrack: '#F1F5F9',
  ink: '#0F172A',
  muted: '#475569',
  placeholder: '#94A3B8',
  rule: '#E2E8F0',
  blueAccent: '#3B82F6',
  cobaltInk: '#2563EB',
  iceTint: '#EFF6FF',
  error: '#DC2626',
  errorTint: '#FEF2F2',
} as const;

function countWords(value: string | null | undefined): number {
  const trimmed = value?.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

type NotesBrowserProps = {
  notes: NoteResponse[];
  activeTab: NotesTab;
  onTabChange: (tab: NotesTab) => void;
  selectedNoteId: string | null;
  onSelectNote: (note: NoteResponse) => void;
  onDeleteNote: (note: NoteResponse) => void;
  onNewNote: () => void;
  deletingNoteId?: string | null;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  bottomInset?: number;
};

export function NotesBrowser({
  notes,
  activeTab,
  onTabChange,
  selectedNoteId,
  onSelectNote,
  onDeleteNote,
  onNewNote,
  deletingNoteId = null,
  isLoading,
  errorMessage,
  onRetry,
  bottomInset = 0,
}: NotesBrowserProps) {
  const drafts = notes.filter((n) => n.status === 'draft');
  const posted = notes.filter((n) => n.status === 'published');
  const visibleNotes = activeTab === 'draft' ? drafts : posted;

  return (
    <View style={styles.root}>
      {/* Top bar */}
      <View style={styles.header}>
        <Text style={styles.heading}>Notes</Text>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onNewNote}
          accessibilityRole="button"
          accessibilityLabel="Create new note"
          style={styles.newBtn}
        >
          <Ionicons name="add" size={16} color={C.cobaltInk} />
          <Text style={styles.newBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Drafts / Posted segmented tabs */}
      <View style={styles.tabSection}>
        <View style={styles.tabTrack} accessibilityRole="tablist">
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onTabChange('draft')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'draft' }}
            style={[styles.tab, activeTab === 'draft' && styles.tabActive]}
          >
            <Text style={[styles.tabLabel, activeTab === 'draft' && styles.tabLabelActive]}>
              Drafts
            </Text>
            <Text style={[styles.tabCount, activeTab === 'draft' && styles.tabCountActive]}>
              {drafts.length}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onTabChange('published')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'published' }}
            style={[styles.tab, activeTab === 'published' && styles.tabActive]}
          >
            <Text style={[styles.tabLabel, activeTab === 'published' && styles.tabLabelActive]}>
              Posted
            </Text>
            <Text style={[styles.tabCount, activeTab === 'published' && styles.tabCountActive]}>
              {posted.length}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Content */}
      <View style={styles.listSurface}>
        {isLoading ? (
          <View style={styles.skeletonList}>
            {[0, 1, 2, 3].map((idx) => (
              <View key={idx} style={styles.skeletonCard}>
                <View style={[styles.skeletonLine, { width: '58%', height: 15 }]} />
                <View style={[styles.skeletonLine, { width: '90%', height: 12 }]} />
                <View style={[styles.skeletonLine, { width: '36%', height: 11 }]} />
              </View>
            ))}
          </View>
        ) : errorMessage ? (
          <View style={styles.stateWrap}>
            <View style={styles.stateCard}>
              <Ionicons name="alert-circle-outline" size={24} color={C.error} />
              <Text style={styles.errorTitle}>Could not load notes</Text>
              <Text style={styles.emptyBody}>{errorMessage}</Text>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onRetry}
                accessibilityRole="button"
                style={styles.retryBtn}
              >
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : visibleNotes.length === 0 ? (
          <View style={styles.stateWrap}>
            <View style={styles.stateCard}>
              <Ionicons
                name={activeTab === 'draft' ? 'document-text-outline' : 'logo-linkedin'}
                size={24}
                color={C.placeholder}
              />
              <Text style={styles.emptyTitle}>
                {activeTab === 'draft' ? 'No drafts yet' : 'No posted notes'}
              </Text>
              <Text style={styles.emptyBody}>
                {activeTab === 'draft'
                  ? 'Tap New to start writing or speaking a draft.'
                  : 'Notes published to LinkedIn appear here.'}
              </Text>
              {activeTab === 'draft' ? (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={onNewNote}
                  accessibilityRole="button"
                  style={styles.emptyActionBtn}
                >
                  <Ionicons name="add" size={16} color={C.surface} />
                  <Text style={styles.emptyActionText}>New Draft</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : (
          <FlatList
            data={visibleNotes}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: Math.max(24, bottomInset + 16) },
            ]}
            renderItem={({ item }) => {
              const isSelected = item.id === selectedNoteId;
              const titleText = item.title?.trim() || 'Untitled note';
              const hasTitle = Boolean(item.title?.trim());
              const preview = (item.content ?? item.original_transcript ?? '').trim();
              const words = countWords(item.content ?? item.original_transcript);
              const updatedLabel = formatUpdatedAt(item.updated_at);

              return (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => onSelectNote(item)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={[styles.noteCard, isSelected && styles.noteCardSelected]}
                >
                  <View style={styles.rowTop}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        !hasTitle && styles.rowTitleUntitled,
                        isSelected && styles.rowTitleSelected,
                      ]}
                    >
                      {titleText}
                    </Text>
                    <View style={styles.rowRight}>
                      {isSelected ? <View style={styles.activeDot} /> : null}
                      <Ionicons name="chevron-forward" size={16} color={C.placeholder} />
                    </View>
                  </View>

                  <Text numberOfLines={2} style={styles.rowPreview}>
                    {preview || 'Empty note'}
                  </Text>

                  <View style={styles.rowFooter}>
                    <View style={styles.rowMeta}>
                      <Text style={styles.rowMetaText}>{updatedLabel}</Text>
                      <Text style={styles.rowMetaSep}>·</Text>
                      <Text style={styles.rowMetaText}>
                        {words} {words === 1 ? 'word' : 'words'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onDeleteNote(item);
                      }}
                      disabled={deletingNoteId === item.id}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${titleText}`}
                      style={styles.deleteBtn}
                    >
                      {deletingNoteId === item.id ? (
                        <ActivityIndicator size="small" color={C.error} />
                      ) : (
                        <Ionicons name="trash-outline" size={16} color={C.muted} />
                      )}
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  heading: {
    fontSize: 18,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.3,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: 999,
    backgroundColor: C.iceTint,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  newBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.cobaltInk,
  },
  tabSection: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
    backgroundColor: C.surface,
  },
  tabTrack: {
    flexDirection: 'row',
    backgroundColor: C.tabTrack,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  tabActive: {
    backgroundColor: C.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.rule,
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: C.muted,
  },
  tabLabelActive: {
    color: C.ink,
  },
  tabCount: {
    fontSize: 12,
    fontWeight: '600',
    color: C.placeholder,
    fontVariant: ['tabular-nums'],
  },
  tabCountActive: {
    color: C.cobaltInk,
  },
  listSurface: {
    flex: 1,
    backgroundColor: C.surfaceSubtle,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    gap: 10,
  },
  noteCard: {
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.rule,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
  },
  noteCardSelected: {
    backgroundColor: C.iceTint,
    borderColor: '#93C5FD',
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: C.ink,
  },
  rowTitleUntitled: {
    color: C.muted,
    fontWeight: '500',
  },
  rowTitleSelected: {
    color: C.cobaltInk,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.blueAccent,
  },
  rowPreview: {
    fontSize: 14,
    lineHeight: 20,
    color: C.muted,
  },
  rowFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMetaText: {
    fontSize: 12,
    color: C.placeholder,
    fontVariant: ['tabular-nums'],
  },
  rowMetaSep: {
    fontSize: 12,
    color: C.placeholder,
  },
  skeletonList: {
    paddingHorizontal: 20,
    paddingTop: 14,
    gap: 10,
  },
  skeletonCard: {
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.rule,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 8,
  },
  skeletonLine: {
    borderRadius: 4,
    backgroundColor: C.tabTrack,
  },
  stateWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  stateCard: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.rule,
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: C.ink,
    marginTop: 4,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: C.error,
    marginTop: 4,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
    color: C.muted,
    textAlign: 'center',
  },
  emptyActionBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    minHeight: 44,
    borderRadius: 999,
    backgroundColor: C.blueAccent,
  },
  emptyActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.surface,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.rule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
});
