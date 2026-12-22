import path from 'node:path';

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
  currentPhase: 5,
  phaseLabel: 'Phases 1–5 — Full Platform',
} as const;

export function isRootOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === APP_CONFIG.primaryOwnerEmail;
}
