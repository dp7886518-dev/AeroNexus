import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import { APP_CONFIG } from '../config.ts';
import { writeAuditLog } from '../audit.ts';
import {
  getSessionSigningSecret,
  requireAuth,
  requireRole,
  type AuthedRequest,
  type UserRole,
} from '../auth.ts';
import { sendOtpViaGmail } from '../gmail.ts';
import {
  constantTimeEquals,
  generateOtpCode,
  hashOtpCode,
  hashPassword,
  hashSessionToken,
  isGmailAddress,
  isValidEmail,
  isValidPassword,
  normalizeAirportCode,
  sanitizeText,
  signSessionToken,
  verifyPassword,
} from '../security.ts';

const router = Router();
const VALID_ROLES = new Set<UserRole>(['admin', 'duty_manager', 'operations_analyst']);
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;

// Lightweight in-memory failed login & forgot-password OTP throttling
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const otpRequestAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginThrottle(key: string): boolean {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < 8;
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    failedAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}

function clearFailedLogin(key: string): void {
  failedAttempts.delete(key);
}

function checkOtpRequestThrottle(key: string): boolean {
  const now = Date.now();
  const entry = otpRequestAttempts.get(key);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < 5;
}

function recordOtpRequest(key: string): void {
  const now = Date.now();
  const entry = otpRequestAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    otpRequestAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}

function createSession(user: {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  assignedAirportCode: string | null;
}): { token: string; expiresAt: string } {
  const db = getDb();
  const now = Date.now();
  const expMs = now + APP_CONFIG.sessionTtlHours * 3600 * 1000;
  const expiresAt = new Date(expMs).toISOString();
  const token = signSessionToken(
    {
      sid: crypto.randomUUID(),
      uid: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      assignedAirportCode: user.assignedAirportCode,
      iat: now,
      exp: expMs,
    },
    getSessionSigningSecret()
  );
  const tokenHash = hashSessionToken(token);

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, user.id, expiresAt, new Date(now).toISOString());

  return { token, expiresAt };
}

