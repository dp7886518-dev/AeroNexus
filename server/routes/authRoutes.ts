import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import { APP_CONFIG, isRootOwnerEmail } from '../config.ts';
import { writeAuditLog } from '../audit.ts';
import {
  getSessionSigningSecret,
  requireAccessManager,
  requireAuth,
  type AuthedRequest,
  type UserRole,
} from '../auth.ts';
import { sendOtpViaGmail } from '../gmail.ts';
import { verifyFirebaseGoogleIdToken } from '../firebaseVerify.ts';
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

const SSO_ONLY_HASH = 'SSO_ONLY';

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
  canManageAccess?: boolean;
}): { token: string; expiresAt: string } {
  const db = getDb();
  const now = Date.now();
  const expMs = now + APP_CONFIG.sessionTtlHours * 3600 * 1000;
  const expiresAt = new Date(expMs).toISOString();
  const isRootOwner = isRootOwnerEmail(user.email);
  const token = signSessionToken(
    {
      sid: crypto.randomUUID(),
      uid: user.id,
      email: user.email,
      fullName: user.fullName,
      role: isRootOwner ? 'admin' : user.role,
      assignedAirportCode: user.assignedAirportCode,
      canManageAccess: isRootOwner || Boolean(user.canManageAccess),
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
  can_manage_access?: number;
  password_hash?: string | null;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
}) {
  const isRootOwner = isRootOwnerEmail(row.email);
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: isRootOwner ? 'admin' : row.role,
    assignedAirportCode: row.assigned_airport_code,
    canManageAccess: isRootOwner || row.can_manage_access === 1,
    isRootOwner,
    isActive: row.is_active === 1,
    hasPassword: row.password_hash ? row.password_hash !== SSO_ONLY_HASH : undefined,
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
    primaryOwnerEmail: APP_CONFIG.primaryOwnerEmail,
    phase: APP_CONFIG.currentPhase,
    phaseLabel: APP_CONFIG.phaseLabel,
  });
});

