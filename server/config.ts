import fs from 'node:fs';
import path from 'node:path';

function readFirebaseProjectIdFromFile(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return '';
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: unknown };
    return typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  } catch {
    return '';
  }
}

export const APP_CONFIG = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databasePath: path.resolve(
    process.env.VERCEL ? '/tmp' : process.cwd(),
    process.env.DATABASE_PATH?.trim() || (process.env.VERCEL ? 'aeronexus.db' : './data/aeronexus.db')
  ),
  sessionTtlHours: Math.max(24, Math.min(168, Number(process.env.SESSION_TTL_HOURS || 24))),
  sessionSecret: (process.env.SESSION_SECRET || '').trim(),
  adminBootstrapPasscode: (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  openWeatherApiKey: (process.env.OPENWEATHER_API_KEY || '').trim(),
  openSkyClientId: (process.env.OPENSKY_CLIENT_ID || '').trim(),
  openSkyClientSecret: (process.env.OPENSKY_CLIENT_SECRET || '').trim(),
  twilioAccountSid: (process.env.TWILIO_ACCOUNT_SID || '').trim(),
  twilioAuthToken: (process.env.TWILIO_AUTH_TOKEN || '').trim(),
  twilioWhatsAppFrom: (process.env.TWILIO_WHATSAPP_FROM || '').trim(),
  primaryOwnerEmail: (process.env.PRIMARY_ADMIN_EMAIL || 'dp7886518@gmail.com').trim().toLowerCase(),
  firebaseProjectId:
    (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim() ||
    readFirebaseProjectIdFromFile(),
  currentPhase: 5,
  phaseLabel: 'Phases 1–5 — Full Platform',
} as const;

export function isRootOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === APP_CONFIG.primaryOwnerEmail;
}