function issueOtpChallenge(userId: string): {
  challengeId: string;
  expiresAt: string;
  previewOtp: string;
} {
  const db = getDb();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + OTP_TTL_MS).toISOString();
  const challengeId = `otp_${crypto.randomUUID()}`;
  const otpCode = generateOtpCode();
  const otpHash = hashOtpCode(challengeId, otpCode);

  // Invalidate prior pending OTP challenges for this user
  db.prepare('DELETE FROM login_otp_challenges WHERE user_id = ? AND consumed_at IS NULL').run(userId);
  db.prepare(`
    INSERT INTO login_otp_challenges (id, user_id, otp_hash, expires_at, attempts, consumed_at, created_at)
    VALUES (?, ?, ?, ?, 0, NULL, ?)
  `).run(challengeId, userId, otpHash, expiresAt, nowIso);

  return { challengeId, expiresAt, previewOtp: otpCode };
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}${'•'.repeat(Math.max(2, Math.min(6, local.length - visible.length)))}@${domain}`;
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1]?.trim() || '';
  return token.length > 0 && token.length <= 4096 ? token : null;
}

function mapUserRow(row: {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_airport_code: string | null;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
}) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    assignedAirportCode: row.assigned_airport_code,
    isActive: row.is_active === 1,
    gmailOtpEligible: isGmailAddress(row.email),
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

// Public: check whether first-run admin claim is needed
router.get('/auth/status', (_req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE role = ?').get('admin') as { cnt: number };
  res.json({
    needsBootstrap: row.cnt === 0,
    passcodeRequired: APP_CONFIG.adminBootstrapPasscode.length > 0,
    phase: APP_CONFIG.currentPhase,
    phaseLabel: APP_CONFIG.phaseLabel,
  });
});

// One-time atomic first-run admin bootstrap (locks itself once an admin exists)
router.post('/auth/bootstrap', (req, res) => {
  const db = getDb();
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const fullName = sanitizeText(req.body?.fullName, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

  if (APP_CONFIG.adminBootstrapPasscode.length > 0) {
    if (!passcode || !constantTimeEquals(passcode, APP_CONFIG.adminBootstrapPasscode)) {
      res.status(403).json({ error: 'Invalid admin setup passcode.' });
      return;
    }
  }

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (fullName.length < 2) {
    res.status(400).json({ error: 'Please provide your full name (at least 2 characters).' });
    return;
  }
  if (!isValidPassword(password)) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const now = new Date().toISOString();
  const userId = `usr_${crypto.randomUUID()}`;
  const passwordHash = hashPassword(password);

  try {
    db.exec('BEGIN IMMEDIATE;');
    const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE role = ?').get('admin') as { cnt: number };
    if (adminCount.cnt > 0) {
      db.exec('ROLLBACK;');
      res.status(409).json({ error: 'Initial administrator account has already been created.' });
      return;
    }

    db.prepare(`
      INSERT INTO users (id, email, full_name, password_hash, role, assigned_airport_code, is_active, last_login_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', NULL, 1, ?, ?, ?)
    `).run(userId, email, fullName, passwordHash, now, now, now);
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error if not active
    }
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create administrator account.' });
    return;
  }

  const { token, expiresAt } = createSession({
    id: userId,
    email,
    fullName,
    role: 'admin',
    assignedAirportCode: null,
  });
  writeAuditLog({
    actorUserId: userId,
    actorEmail: email,
    action: 'ADMIN_BOOTSTRAP_CLAIMED',
    entityType: 'USER',
    entityId: userId,
    details: { role: 'admin' },
  });

  res.status(201).json({
    token,
    expiresAt,
    user: {
      id: userId,
      email,
      fullName,
      role: 'admin',
      assignedAirportCode: null,
      isActive: true,
    },
  });
});

// Sign in: correct password enters directly (no OTP required)
router.post('/auth/login', (req, res) => {
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const throttleKey = `${req.ip || 'unknown'}:${email}`;

  if (!checkLoginThrottle(throttleKey)) {
    res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes.' });
    return;
  }

  if (!isValidEmail(email) || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const db = getDb();
  const userRow = db.prepare(`
    SELECT id, email, full_name, password_hash, role, assigned_airport_code, is_active, last_login_at, created_at
    FROM users
    WHERE email = ?
  `).get(email) as {
    id: string;
    email: string;
    full_name: string;
    password_hash: string;
    role: UserRole;
    assigned_airport_code: string | null;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  } | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    recordFailedLogin(throttleKey);
    res.status(401).json({
      error: 'Invalid email or password.',
      canUseForgotOtp: true,
    });
    return;
  }

  if (userRow.is_active !== 1) {
    res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
    return;
  }

  clearFailedLogin(throttleKey);
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, userRow.id);
  const { token, expiresAt } = createSession({
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    role: userRow.role,
    assignedAirportCode: userRow.assigned_airport_code,
  });

  writeAuditLog({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    airportCode: userRow.assigned_airport_code,
    action: 'USER_LOGIN',
    entityType: 'SESSION',
    entityId: userRow.id,
  });

  res.json({
    token,
    expiresAt,
    user: mapUserRow({
      id: userRow.id,
      email: userRow.email,
      full_name: userRow.full_name,
      role: userRow.role,
      assigned_airport_code: userRow.assigned_airport_code,
      is_active: userRow.is_active,
      last_login_at: now,
      created_at: userRow.created_at,
    }),
  });
});

// Forgot-password step 1: send single-use 6-digit OTP strictly via Gmail for active registered Gmail accounts
router.post('/auth/forgot-password/request', async (req, res) => {
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const throttleKey = `${req.ip || 'unknown'}:${email}`;

  if (!checkOtpRequestThrottle(throttleKey)) {
    res.status(429).json({
      error: 'Too many OTP recovery requests. Please wait 15 minutes before trying again.',
    });
    return;
  }

  if (!isValidEmail(email) || !isGmailAddress(email)) {
    res.status(400).json({
      error: 'OTP recovery is only available for registered Gmail accounts (@gmail.com).',
    });
    return;
  }

  const gmailAccessToken = extractBearerToken(req.headers.authorization);
  if (!gmailAccessToken) {
    res.status(400).json({
      error: 'Connect Gmail with Sign in with Google first so your OTP can be delivered to your inbox.',
    });
    return;
  }

  recordOtpRequest(throttleKey);
  const db = getDb();
  const userRow = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, is_active
    FROM users
    WHERE email = ?
  `).get(email) as {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    is_active: number;
  } | undefined;

  if (!userRow || userRow.is_active !== 1) {
    res.status(403).json({
      error: 'Only active Gmail addresses added to AeroNexus management can use OTP recovery.',
    });
    return;
  }

  const { challengeId, expiresAt, previewOtp } = issueOtpChallenge(userRow.id);
  const sendResult = await sendOtpViaGmail({
    accessToken: gmailAccessToken,
    toEmail: userRow.email,
    recipientName: userRow.full_name,
    otpCode: previewOtp,
    expiresInMinutes: OTP_TTL_MS / 60000,
  });

  if (!sendResult.ok) {
    db.prepare('DELETE FROM login_otp_challenges WHERE id = ?').run(challengeId);
    writeAuditLog({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      airportCode: userRow.assigned_airport_code,
      action: 'FORGOT_OTP_GMAIL_FAILED',
      entityType: 'OTP_CHALLENGE',
      entityId: challengeId,
      details: { code: sendResult.code || 'SEND_FAILED' },
    });
    res.status(sendResult.status || 502).json({
      error: sendResult.error || 'Failed to send OTP via Gmail.',
      gmailTokenInvalid: sendResult.code === 'TOKEN_INVALID',
    });
    return;
  }

  writeAuditLog({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    airportCode: userRow.assigned_airport_code,
    action: 'FORGOT_OTP_ISSUED',
    entityType: 'OTP_CHALLENGE',
    entityId: challengeId,
    details: { deliveryMode: 'GMAIL_SENT', expiresInSeconds: OTP_TTL_MS / 1000 },
  });

  // Never expose previewOtp on forgot-password requests: delivery is strictly through Gmail.
  res.json({
    otpRequired: true,
    challengeId,
    expiresAt,
    maskedEmail: maskEmail(userRow.email),
    deliveryMode: 'GMAIL_SENT',
  });
});