// One-time atomic first-run admin bootstrap (restricted exclusively to primary root owner)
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
  if (!isRootOwnerEmail(email)) {
    res.status(403).json({
      error: `Initial administrator access is restricted exclusively to ${APP_CONFIG.primaryOwnerEmail}.`,
    });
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
      INSERT INTO users (id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, last_login_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', NULL, 1, 1, ?, ?, ?)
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
    canManageAccess: true,
  });
  writeAuditLog({
    actorUserId: userId,
    actorEmail: email,
    action: 'ADMIN_BOOTSTRAP_CLAIMED',
    entityType: 'USER',
    entityId: userId,
    details: { role: 'admin', isRootOwner: true },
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
      canManageAccess: true,
      isRootOwner: true,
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
    SELECT id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, last_login_at, created_at
    FROM users
    WHERE LOWER(email) = ?
  `).get(email) as {
    id: string;
    email: string;
    full_name: string;
    password_hash: string;
    role: UserRole;
    assigned_airport_code: string | null;
    can_manage_access: number;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  } | undefined;

  if (userRow && userRow.password_hash === SSO_ONLY_HASH) {
    res.status(401).json({
      error: 'This Gmail account uses Google Sign-In. Click "Sign in with Google" to access AeroNexus.',
      canUseGoogleSignIn: true,
    });
    return;
  }

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    recordFailedLogin(throttleKey);
    res.status(401).json({
      error: 'Invalid email or password.',
      canUseForgotOtp: true,
    });
    return;
  }

  if (userRow.is_active !== 1 && !isRootOwnerEmail(userRow.email)) {
    res.status(403).json({
      error: `Access is restricted. Contact ${APP_CONFIG.primaryOwnerEmail} to enable your account.`,
    });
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
    canManageAccess: userRow.can_manage_access === 1,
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
      can_manage_access: userRow.can_manage_access,
      password_hash: userRow.password_hash,
      is_active: userRow.is_active,
      last_login_at: now,
      created_at: userRow.created_at,
    }),
  });
});

// Direct Google / Gmail Sign-In for root owner and active accounts authorized by an administrator
router.post('/auth/google', async (req, res) => {
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
  const throttleKey = `google:${req.ip || 'unknown'}`;

  if (!checkLoginThrottle(throttleKey)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait 15 minutes.' });
    return;
  }

  if (!idToken || idToken.length > 8192) {
    res.status(400).json({ error: 'Missing or invalid Google sign-in token.' });
    return;
  }

  const verified = await verifyFirebaseGoogleIdToken(idToken);
  if (!verified.ok || !verified.identity) {
    recordFailedLogin(throttleKey);
    res.status(verified.status || 401).json({
      error: verified.error || 'Unable to verify Google account.',
    });
    return;
  }

  const email = verified.identity.email.trim().toLowerCase();
  const db = getDb();
  interface GoogleUserRow {
    id: string;
    email: string;
    full_name: string;
    password_hash: string;
    role: UserRole;
    assigned_airport_code: string | null;
    can_manage_access: number;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  }

  let userRow = db.prepare(`
    SELECT id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, last_login_at, created_at
    FROM users
    WHERE LOWER(email) = ?
  `).get(email) as GoogleUserRow | undefined;

  const isRootOwner = isRootOwnerEmail(email);
  const now = new Date().toISOString();
  let newlyProvisioned = false;

  if (!userRow) {
    const newId = `usr_${crypto.randomUUID()}`;
    const displayName =
      sanitizeText(verified.identity.name || '', 120) ||
      email.split('@')[0].replace(/[._-]+/g, ' ').slice(0, 80) ||
      'Google User';
    const initialRole: UserRole = isRootOwner ? 'admin' : 'operations_analyst';
    const initialCanManage = isRootOwner ? 1 : 0;

    try {
      db.prepare(`
        INSERT INTO users (id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, last_login_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?)
      `).run(newId, email, displayName, SSO_ONLY_HASH, initialRole, initialCanManage, now, now, now);
      newlyProvisioned = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('UNIQUE')) {
        res.status(500).json({ error: 'Failed to create Google user profile.' });
        return;
      }
    }

    const createdRow = db.prepare(`
      SELECT id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, last_login_at, created_at
      FROM users
      WHERE LOWER(email) = ?
    `).get(email) as GoogleUserRow | undefined;

    if (!createdRow) {
      res.status(500).json({ error: 'Failed to load Google user profile.' });
      return;
    }

    userRow = createdRow;

    if (newlyProvisioned) {
      writeAuditLog({
        actorUserId: createdRow.id,
        actorEmail: createdRow.email,
        airportCode: null,
        action: 'USER_AUTO_PROVISIONED_GOOGLE',
        entityType: 'USER',
        entityId: createdRow.id,
        details: { provider: 'google.com', role: initialRole, isRootOwner },
      });
    }
  } else {
    if (userRow.is_active !== 1 && !isRootOwner) {
      writeAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        airportCode: userRow.assigned_airport_code,
        action: 'GOOGLE_LOGIN_DENIED',
        entityType: 'USER',
        entityId: userRow.id,
        details: { reason: 'SUSPENDED' },
      });
      res.status(403).json({
        error: `Access is suspended for ${email}. Contact ${APP_CONFIG.primaryOwnerEmail} or an authorized administrator to enable your account.`,
      });
      return;
    }

    if (isRootOwner && userRow.is_active !== 1) {
      db.prepare('UPDATE users SET is_active = 1, role = ?, can_manage_access = 1, last_login_at = ?, updated_at = ? WHERE id = ?')
        .run('admin', now, now, userRow.id);
    } else {
      db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
        .run(now, now, userRow.id);
    }
  }

  clearFailedLogin(throttleKey);

  const effectiveRole: UserRole = isRootOwner ? 'admin' : userRow.role;
  const effectiveCanManage = isRootOwner || userRow.can_manage_access === 1;

  const { token, expiresAt } = createSession({
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    role: effectiveRole,
    assignedAirportCode: userRow.assigned_airport_code,
    canManageAccess: effectiveCanManage,
  });

  writeAuditLog({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    airportCode: userRow.assigned_airport_code,
    action: 'USER_LOGIN_GOOGLE',
    entityType: 'SESSION',
    entityId: userRow.id,
    details: { provider: 'google.com', newlyProvisioned },
  });

  res.json({
    token,
    expiresAt,
    user: mapUserRow({
      id: userRow.id,
      email: userRow.email,
      full_name: userRow.full_name,
      role: effectiveRole,
      assigned_airport_code: userRow.assigned_airport_code,
      can_manage_access: effectiveCanManage ? 1 : 0,
      password_hash: userRow.password_hash,
      is_active: 1,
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
    WHERE LOWER(email) = ?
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
           u.email, u.full_name, u.role, u.assigned_airport_code, u.can_manage_access, u.is_active, u.last_login_at, u.created_at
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
    can_manage_access: number;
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

  if (row.is_active !== 1 && !isRootOwnerEmail(row.email)) {
    res.status(403).json({
      error: `Access is restricted. Contact ${APP_CONFIG.primaryOwnerEmail} to enable your account.`,
    });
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
    canManageAccess: row.can_manage_access === 1,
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
      can_manage_access: row.can_manage_access,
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

// Access Manager (Root Owner / Admin / Delegated Power Holder): list users
router.get('/users', requireAuth, requireAccessManager, (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, can_manage_access, password_hash, is_active, last_login_at, created_at
    FROM users
    ORDER BY
      CASE WHEN LOWER(email) = ? THEN 0 ELSE 1 END ASC,
      is_active DESC,
      created_at DESC
  `).all(APP_CONFIG.primaryOwnerEmail) as Array<{
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    can_manage_access: number;
    password_hash: string;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  }>;

  res.json({
    users: rows.map(mapUserRow),
    primaryOwnerEmail: APP_CONFIG.primaryOwnerEmail,
  });
});

