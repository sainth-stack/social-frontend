"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { authApi } from "@/api/endpoints/auth.api";
import { GoogleButton, OrDivider } from "@/components/auth/SparkAuthLayout";
import { startGoogleAuth } from "@/lib/auth/googleAuth";

type Props = {
  mode: "login" | "register";
  disabled?: boolean;
};

export default function GoogleSignInBlock({ mode, disabled }: Props) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void authApi
      .getGoogleAuthStatus()
      .then(({ enabled: on }) => {
        if (!cancelled) setEnabled(on);
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;

  const label = mode === "login" ? "Continue with Google" : "Sign up with Google";

  return (
    <>
      <GoogleButton
        disabled={disabled || loading}
        label={loading ? "Redirecting…" : label}
        onClick={() => {
          if (disabled || loading) return;
          setLoading(true);
          void startGoogleAuth().finally(() => setLoading(false));
        }}
      />
      {loading ? (
        <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground" aria-live="polite">
          <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
          Opening Google sign-in…
        </p>
      ) : null}
      <OrDivider />
    </>
  );
}