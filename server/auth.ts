import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';
import { hashSessionToken } from './security.ts';

export type UserRole = 'admin' | 'duty_manager' | 'operations_analyst';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  assignedAirportCode: string | null;
  isActive: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  sessionTokenHash?: string;
}

interface SessionUserRow {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_airport_code: string | null;
  is_active: number;
  expires_at: string;
  token_hash: string;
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
      u.id, u.email, u.full_name, u.role, u.assigned_airport_code, u.is_active,
      s.expires_at, s.token_hash
    FROM sessions s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as SessionUserRow | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session not found or revoked.' });
    return;
  }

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

  req.user = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    assignedAirportCode: row.assigned_airport_code,
    isActive: true,
  };
  req.sessionTokenHash = row.token_hash;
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
