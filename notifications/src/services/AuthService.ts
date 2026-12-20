import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { apiRequest } from '@/lib/api';
import { getSession, setSession, type Session } from '@/lib/session';
import { cancelAllTaskNotifications } from '@/services/NotificationManager';

WebBrowser.maybeCompleteAuthSession();

export const GOOGLE_REDIRECT_URI = 'dayflow://google-auth';
const VERIFIER_KEY = 'dayflow.google-verifier';

interface AuthSessionResponse {
  access_token: string;
  user: { id: string; email: string; full_name: string | null };
}

interface MeResponse {
  user: AuthSessionResponse['user'];
}

const pendingCodeExchanges = new Map<string, Promise<void>>();
let pendingVerifier: string | null = null;

function toSession(response: AuthSessionResponse): Session {
  return {
    token: response.access_token,
    user: { id: String(response.user.id), email: response.user.email, fullName: response.user.full_name ?? null },
  };
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function base64UrlEncode(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const chunk = (bytes[index] << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    const remaining = bytes.length - index;
    output += BASE64URL[(chunk >> 18) & 63] + BASE64URL[(chunk >> 12) & 63];
    if (remaining > 1) output += BASE64URL[(chunk >> 6) & 63];
    if (remaining > 2) output += BASE64URL[chunk & 63];
  }
  return output;
}

async function codeChallenge(verifier: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function rememberVerifier(verifier: string | null): Promise<void> {
  pendingVerifier = verifier;
  if (Platform.OS === 'web') return;
  if (verifier) await SecureStore.setItemAsync(VERIFIER_KEY, verifier);
  else await SecureStore.deleteItemAsync(VERIFIER_KEY).catch(() => undefined);
}

async function storedVerifier(): Promise<string | null> {
  if (pendingVerifier) return pendingVerifier;
  if (Platform.OS === 'web') return null;
  return SecureStore.getItemAsync(VERIFIER_KEY).catch(() => null);
}

export function isAuthRedirectUrl(url: string): boolean {
  return url.includes('google-auth');
}

function readParams(url: string): Record<string, string> {
  const result: Record<string, string> = {};
  const queryStart = url.indexOf('?');
  if (queryStart < 0) return result;
  for (const part of url.slice(queryStart + 1).split(/[&#]/)) {
    if (!part) continue;
    const [rawKey, ...rest] = part.split('=');
    try {
      result[decodeURIComponent(rawKey)] = decodeURIComponent(rest.join('=').replace(/\+/g, ' '));
    } catch {
      // Ignore malformed parameters.
    }
  }
  return result;
}

// Android delivers the redirect both to the auth session and to the router; each code can be redeemed only once.
export function completeGoogleRedirect(url: string): Promise<void> {
  const params = readParams(url);
  if (params.error) return Promise.reject(new Error(params.error));
  const code = params.code;
  if (!code) return Promise.reject(new Error('Google sign-in did not return a code.'));

  const pending = pendingCodeExchanges.get(code);
  if (pending) return pending;
  const exchange = (async () => {
    const verifier = await storedVerifier();
    if (!verifier) throw new Error('This sign-in link has expired. Please try again.');
    const response = await apiRequest<AuthSessionResponse>('/auth/google/exchange', {
      method: 'POST',
      auth: false,
      body: { code, code_verifier: verifier },
    });
    await rememberVerifier(null);
    await setSession(toSession(response));
  })();
  pendingCodeExchanges.set(code, exchange);
  return exchange;
}

export async function signInWithGoogle(): Promise<void> {
  const verifier = base64UrlEncode(Crypto.getRandomBytes(32));
  await rememberVerifier(verifier);
  const { url } = await apiRequest<{ url: string }>('/auth/google/url', {
    auth: false,
    query: { client: 'dayflow', code_challenge: await codeChallenge(verifier) },
  });

  const result = await WebBrowser.openAuthSessionAsync(url, GOOGLE_REDIRECT_URI);
  if (result.type === 'success' && result.url) {
    await completeGoogleRedirect(result.url);
    return;
  }
  await Promise.allSettled(pendingCodeExchanges.values());
  if (getSession()) return;
  throw new Error('Google sign-in was cancelled.');
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const response = await apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    auth: false,
    body: { email: email.trim(), password },
  });
  await setSession(toSession(response));
}

export async function signUpWithEmail(email: string, password: string, fullName?: string): Promise<void> {
  const response = await apiRequest<AuthSessionResponse>('/auth/register', {
    method: 'POST',
    auth: false,
    body: { email: email.trim(), password, full_name: fullName?.trim() || undefined },
  });
  await setSession(toSession(response));
}

export async function requestPasswordReset(email: string): Promise<void> {
  await apiRequest('/auth/forgot-password', { method: 'POST', auth: false, body: { email: email.trim() } });
}

export async function refreshProfile(): Promise<void> {
  const session = getSession();
  if (!session) return;
  const me = await apiRequest<MeResponse>('/auth/me');
  const latest = getSession();
  if (latest?.token !== session.token) return;
  await setSession({ ...latest, user: toSession({ access_token: latest.token, user: me.user }).user });
}

export async function signOut(): Promise<void> {
  await cancelAllTaskNotifications().catch(() => undefined);
  await setSession(null);
}
