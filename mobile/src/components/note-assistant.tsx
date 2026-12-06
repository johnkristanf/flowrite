import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useCallback, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import type { ChatSuggestion, NoteChatMessage } from '@/lib/api/notes';

const C = {
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFC',
  ink: '#0F172A',
  muted: '#475569',
  placeholder: '#94A3B8',
  rule: '#E2E8F0',
  blueAccent: '#3B82F6',
  cobaltInk: '#2563EB',
  iceTint: '#EFF6FF',
  blueBorder: '#BFDBFE',
  error: '#DC2626',
  errorTint: '#FEF2F2',
  errorBorder: '#FECACA',
} as const;

const QUICK_PROMPTS = [
  { label: 'Improve this note', prompt: 'Help me improve this note.' },
  { label: 'Summarize key points', prompt: 'What are the key points in this note?' },
] as const;

type NoteAssistantProps = {
  visible: boolean;
  onToggle: () => void;
  onClose: () => void;
  messages: NoteChatMessage[];
  disabled?: boolean;
  isSending: boolean;
  applyingMessageId: string | null;
  errorMessage: string | null;
  onSendMessage: (message: string) => Promise<boolean>;
  onApplySuggestion: (messageId: string, suggestion: ChatSuggestion) => Promise<void>;
  onRevertSuggestion: (messageId: string) => Promise<void>;
};