// Forgot-password step 2: verify 6-digit Gmail OTP, optionally set a new password, and enter
router.post('/auth/otp/verify', (req, res) => {
  const challengeId = sanitizeText(req.body?.challengeId, 100);
  const otp = sanitizeText(req.body?.otp, 12).replace(/\s+/g, '');
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!challengeId || !/^\d{6}$/.test(otp)) {
    res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    return;
  }

  if (newPassword && !isValidPassword(newPassword)) {
    res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
    return;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT c.id, c.user_id, c.otp_hash, c.expires_at, c.attempts, c.consumed_at,
           u.email, u.full_name, u.role, u.assigned_airport_code, u.is_active, u.last_login_at, u.created_at
    FROM login_otp_challenges c
    INNER JOIN users u ON u.id = c.user_id
    WHERE c.id = ?
  `).get(challengeId) as {
    id: string;
    user_id: string;
    otp_hash: string;
    expires_at: string;
    attempts: number;
    consumed_at: string | null;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  } | undefined;

  if (!row || row.consumed_at) {
    res.status(401).json({ error: 'Verification challenge is invalid or already used. Please request a new OTP.' });
    return;
  }

  if (!isGmailAddress(row.email)) {
    db.prepare('DELETE FROM login_otp_challenges WHERE id = ?').run(row.id);
    res.status(403).json({ error: 'OTP recovery is restricted to registered Gmail accounts.' });
    return;
  }

  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM login_otp_challenges WHERE id = ?').run(row.id);
    res.status(401).json({ error: 'Verification code expired. Request a new OTP code.' });
    return;
  }

  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    db.prepare('DELETE FROM login_otp_challenges WHERE id = ?').run(row.id);
    res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
    return;
  }

  if (row.is_active !== 1) {
    res.status(403).json({ error: 'This account is deactivated. Contact an administrator.' });
    return;
  }

  const providedHash = hashOtpCode(row.id, otp);
  if (!constantTimeEquals(providedHash, row.otp_hash)) {
    const nextAttempts = row.attempts + 1;
    db.prepare('UPDATE login_otp_challenges SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    res.status(401).json({
      error:
        remaining > 0
          ? `Incorrect OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many invalid OTP attempts. Please request a new OTP.',
    });
    return;
  }

  // Mark consumed atomically so the code cannot be replayed
  const now = new Date().toISOString();
  const updateRes = db.prepare(`
    UPDATE login_otp_challenges
    SET consumed_at = ?
    WHERE id = ? AND consumed_at IS NULL
  `).run(now, row.id);

  if (!updateRes.changes) {
    res.status(401).json({ error: 'Verification code was already used.' });
    return;
  }

  if (newPassword) {
    db.prepare('UPDATE users SET password_hash = ?, last_login_at = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      now,
      now,
      row.user_id
    );
  } else {
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.user_id);
  }

  const { token, expiresAt } = createSession({
    id: row.user_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    assignedAirportCode: row.assigned_airport_code,
  });

  writeAuditLog({
    actorUserId: row.user_id,
    actorEmail: row.email,
    airportCode: row.assigned_airport_code,
    action: newPassword ? 'USER_PASSWORD_RESET_VIA_OTP' : 'USER_LOGIN_FORGOT_OTP_VERIFIED',
    entityType: 'SESSION',
    entityId: row.user_id,
  });

  res.json({
    token,
    expiresAt,
    passwordReset: Boolean(newPassword),
    user: mapUserRow({
      id: row.user_id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      assigned_airport_code: row.assigned_airport_code,
      is_active: row.is_active,
      last_login_at: now,
      created_at: row.created_at,
    }),
  });
});

