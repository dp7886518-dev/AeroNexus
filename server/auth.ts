import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { APP_CONFIG, isRootOwnerEmail } from './config.ts';
import { getDb } from './db.ts';
import { hashSessionToken, verifySignedSessionToken } from './security.ts';

export type UserRole = 'admin' | 'duty_manager' | 'operations_analyst';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  assignedAirportCode: string | null;
  canManageAccess: boolean;
  isRootOwner: boolean;
  isActive: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  sessionTokenHash?: string;
  sessionExpiresAt?: string;
}

interface SessionUserRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_airport_code: string | null;
  can_manage_access: number;
  is_active: number;
  expires_at: string;
  token_hash: string;
}

interface LocalUserRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_airport_code: string | null;
  can_manage_access: number;
  is_active: number;
}

let cachedAutoSecret: string | null = null;

export function getSessionSigningSecret(): string {
  if (APP_CONFIG.sessionSecret && APP_CONFIG.sessionSecret.length >= 16) {
    return APP_CONFIG.sessionSecret;
  }
  if (cachedAutoSecret) return cachedAutoSecret;

  const envFallbackSeed =
    process.env.VERCEL_PROJECT_ID ||
    process.env.VERCEL_GIT_REPO_ID ||
    process.env.APP_URL ||
    process.env.GEMINI_API_KEY ||
    '';

  // On ephemeral serverless containers (e.g. Vercel without explicit SESSION_SECRET),
  // derive a stable key from deployment env vars so 24h tokens survive cold instances.
  if (process.env.VERCEL && envFallbackSeed) {
    cachedAutoSecret = crypto
      .createHmac('sha256', envFallbackSeed)
      .update('aeronexus-session-secret-v1')
      .digest('base64url');
    return cachedAutoSecret;
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT value FROM server_meta WHERE key = ?')
    .get('session_secret') as { value: string } | undefined;

  if (existing?.value) {
    cachedAutoSecret = existing.value;
    return existing.value;
  }

  const generated = envFallbackSeed
    ? crypto
        .createHmac('sha256', envFallbackSeed)
        .update('aeronexus-session-secret-v1')
        .digest('base64url')
    : crypto.randomBytes(32).toString('base64url');

  db.prepare(`
    INSERT OR IGNORE INTO server_meta (key, value, updated_at)
    VALUES (?, ?, ?)
  `).run('session_secret', generated, new Date().toISOString());

  const persisted = db
    .prepare('SELECT value FROM server_meta WHERE key = ?')
    .get('session_secret') as { value: string } | undefined;

  cachedAutoSecret = persisted?.value || generated;
  return cachedAutoSecret;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 16) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }

  const tokenHash = hashSessionToken(rawToken);
  const db = getDb();

  const row = db.prepare(`
    SELECT
      u.id, u.email, u.full_name, u.role, u.assigned_airport_code, u.can_manage_access, u.is_active,
      s.expires_at, s.token_hash
    FROM sessions s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as SessionUserRow | undefined;

  if (row) {
    if (Date.parse(row.expires_at) <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    if (row.is_active !== 1) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
      res.status(403).json({ error: 'Account has been deactivated.' });
      return;
    }

    const isRootOwner = isRootOwnerEmail(row.email);
    req.user = {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: isRootOwner ? 'admin' : row.role,
      assignedAirportCode: row.assigned_airport_code,
      canManageAccess: isRootOwner || row.can_manage_access === 1,
      isRootOwner,
      isActive: true,
    };
    req.sessionTokenHash = row.token_hash;
    req.sessionExpiresAt = row.expires_at;
    next();
    return;
  }

  // Explicitly revoked tokens are always rejected
  const revoked = db
    .prepare('SELECT 1 FROM revoked_sessions WHERE token_hash = ?')
    .get(tokenHash);
  if (revoked) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  // Fallback for signed 24-hour tokens arriving on another serverless container
  const verified = verifySignedSessionToken(rawToken, getSessionSigningSecret());
  if (!verified) {
    res.status(401).json({ error: 'Session not found or revoked.' });
    return;
  }

  if (verified.exp <= Date.now()) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const localUser = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, can_manage_access, is_active
    FROM users
    WHERE id = ?
  `).get(verified.uid) as LocalUserRow | undefined;

  if (localUser) {
    if (localUser.is_active !== 1) {
      res.status(403).json({ error: 'Account has been deactivated.' });
      return;
    }
    const isRootOwner = isRootOwnerEmail(localUser.email);
    req.user = {
      id: localUser.id,
      email: localUser.email,
      fullName: localUser.full_name,
      role: isRootOwner ? 'admin' : localUser.role,
      assignedAirportCode: localUser.assigned_airport_code,
      canManageAccess: isRootOwner || localUser.can_manage_access === 1,
      isRootOwner,
      isActive: true,
    };
  } else {
    const isRootOwner = isRootOwnerEmail(verified.email);
    req.user = {
      id: verified.uid,
      email: verified.email,
      fullName: verified.fullName,
      role: isRootOwner ? 'admin' : verified.role,
      assignedAirportCode: verified.assignedAirportCode,
      canManageAccess: isRootOwner || Boolean(verified.canManageAccess),
      isRootOwner,
      isActive: true,
    };
  }

  req.sessionTokenHash = tokenHash;
  req.sessionExpiresAt = new Date(verified.exp).toISOString();
  next();
}

export function requireRole(roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}

export function requireAccessManager(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!req.user.isRootOwner && !req.user.canManageAccess && req.user.role !== 'admin') {
    res.status(403).json({
      error: 'Only dp7886518@gmail.com or an authorized administrator/power holder can manage access.',
    });
    return;
  }
  next();
}