export function NoteAssistant({
  visible,
  onToggle,
  onClose,
  messages,
  disabled = false,
  isSending,
  applyingMessageId,
  errorMessage,
  onSendMessage,
  onApplySuggestion,
  onRevertSuggestion,
}: NoteAssistantProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [draft, setDraft] = useState('');
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const popoverWidth = Math.min(Math.max(windowWidth - 40, 260), 356);
  const popoverMaxHeight = Math.min(Math.max(windowHeight * 0.48, 280), 400);

  const submitPrompt = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || isSending || disabled) return;
      setPendingUserText(trimmed);
      setDraft('');
      const ok = await onSendMessage(trimmed);
      setPendingUserText(null);
      if (!ok) {
        setDraft(trimmed);
      }
    },
    [disabled, isSending, onSendMessage],
  );

  const handleKeyPress = useCallback<NonNullable<ComponentProps<typeof TextInput>['onKeyPress']>>(
    (e) => {
      if (Platform.OS !== 'web') return;
      const nativeEvent = e.nativeEvent as typeof e.nativeEvent & { shiftKey?: boolean };
      if (nativeEvent.key === 'Enter' && !nativeEvent.shiftKey) {
        e.preventDefault?.();
        void submitPrompt(draft);
      }
    },
    [draft, submitPrompt],
  );

  const canSend = draft.trim().length > 0 && !isSending && !disabled;

  return (
    <View style={styles.root} pointerEvents="box-none">
      {visible ? (
        <View style={styles.tooltipAnchor}>
          <View
            style={[styles.tooltipCard, { width: popoverWidth, maxHeight: popoverMaxHeight }]}
            accessibilityViewIsModal={false}
          >
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerTitleRow}>
                <MaterialCommunityIcons name="robot-outline" size={17} color={C.cobaltInk} />
                <Text style={styles.headerTitle}>Assistant</Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onClose}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close assistant"
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={18} color={C.muted} />
              </TouchableOpacity>
            </View>

            {/* Messages */}
            <ScrollView
              ref={scrollRef}
              style={styles.messagesScroll}
              contentContainerStyle={styles.messagesContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            >
              {messages.length === 0 && !pendingUserText ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyPrompt}>
                    Ask a question or improve this note. I will clarify your goal before editing.
                  </Text>
                  <View style={styles.quickChips}>
                    {QUICK_PROMPTS.map((item) => (
                      <TouchableOpacity
                        key={item.label}
                        activeOpacity={0.75}
                        disabled={isSending || disabled}
                        onPress={() => void submitPrompt(item.prompt)}
                        accessibilityRole="button"
                        style={styles.quickChip}
                      >
                        <Text style={styles.quickChipText}>{item.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : (
                <>
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const isApplying = applyingMessageId === msg.id;

                    return (
                      <View
                        key={msg.id}
                        style={[
                          styles.messageRow,
                          isUser ? styles.messageRowUser : styles.messageRowAssistant,
                        ]}
                      >
                        <View
                          style={[
                            styles.bubble,
                            isUser ? styles.bubbleUser : styles.bubbleAssistant,
                          ]}
                        >
                          <Text style={styles.bubbleText}>{msg.content}</Text>

                          {msg.suggestion ? (
                            <View style={styles.suggestionCard}>
                              {msg.suggestion.title ? (
                                <Text numberOfLines={2} style={styles.suggestionTitle}>
                                  {msg.suggestion.title}
                                </Text>
                              ) : null}
                              <Text numberOfLines={5} style={styles.suggestionBody}>
                                {msg.suggestion.content}
                              </Text>

                              <View style={styles.suggestionActions}>
                                {msg.applied ? (
                                  <View style={styles.appliedRow}>
                                    <View style={styles.appliedPill}>
                                      <Ionicons name="checkmark" size={13} color={C.cobaltInk} />
                                      <Text style={styles.appliedText}>Applied</Text>
                                    </View>
                                    {msg.previous_note ? (
                                      <TouchableOpacity
                                        activeOpacity={0.75}
                                        disabled={Boolean(applyingMessageId) || disabled}
                                        onPress={() => void onRevertSuggestion(msg.id)}
                                        hitSlop={6}
                                        accessibilityRole="button"
                                        accessibilityLabel="Revert to previous note"
                                        style={[
                                          styles.revertBtn,
                                          (Boolean(applyingMessageId) || disabled) &&
                                            styles.applyBtnDisabled,
                                        ]}
                                      >
                                        {isApplying ? (
                                          <ActivityIndicator size="small" color={C.ink} />
                                        ) : (
                                          <>
                                            <Ionicons
                                              name="arrow-undo-outline"
                                              size={13}
                                              color={C.ink}
                                            />
                                            <Text style={styles.revertBtnText}>Revert</Text>
                                          </>
                                        )}
                                      </TouchableOpacity>
                                    ) : null}
                                  </View>
                                ) : (
                                  <TouchableOpacity
                                    activeOpacity={0.75}
                                    disabled={Boolean(applyingMessageId) || disabled}
                                    onPress={() =>
                                      void onApplySuggestion(msg.id, msg.suggestion!)
                                    }
                                    hitSlop={6}
                                    accessibilityRole="button"
                                    accessibilityLabel="Apply suggested note update"
                                    style={[
                                      styles.applyBtn,
                                      (Boolean(applyingMessageId) || disabled) &&
                                        styles.applyBtnDisabled,
                                    ]}
                                  >
                                    {isApplying ? (
                                      <ActivityIndicator size="small" color={C.surface} />
                                    ) : (
                                      <Text style={styles.applyBtnText}>Apply to note</Text>
                                    )}
                                  </TouchableOpacity>
                                )}
                              </View>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}

                  {pendingUserText ? (
                    <View style={[styles.messageRow, styles.messageRowUser]}>
                      <View style={[styles.bubble, styles.bubbleUser]}>
                        <Text style={styles.bubbleText}>{pendingUserText}</Text>
                      </View>
                    </View>
                  ) : null}

                  {isSending ? (
                    <View style={[styles.messageRow, styles.messageRowAssistant]}>
                      <View style={[styles.bubble, styles.bubbleAssistant, styles.thinkingBubble]}>
                        <ActivityIndicator size="small" color={C.cobaltInk} />
                        <Text style={styles.thinkingText}>Thinking...</Text>
                      </View>
                    </View>
                  ) : null}
                </>
              )}
            </ScrollView>

            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Composer */}
            <View style={styles.composer}>
              <TextInput
                style={styles.input}
                value={draft}
                onChangeText={setDraft}
                onKeyPress={handleKeyPress}
                placeholder="Ask or improve note..."
                placeholderTextColor={C.placeholder}
                selectionColor={C.blueAccent}
                cursorColor={C.blueAccent}
                multiline
                maxLength={4000}
                editable={!isSending && !disabled}
                accessibilityLabel="Message writing assistant"
              />
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => void submitPrompt(draft)}
                disabled={!canSend}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
              >
                <Ionicons
                  name="arrow-up"
                  size={17}
                  color={canSend ? C.surface : C.placeholder}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* Downward tooltip caret pointing to the floating icon */}
          <View style={styles.caretWrap} pointerEvents="none">
            <View style={styles.caret} />
          </View>
        </View>
      ) : null}

      {/* Floating trigger icon */}
      <Pressable
        onPress={onToggle}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ expanded: visible }}
        accessibilityLabel={visible ? 'Close writing assistant' : 'Open writing assistant'}
        style={({ pressed }) => [
          styles.fabWrap,
          disabled && styles.fabDisabled,
          pressed && styles.fabPressed,
        ]}
      >
        <View style={[styles.fab, visible && styles.fabActive]}>
          {visible ? (
            <Ionicons name="close" size={24} color={C.surface} />
          ) : (
            <MaterialCommunityIcons name="robot-outline" size={28} color={C.surface} />
          )}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    right: 20,
    bottom: 16,
    alignItems: 'flex-end',
    zIndex: 20,
  },
  tooltipAnchor: {
    alignItems: 'flex-end',
    marginBottom: 10,
  },
  tooltipCard: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.rule,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 8,
  },
  caretWrap: {
    marginRight: 22,
    marginTop: -6,
    width: 14,
    height: 8,
    overflow: 'hidden',
    alignItems: 'center',
  },
  caret: {
    width: 10,
    height: 10,
    marginTop: -5,
    backgroundColor: C.surface,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: C.rule,
    transform: [{ rotate: '45deg' }],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.rule,
    backgroundColor: C.surface,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesScroll: {
    flexGrow: 0,
    flexShrink: 1,
    backgroundColor: C.surface,
  },
  messagesContent: {
    padding: 12,
    gap: 10,
  },
  emptyState: {
    gap: 10,
    paddingVertical: 4,
  },
  emptyPrompt: {
    fontSize: 13,
    lineHeight: 19,
    color: C.muted,
  },
  quickChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.blueBorder,
    backgroundColor: C.iceTint,
    justifyContent: 'center',
  },
  quickChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.cobaltInk,
  },
  messageRow: {
    flexDirection: 'row',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  bubbleUser: {
    backgroundColor: C.iceTint,
    borderWidth: 1,
    borderColor: C.blueBorder,
  },
  bubbleAssistant: {
    backgroundColor: C.surfaceSubtle,
    borderWidth: 1,
    borderColor: C.rule,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
    color: C.ink,
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  thinkingText: {
    fontSize: 13,
    color: C.muted,
  },
  suggestionCard: {
    backgroundColor: C.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.rule,
    padding: 10,
    gap: 6,
  },
  suggestionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: C.ink,
  },
  suggestionBody: {
    fontSize: 13,
    lineHeight: 18,
    color: C.muted,
  },
  suggestionActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 2,
  },
  applyBtn: {
    backgroundColor: C.blueAccent,
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnDisabled: {
    opacity: 0.5,
  },
  applyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.surface,
  },
  appliedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  appliedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: C.iceTint,
  },
  appliedText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.cobaltInk,
  },
  revertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 30,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.rule,
    backgroundColor: C.surface,
  },
  revertBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.ink,
  },
  errorBanner: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: C.errorTint,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.errorBorder,
  },
  errorText: {
    fontSize: 12,
    color: C.error,
    fontWeight: '500',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.rule,
    backgroundColor: C.surface,
  },
  input: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: C.ink,
    maxHeight: 88,
    paddingTop: 6,
    paddingBottom: 6,
  },
  sendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: C.rule,
  },
  fabWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 5,
  },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    overflow: 'hidden',
    backgroundColor: C.blueAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabActive: {
    backgroundColor: C.cobaltInk,
  },
  fabDisabled: {
    opacity: 0.45,
  },
  fabPressed: {
    transform: [{ scale: 0.96 }],
  },
});