// Access Manager: create operator or administrator account and optionally grant assignment powers
router.post('/users', requireAuth, requireAccessManager, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const canGrantAdminOrPower =
    actor.isRootOwner || (actor.role === 'admin' && actor.canManageAccess);

  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const fullName = sanitizeText(req.body?.fullName, 120);
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
  const hasPasswordInput = rawPassword.length > 0;
  const role = sanitizeText(req.body?.role, 40) as UserRole;
  const grantPower = req.body?.canManageAccess === true;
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
  const gmailEligible = isGmailAddress(email);
  if (!gmailEligible && !hasPasswordInput) {
    res.status(400).json({ error: 'Password is required for non-Gmail accounts (8–128 characters).' });
    return;
  }
  if (hasPasswordInput && !isValidPassword(rawPassword)) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  if (!VALID_ROLES.has(role)) {
    res.status(400).json({ error: 'Invalid user role.' });
    return;
  }
  if ((role === 'admin' || grantPower) && !canGrantAdminOrPower) {
    res.status(403).json({
      error: `Only ${APP_CONFIG.primaryOwnerEmail} or an empowered administrator can add Administrators or grant assignment powers.`,
    });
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

  const canManageFlag = role === 'admin' ? (grantPower || actor.isRootOwner ? (grantPower ? 1 : 0) : 0) : grantPower ? 1 : 0;
  const storedPasswordHash = hasPasswordInput ? hashPassword(rawPassword) : SSO_ONLY_HASH;
  const id = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO users (id, email, full_name, password_hash, role, assigned_airport_code, can_manage_access, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, email, fullName, storedPasswordHash, role, assignedAirportCode, canManageFlag, now, now);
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
    actorUserId: actor.id,
    actorEmail: actor.email,
    airportCode: assignedAirportCode,
    action: 'USER_CREATED',
    entityType: 'USER',
    entityId: id,
    details: {
      createdEmail: email,
      role,
      assignedAirportCode,
      canManageAccess: canManageFlag === 1,
      googleSsoOnly: !hasPasswordInput,
    },
  });

  res.status(201).json({
    user: {
      id,
      email,
      fullName,
      role,
      assignedAirportCode,
      canManageAccess: canManageFlag === 1,
      isRootOwner: isRootOwnerEmail(email),
      isActive: true,
      hasPassword: hasPasswordInput,
      gmailOtpEligible: gmailEligible,
      lastLoginAt: null,
      createdAt: now,
    },
  });
});

