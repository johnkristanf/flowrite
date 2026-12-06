import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getSupabaseAccessToken } from '@/lib/auth';
import {
  notesApi,
  type NoteChatRequest,
  type NoteCreateRequest,
  type NoteResponse,
  type NoteUpdateRequest,
} from '@/lib/api/notes';

export const NOTES_QUERY_KEY = ['notes'] as const;

async function requireAccessToken(): Promise<string> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in before accessing notes');
  return token;
}

export function useNotes(userId?: string | null) {
  return useQuery({
    queryKey: [...NOTES_QUERY_KEY, userId ?? 'anon'],
    queryFn: async () => notesApi.list(await requireAccessToken()),
    enabled: Boolean(userId),
  });
}

export function useCreateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: NoteCreateRequest) =>
      notesApi.create(payload, await requireAccessToken()),
    onSuccess: (created) => {
      queryClient.setQueriesData<NoteResponse[]>(
        { queryKey: NOTES_QUERY_KEY },
        (prev) => (prev ? [created, ...prev.filter((n) => n.id !== created.id)] : [created]),
      );
      void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });
    },
  });
}

export function useUpdateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      noteId,
      payload,
    }: {
      noteId: string;
      payload: NoteUpdateRequest;
    }) => notesApi.update(noteId, payload, await requireAccessToken()),
    onSuccess: (updated) => {
      queryClient.setQueriesData<NoteResponse[]>(
        { queryKey: NOTES_QUERY_KEY },
        (prev) => prev?.map((n) => (n.id === updated.id ? updated : n)),
      );
      void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });
    },
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) => notesApi.delete(noteId, await requireAccessToken()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });
    },
  });
}

export function useChatOnNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      noteId,
      payload,
    }: {
      noteId: string;
      payload: NoteChatRequest;
    }) => notesApi.chat(noteId, payload, await requireAccessToken()),
    onSuccess: (data) => {
      queryClient.setQueriesData<NoteResponse[]>(
        { queryKey: NOTES_QUERY_KEY },
        (prev) =>
          prev?.map((note) =>
            note.id === data.note_id ? { ...note, chat_history: data.chat_history } : note,
          ),
      );
      void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });
    },
  });
}
