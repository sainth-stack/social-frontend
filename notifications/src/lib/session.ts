import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string | null;
}

export interface Session {
  token: string;
  user: SessionUser;
}

const SESSION_KEY = 'dayflow.session';

type Listener = (session: Session | null) => void;

let current: Session | null = null;
let loaded: Promise<Session | null> | null = null;
const listeners = new Set<Listener>();

const storage = Platform.OS === 'web'
  ? {
      get: () => (typeof window === 'undefined' ? Promise.resolve(null) : AsyncStorage.getItem(SESSION_KEY)),
      set: (value: string) => AsyncStorage.setItem(SESSION_KEY, value),
      remove: () => AsyncStorage.removeItem(SESSION_KEY),
    }
  : {
      get: () => SecureStore.getItemAsync(SESSION_KEY),
      set: (value: string) => SecureStore.setItemAsync(SESSION_KEY, value),
      remove: () => SecureStore.deleteItemAsync(SESSION_KEY),
    };

function parse(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Session;
    return value?.token && value.user?.id ? value : null;
  } catch {
    return null;
  }
}

export function loadSession(): Promise<Session | null> {
  if (!loaded) {
    loaded = storage.get().then(parse).catch(() => null).then((session) => {
      current = session;
      return session;
    });
  }
  return loaded;
}

export function getSession(): Session | null {
  return current;
}

export async function setSession(session: Session | null): Promise<void> {
  current = session;
  loaded = Promise.resolve(session);
  if (session) await storage.set(JSON.stringify(session));
  else await storage.remove();
  listeners.forEach((listener) => listener(session));
}

export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
