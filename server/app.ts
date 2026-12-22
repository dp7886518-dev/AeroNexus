import 'dotenv/config';
import express, { type Express } from 'express';
import { APP_CONFIG } from './config.ts';
import { getDb } from './db.ts';
import authRoutes from './routes/authRoutes.ts';
import airportRoutes from './routes/airportRoutes.ts';
import operationsRoutes from './routes/operationsRoutes.ts';
import aiAndCommsRoutes from './routes/aiAndCommsRoutes.ts';

let cachedApp: Express | null = null;

export function createApiApp(): Express {
  if (cachedApp) return cachedApp;

  // Initialize SQLite database & seed airports idempotently
  const db = getDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers for iframe-compatible operation
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public health endpoint (verifies live SQLite connectivity)
  app.get('/api/health', (_req, res) => {
    try {
      const airportCount = db.prepare('SELECT COUNT(*) AS cnt FROM airports').get() as { cnt: number };
      const flightCount = db.prepare('SELECT COUNT(*) AS cnt FROM flights').get() as { cnt: number };
      res.json({
        status: 'ok',
        service: 'AeroNexus API',
        runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
        phase: APP_CONFIG.currentPhase,
        phaseLabel: APP_CONFIG.phaseLabel,
        database: {
          engine: 'SQLite (node:sqlite)',
          postgresReadySchema: true,
          airports: airportCount.cnt,
          flights: flightCount.cnt,
        },
        services: {
          sessionTtlHours: APP_CONFIG.sessionTtlHours,
          adsbRadar: 'live-capable',
          metarWeather: 'live-capable',
          geminiConfigured: Boolean(APP_CONFIG.geminiApiKey),
          twilioConfigured: Boolean(
            APP_CONFIG.twilioAccountSid && APP_CONFIG.twilioAuthToken && APP_CONFIG.twilioWhatsAppFrom
          ),
          openWeatherConfigured: Boolean(APP_CONFIG.openWeatherApiKey),
        },
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'error', error: 'Database connectivity check failed.' });
    }
  });

  // Mount REST API routers
  app.use('/api', authRoutes);
  app.use('/api', airportRoutes);
  app.use('/api', operationsRoutes);
  app.use('/api', aiAndCommsRoutes);

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[AeroNexus Server Error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  cachedApp = app;
  return app;
}
