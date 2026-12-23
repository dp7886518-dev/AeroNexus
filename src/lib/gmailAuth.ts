import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Least-privilege Gmail scope: send login OTP emails only
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const identityProvider = new GoogleAuthProvider();
identityProvider.setCustomParameters({ prompt: 'select_account' });

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Access token cached strictly in JS memory (never written to localStorage or sessionStorage)
let isSigningIn = false;
let cachedGmailAccessToken: string | null = null;
let cachedGmailUser: User | null = null;

export function initGmailAuth(
  onConnected?: (user: User, token: string) => void,
  onDisconnected?: () => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedGmailAccessToken) {
        cachedGmailUser = user;
        onConnected?.(user, cachedGmailAccessToken);
      } else if (!isSigningIn) {
        cachedGmailAccessToken = null;
        cachedGmailUser = null;
        onDisconnected?.();
      }
    } else {
      cachedGmailAccessToken = null;
      cachedGmailUser = null;
      onDisconnected?.();
    }
  });
}

export async function signInWithGoogleIdentity(): Promise<{ user: User; idToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, identityProvider);
    const idToken = await result.user.getIdToken(true);
    if (!idToken) {
      throw new Error('Could not obtain a verified Google sign-in token.');
    }
    return { user: result.user, idToken };
  } finally {
    isSigningIn = false;
  }
}

export async function connectGmailAccount(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail send authorization from Google.');
    }
    cachedGmailAccessToken = credential.accessToken;
    cachedGmailUser = result.user;
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function getConnectedGmailEmail(): string | null {
  return cachedGmailUser?.email ?? null;
}

export function clearGmailToken(): void {
  cachedGmailAccessToken = null;
}

export async function disconnectGmailAccount(): Promise<void> {
  cachedGmailAccessToken = null;
  cachedGmailUser = null;
  await auth.signOut().catch(() => {
    // Ignore sign-out errors during cleanup
  });
}

export function describeGmailAuthError(
  err: unknown,
  mode: 'signin' | 'gmail_send' = 'gmail_send'
): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized in Firebase Authentication (project: ${firebaseConfig.projectId}). Add "${host}" (without https://) under Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Google sign-in is disabled in Firebase Authentication. Enable Google under Firebase Console → Authentication → Sign-in method.';
    case 'auth/popup-blocked':
      return 'Google sign-in pop-up was blocked by the browser. Allow pop-ups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return mode === 'signin'
        ? 'Google sign-in was cancelled before completing verification.'
        : 'Google sign-in was cancelled before granting Gmail send permission.';
    default:
      if (err instanceof Error && err.message.trim()) {
        return err.message;
      }
      return mode === 'signin'
        ? 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.'
        : 'Google sign-in was cancelled or blocked. Allow pop-ups and grant Gmail send permission to continue.';
  }
}