// Access Manager: change role (including Administrator), assign hub, delegate powers, or activate/deactivate
router.patch('/users/:id', requireAuth, requireAccessManager, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const canGrantAdminOrPower =
    actor.isRootOwner || (actor.role === 'admin' && actor.canManageAccess);

  const targetId = sanitizeText(req.params.id, 80);
  const db = getDb();
  const existing = db.prepare(`
    SELECT id, email, full_name, role, assigned_airport_code, can_manage_access, password_hash, is_active, last_login_at, created_at
    FROM users WHERE id = ?
  `).get(targetId) as {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    assigned_airport_code: string | null;
    can_manage_access: number;
    password_hash: string;
    is_active: number;
    last_login_at: string | null;
    created_at: string;
  } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (isRootOwnerEmail(existing.email)) {
    res.status(403).json({
      error: `The root owner account (${APP_CONFIG.primaryOwnerEmail}) cannot be modified, demoted, or deactivated.`,
    });
    return;
  }

  const nextRole: UserRole =
    req.body?.role !== undefined ? (sanitizeText(req.body.role, 40) as UserRole) : existing.role;
  if (!VALID_ROLES.has(nextRole)) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }

  const nextCanManageAccess =
    typeof req.body?.canManageAccess === 'boolean'
      ? req.body.canManageAccess
        ? 1
        : 0
      : existing.can_manage_access;

  const touchesAdminOrPower =
    nextRole !== existing.role && (nextRole === 'admin' || existing.role === 'admin') ||
    nextCanManageAccess !== existing.can_manage_access;

  if (touchesAdminOrPower && !canGrantAdminOrPower) {
    res.status(403).json({
      error: `Only ${APP_CONFIG.primaryOwnerEmail} or an empowered administrator can change Administrator roles or grant assignment powers.`,
    });
    return;
  }

  const nextIsActive =
    typeof req.body?.isActive === 'boolean' ? (req.body.isActive ? 1 : 0) : existing.is_active;

  if (existing.id === actor.id && (nextIsActive === 0 || nextRole !== actor.role || nextCanManageAccess === 0)) {
    res.status(400).json({ error: 'You cannot deactivate or strip powers from your own signed-in account.' });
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
    SET role = ?, assigned_airport_code = ?, can_manage_access = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(nextRole, nextAirport, nextCanManageAccess, nextIsActive, now, targetId);

  if (nextIsActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    airportCode: nextAirport,
    action: 'USER_UPDATED',
    entityType: 'USER',
    entityId: targetId,
    details: {
      targetEmail: existing.email,
      role: nextRole,
      assignedAirportCode: nextAirport,
      canManageAccess: nextCanManageAccess === 1,
      isActive: nextIsActive === 1,
    },
  });

  res.json({
    user: mapUserRow({
      ...existing,
      role: nextRole,
      assigned_airport_code: nextAirport,
      can_manage_access: nextCanManageAccess,
      is_active: nextIsActive,
    }),
  });
});

// Root Owner / Empowered Admin: remove a non-owner account
router.delete('/users/:id', requireAuth, requireAccessManager, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const canRemoveAdmins =
    actor.isRootOwner || (actor.role === 'admin' && actor.canManageAccess);
  const targetId = sanitizeText(req.params.id, 80);

  const db = getDb();
  const existing = db.prepare(`
    SELECT id, email, role, assigned_airport_code
    FROM users WHERE id = ?
  `).get(targetId) as {
    id: string;
    email: string;
    role: UserRole;
    assigned_airport_code: string | null;
  } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (isRootOwnerEmail(existing.email)) {
    res.status(403).json({
      error: `The root owner account (${APP_CONFIG.primaryOwnerEmail}) cannot be removed.`,
    });
    return;
  }
  if (existing.id === actor.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }
  if (existing.role === 'admin' && !canRemoveAdmins) {
    res.status(403).json({
      error: `Only ${APP_CONFIG.primaryOwnerEmail} or an empowered administrator can remove an administrator.`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const activeSessions = db.prepare(`
    SELECT token_hash, expires_at FROM sessions WHERE user_id = ?
  `).all(targetId) as Array<{ token_hash: string; expires_at: string }>;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const revokeStmt = db.prepare(`
      INSERT OR REPLACE INTO revoked_sessions (token_hash, expires_at, revoked_at)
      VALUES (?, ?, ?)
    `);
    for (const s of activeSessions) {
      revokeStmt.run(s.token_hash, s.expires_at, nowIso);
    }
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    db.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?').run(nowIso);
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to remove account.' });
    return;
  }

  writeAuditLog({
    actorUserId: actor.id,
    actorEmail: actor.email,
    airportCode: existing.assigned_airport_code,
    action: 'USER_REMOVED',
    entityType: 'USER',
    entityId: targetId,
    details: { removedEmail: existing.email, role: existing.role },
  });

  res.json({ ok: true, id: targetId });
});

export default router;