// Resend a fresh OTP code via Gmail for an active registered Gmail account (30s cooldown)
router.post('/auth/otp/resend', async (req, res) => {
  const challengeId = sanitizeText(req.body?.challengeId, 100);
  if (!challengeId) {
    res.status(400).json({ error: 'Missing verification challenge.' });
    return;
  }

  const gmailAccessToken = extractBearerToken(req.headers.authorization);
  if (!gmailAccessToken) {
    res.status(400).json({
      error: 'Connect Gmail with Sign in with Google first to resend your OTP email.',
    });
    return;
  }

  const db = getDb();
  const row = db.prepare(`
    SELECT c.id, c.user_id, c.created_at, c.consumed_at, u.email, u.full_name, u.assigned_airport_code, u.is_active
    FROM login_otp_challenges c
    INNER JOIN users u ON u.id = c.user_id
    WHERE c.id = ?
  `).get(challengeId) as {
    id: string;
    user_id: string;
    created_at: string;
    consumed_at: string | null;
    email: string;
    full_name: string;
    assigned_airport_code: string | null;
    is_active: number;
  } | undefined;

  if (!row || row.consumed_at || row.is_active !== 1 || !isGmailAddress(row.email)) {
    res.status(401).json({ error: 'Verification challenge expired. Please request a new OTP.' });
    return;
  }

  const elapsedMs = Date.now() - Date.parse(row.created_at);
  if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
    return;
  }

  const next = issueOtpChallenge(row.user_id);
  const sendResult = await sendOtpViaGmail({
    accessToken: gmailAccessToken,
    toEmail: row.email,
    recipientName: row.full_name,
    otpCode: next.previewOtp,
    expiresInMinutes: OTP_TTL_MS / 60000,
  });

  if (!sendResult.ok) {
    db.prepare('DELETE FROM login_otp_challenges WHERE id = ?').run(next.challengeId);
    writeAuditLog({
      actorUserId: row.user_id,
      actorEmail: row.email,
      airportCode: row.assigned_airport_code,
      action: 'FORGOT_OTP_GMAIL_FAILED',
      entityType: 'OTP_CHALLENGE',
      entityId: next.challengeId,
      details: { code: sendResult.code || 'SEND_FAILED', resend: true },
    });
    res.status(sendResult.status || 502).json({
      error: sendResult.error || 'Failed to resend OTP via Gmail.',
      gmailTokenInvalid: sendResult.code === 'TOKEN_INVALID',
    });
    return;
  }

  writeAuditLog({
    actorUserId: row.user_id,
    actorEmail: row.email,
    airportCode: row.assigned_airport_code,
    action: 'FORGOT_OTP_RESENT',
    entityType: 'OTP_CHALLENGE',
    entityId: next.challengeId,
    details: { deliveryMode: 'GMAIL_SENT' },
  });

  res.json({
    otpRequired: true,
    challengeId: next.challengeId,
    expiresAt: next.expiresAt,
    maskedEmail: maskEmail(row.email),
    deliveryMode: 'GMAIL_SENT',
  });
});

