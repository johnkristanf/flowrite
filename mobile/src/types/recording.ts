export type RecordingStatus = 'idle' | 'recording' | 'transcribing' | 'done' | 'error';

export type RecordingStore = {
  status: RecordingStatus;
  error: string | null;
  setStatus: (s: RecordingStatus) => void;
  setError: (e: string | null) => void;
  reset: () => void;
};
