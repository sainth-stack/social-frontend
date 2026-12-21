import { getSession, loadSession, setSession } from '@/lib/session';

const DEFAULT_TIMEOUT_MS = 20_000;

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
export const isApiConfigured = API_URL.length > 0;

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null = null) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | boolean | null | undefined>;
  auth?: boolean;
  timeoutMs?: number;
}

function errorDetail(status: number, payload: unknown): { message: string; code: string | null } {
  const detail = (payload as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return { message: detail, code: null };
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const { message, code } = detail as { message?: unknown; code?: unknown };
    if (typeof message === 'string') return { message, code: typeof code === 'string' ? code : null };
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: string; loc?: unknown[] };
    const field = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : null;
    if (first.msg) return { message: field && typeof field === 'string' ? `${field}: ${first.msg}` : first.msg, code: null };
  }
  if (status === 429) return { message: 'Too many requests. Please wait a little and try again.', code: 'rate_limited' };
  if (status >= 500) return { message: 'The Dayflow AI service is having trouble. Please try again shortly.', code: null };
  return { message: `Request failed (${status}).`, code: null };
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!isApiConfigured) throw new ApiError('This build is missing its server address (EXPO_PUBLIC_API_URL).', 0);
  const { method = 'GET', body, form, query, auth = true, timeoutMs = DEFAULT_TIMEOUT_MS } = options;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let token: string | null = null;
  if (auth) {
    token = (getSession() ?? (await loadSession()))?.token ?? null;
    if (!token) throw new ApiError('Please sign in again.', 401);
    headers.Authorization = `Bearer ${token}`;
  }

  const search = Object.entries(query ?? {})
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  const url = `${API_URL}${path}${search ? `?${search}` : ''}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    throw new ApiError(
      aborted ? 'The server took too long to respond. Check your connection and try again.' : 'You appear to be offline. Check your connection and try again.',
      0,
      aborted ? 'timeout' : 'offline',
    );
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    // Only drop the session the request was made with; a newer sign-in may have replaced it meanwhile.
    if (response.status === 401 && auth && getSession()?.token === token) await setSession(null);
    const { message, code } = errorDetail(response.status, payload);
    throw new ApiError(message, response.status, code);
  }
  return payload as T;
}
