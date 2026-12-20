import { completeGoogleRedirect, isAuthRedirectUrl } from '@/services/AuthService';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (isAuthRedirectUrl(path)) {
      completeGoogleRedirect(path).catch((error) => {
        console.warn('Google sign-in redirect failed', error);
      });
      return '/';
    }
  } catch (error) {
    console.warn('Could not handle incoming link', error);
  }
  return path;
}
