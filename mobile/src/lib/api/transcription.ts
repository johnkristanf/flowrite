import { Platform } from 'react-native';

import { getBaseUrl } from './client';

const UPLOAD_TIMEOUT_MS = 90_000;

export type TranscribeResponse = {
  transcript: string | null;
  raw_transcript: string | null;
};

export class TranscriptionApiService {
  async transcribe(audioUri: string): Promise<TranscribeResponse> {
    const form = new FormData();

    if (Platform.OS === 'web') {
      const blob = await (await fetch(audioUri)).blob();
      form.append('audio', blob, 'capture.webm');
    } else {
      const ext = audioUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'm4a';
      const type = ext === 'webm' ? 'audio/webm' : ext === 'wav' ? 'audio/wav' : 'audio/mp4';
      // React Native FormData file parts require XHR; Expo fetch rejects them.
      form.append('audio', { uri: audioUri, name: `capture.${ext}`, type } as unknown as Blob);
    }

    return new Promise<TranscribeResponse>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${getBaseUrl()}/api/v1/transcribe`);
      xhr.timeout = UPLOAD_TIMEOUT_MS;
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as TranscribeResponse);
          } catch {
            reject(new Error('Invalid server response'));
          }
          return;
        }
        let detail = `HTTP ${xhr.status}`;
        try {
          const body = JSON.parse(xhr.responseText) as { detail?: string };
          if (body.detail) detail = `HTTP ${xhr.status}: ${body.detail}`;
        } catch {
          // Keep the HTTP status when the server does not return JSON.
        }
        reject(new Error(`Transcription failed — ${detail}`));
      };
      xhr.onerror = () => reject(new Error('Network request failed'));
      xhr.ontimeout = () => reject(new Error('Transcription timed out'));
      xhr.send(form);
    });
  }
}

export const transcriptionApi = new TranscriptionApiService();
