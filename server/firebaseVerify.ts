import crypto from 'node:crypto';
import { APP_CONFIG } from './config.ts';
import { isValidEmail } from './security.ts';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  provider: string;
}

export interface FirebaseVerifyResult {
  ok: boolean;
  identity?: VerifiedFirebaseIdentity;
  status?: number;
  error?: string;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed)) return 3600;
  return Math.max(60, Math.min(86400, parsed));
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string> | null> {
  if (!forceRefresh && certCache && certCache.expiresAtMs > Date.now()) {
    return certCache.certs;
  }

  try {
    const res = await fetch(FIREBASE_CERTS_URL, {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return certCache?.certs ?? null;

    const certs = (await res.json()) as Record<string, unknown>;
    const validCerts: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(certs)) {
      if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
        validCerts[kid] = pem;
      }
    }
    if (Object.keys(validCerts).length === 0) return null;

    const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
    certCache = {
      certs: validCerts,
      expiresAtMs: Date.now() + maxAgeSec * 1000,
    };
    return validCerts;
  } catch {
    return certCache?.certs ?? null;
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function verifyFirebaseGoogleIdToken(idToken: string): Promise<FirebaseVerifyResult> {
  const projectId = APP_CONFIG.firebaseProjectId;
  if (!projectId) {
    return {
      ok: false,
      status: 503,
      error: 'Google sign-in verification is not configured on the server.',
    };
  }

  const token = idToken.trim();
  if (!token || token.length > 8192 || /\s/.test(token)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Google sign-in token.',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Malformed Google sign-in token.' };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) {
    return { ok: false, status: 401, error: 'Unable to parse Google sign-in token.' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, error: 'Unsupported Google sign-in token algorithm.' };
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs?.[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs?.[header.kid];
  }
  if (!certPem) {
    return {
      ok: false,
      status: certs ? 401 : 503,
      error: certs
        ? 'Could not match Google sign-in certificate. Please sign in again.'
        : 'Unable to reach Google verification service. Please try again.',
    };
  }

  let signatureValid = false;
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`, 'utf8');
    verifier.end();
    signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return { ok: false, status: 401, error: 'Invalid Google sign-in signature.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';

  if (payload.aud !== projectId) {
    return { ok: false, status: 401, error: 'Google token audience mismatch.' };
  }
  if (payload.iss !== expectedIssuer) {
    return { ok: false, status: 401, error: 'Google token issuer mismatch.' };
  }
  if (!sub || sub.length > 128) {
    return { ok: false, status: 401, error: 'Google token subject is missing.' };
  }
  if (!Number.isFinite(exp) || exp <= nowSec - 60) {
    return { ok: false, status: 401, error: 'Google sign-in token expired. Please try again.' };
  }
  if (!Number.isFinite(iat) || iat > nowSec + 60) {
    return { ok: false, status: 401, error: 'Google sign-in token issued-at timestamp is invalid.' };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  if (!isValidEmail(email) || !emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'A verified Google email address is required to sign in.',
    };
  }

  const firebaseClaim =
    typeof payload.firebase === 'object' && payload.firebase !== null
      ? (payload.firebase as Record<string, unknown>)
      : {};
  const provider =
    typeof firebaseClaim.sign_in_provider === 'string' ? firebaseClaim.sign_in_provider : '';

  if (provider !== 'google.com') {
    return {
      ok: false,
      status: 403,
      error: 'Please sign in using a verified Google / Gmail account.',
    };
  }

  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 120) : email;

  return {
    ok: true,
    identity: {
      uid: sub,
      email,
      name,
      emailVerified,
      provider,
    },
  };
}
