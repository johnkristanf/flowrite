import { authorizationHeader, getApiError, getBaseUrl } from './client';

export type NoteStatus = 'draft' | 'published' | 'archived';

export type ChatSuggestion = {
  title: string | null;
  content: string;
};

export type ChatNoteSnapshot = {
  title: string | null;
  content: string | null;
};

export type NoteChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestion: ChatSuggestion | null;
  applied: boolean;
  previous_note?: ChatNoteSnapshot | null;
  created_at: string;
};

export type NoteChatRequest = {
  message: string;
  current_title?: string | null;
  current_content?: string | null;
};

export type NoteChatResponse = {
  note_id: string;
  reply: NoteChatMessage;
  chat_history: NoteChatMessage[];
};

export type NoteResponse = {
  id: string;
  user_id: string;
  title: string | null;
  content: string | null;
  original_transcript: string | null;
  status: NoteStatus;
  chat_history: NoteChatMessage[];
  created_at: string;
  updated_at: string;
};

export type NoteCreateRequest = {
  title?: string | null;
  content?: string | null;
  original_transcript?: string | null;
};

export type NoteUpdateRequest = {
  title?: string | null;
  content?: string | null;
  status?: NoteStatus | null;
  applied_message_id?: string | null;
  previous_note?: ChatNoteSnapshot | null;
  reverted_message_id?: string | null;
};

export class NotesApiService {
  async list(bearerToken: string): Promise<NoteResponse[]> {
    const res = await fetch(`${getBaseUrl()}/api/v1/notes`, {
      method: 'GET',
      headers: {
        Authorization: authorizationHeader(bearerToken),
      },
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Load notes failed'));
    }
    return res.json() as Promise<NoteResponse[]>;
  }

  async create(
    payload: NoteCreateRequest,
    bearerToken: string,
  ): Promise<NoteResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/notes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Save note failed'));
    }
    return res.json() as Promise<NoteResponse>;
  }

  async update(
    noteId: string,
    payload: NoteUpdateRequest,
    bearerToken: string,
  ): Promise<NoteResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/notes/${encodeURIComponent(noteId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Update note failed'));
    }
    return res.json() as Promise<NoteResponse>;
  }

  async delete(noteId: string, bearerToken: string): Promise<void> {
    const res = await fetch(`${getBaseUrl()}/api/v1/notes/${encodeURIComponent(noteId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: authorizationHeader(bearerToken),
      },
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Delete note failed'));
    }
  }

  async chat(
    noteId: string,
    payload: NoteChatRequest,
    bearerToken: string,
  ): Promise<NoteChatResponse> {
    const res = await fetch(`${getBaseUrl()}/api/v1/notes/${encodeURIComponent(noteId)}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorizationHeader(bearerToken),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await getApiError(res, 'Assistant request failed'));
    }
    return res.json() as Promise<NoteChatResponse>;
  }
}

export const notesApi = new NotesApiService();
