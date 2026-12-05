export function getBaseUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!url) throw new Error('EXPO_PUBLIC_API_URL is not set');
  return url;
}

export function authorizationHeader(token: string): string {
  return ['Bearer', token].join(' ');
}

export async function getApiError(res: Response, prefix: string): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { detail?: string };
    if (body.detail) detail = `HTTP ${res.status}: ${body.detail}`;
  } catch {
    // Keep the HTTP status when the server does not return JSON.
  }
  return `${prefix} — ${detail}`;
}
