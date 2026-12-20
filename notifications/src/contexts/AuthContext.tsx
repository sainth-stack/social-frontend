import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { isApiConfigured } from '@/lib/api';
import { loadSession, onSessionChange, type Session, type SessionUser } from '@/lib/session';
import {
  refreshProfile,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOut as signOutRequest,
  signUpWithEmail,
} from '@/services/AuthService';

interface AuthContextValue {
  ready: boolean;
  configured: boolean;
  session: Session | null;
  user: SessionUser | null;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, fullName?: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onSessionChange((next) => {
      if (!cancelled) setSession(next);
    });
    void loadSession().then((stored) => {
      if (cancelled) return;
      setSession(stored);
      setReady(true);
      // Validates the stored token; a 401 signs the user out, offline keeps the local session.
      if (stored) void refreshProfile().catch(() => undefined);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      configured: isApiConfigured,
      session,
      user: session?.user ?? null,
      signInGoogle: signInWithGoogle,
      signInEmail: signInWithEmail,
      signUpEmail: signUpWithEmail,
      resetPassword: requestPasswordReset,
      signOut: signOutRequest,
    }),
    [ready, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
