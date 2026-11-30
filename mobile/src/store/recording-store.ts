import { create } from 'zustand';

import type { RecordingStore } from '@/types/recording';

export const useRecordingStore = create<RecordingStore>((set) => ({
  status: 'idle',
  error: null,
  setStatus: (status) => set({ status }),
  setError: (error) => set({ error }),
  reset: () => set({ status: 'idle', error: null }),
}));
