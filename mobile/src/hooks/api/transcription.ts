import { useMutation } from '@tanstack/react-query';

import { transcriptionApi } from '@/lib/api/transcription';

export function useTranscribeAudio() {
  return useMutation({
    mutationFn: (audioUri: string) => transcriptionApi.transcribe(audioUri),
  });
}