// Sign out
router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
    const nowIso = new Date().toISOString();
    const expIso = req.sessionExpiresAt || new Date(Date.now() + APP_CONFIG.sessionTtlHours * 3600 * 1000).toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO revoked_sessions (token_hash, expires_at, revoked_at)
      VALUES (?, ?, ?)
    `).run(req.sessionTokenHash, expIso, nowIso);
    db.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?').run(nowIso);
  }
  if (req.user) {
    writeAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      airportCode: req.user.assignedAirportCode,
      action: 'USER_LOGOUT',
      entityType: 'SESSION',
      entityId: req.user.id,
    });
  }
  res.json({ ok: true });
});

// Current authenticated user
router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    user: req.user,
    expiresAt: req.sessionExpiresAt || null,
  });
});

// Admin: list users
router.get('/users', requireAuth, requireRole(['admin']), (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, is_active, last_login_at, created_at
    FROM users
    ORDER BY created_at DESC
  `).all() as Array<{
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  }>;

  res.json({ users: rows.map(mapUserRow) });
});

// Admin: create operator account
router.post('/users', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const fullName = sanitizeText(req.body?.fullName, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = sanitizeText(req.body?.role, 40) as UserRole;
  const rawAirport = req.body?.assignedAirportCode;
  const assignedAirportCode =
    rawAirport === null || rawAirport === '' || rawAirport === undefined
      ? null
      : normalizeAirportCode(rawAirport);

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  if (fullName.length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }
  if (!isValidPassword(password)) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (!VALID_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid user role.' });
    return;
  }

  const db = getDb();
  if (assignedAirportCode) {
    const exists = db.prepare('SELECT iata_code FROM airports WHERE iata_code = ?').get(assignedAirportCode);
    if (!exists) {
      res.status(400).json({ error: 'Assigned airport code does not exist.' });
      return;
    }
  }

  const id = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO users (id, email, full_name, password_hash, role, assigned_airport_code, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, email, fullName, hashPassword(password), role, assignedAirportCode, now, now);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create user.' });
    return;
  }

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: assignedAirportCode,
    action: 'USER_CREATED',
    entityType: 'USER',
    entityId: id,
    details: { createdEmail: email, role, assignedAirportCode },
  });

  res.status(201).json({
    user: {
      id,
      email,
      fullName,
      role,
      assignedAirportCode,
      isActive: true,
      lastLoginAt: null,
      createdAt: now,
    },
  });
});

// Admin: update user role / assigned airport / active status
router.patch('/users/:id', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
  const targetId = sanitizeText(req.params.id, 80);
  const db = getDb();
  const existing = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, is_active, last_login_at, created_at
    FROM users WHERE id = ?
  `).get(targetId) as {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const nextRole: UserRole =
    req.body?.role !== undefined ? (sanitizeText(req.body.role, 40) as UserRole) : existing.role;
  if (!VALID_ROLES.has(nextRole)) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }

  const nextIsActive =
    typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : existing.is_active;

  if (existing.id === req.user?.id && (nextIsActive === 0 || nextRole !== 'admin')) {
    res.status(400).json({ error: 'You cannot deactivate or demote your own administrator account.' });
    return;
  }

  let nextAirport = existing.assigned_airport_code;
  if (req.body?.assignedAirportCode !== undefined) {
    if (req.body.assignedAirportCode === null || req.body.assignedAirportCode === '') {
      nextAirport = null;
    } else {
      const normalized = normalizeAirportCode(req.body.assignedAirportCode);
      if (!normalized) {
        res.status(400).json({ error: 'Invalid airport code.' });
        return;
      }
      const ap = db.prepare('SELECT iata_code FROM airports WHERE iata_code = ?').get(normalized);
      if (!ap) {
        res.status(400).json({ error: 'Airport not found.' });
        return;
      }
      nextAirport = normalized;
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE users
    SET role = ?, assigned_airport_code = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(nextRole, nextAirport, nextIsActive, now, targetId);

  if (nextIsActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: nextAirport,
    action: 'USER_UPDATED',
    entityType: 'USER',
    entityId: targetId,
    details: { role: nextRole, assignedAirportCode: nextAirport, isActive: nextIsActive === 1 },
  });

  res.json({
    user: mapUserRow({
      ...existing,
      role: nextRole,
      assigned_airport_code: nextAirport,
      is_active: nextIsActive,
    }),
  });
});

export default router;
