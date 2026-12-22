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
