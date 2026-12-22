import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { APP_CONFIG } from './server/config.ts';
import { getDb, closeDb } from './server/db.ts';
import authRoutes from './server/routes/authRoutes.ts';
import airportRoutes from './server/routes/airportRoutes.ts';
import operationsRoutes from './server/routes/operationsRoutes.ts';
import aiAndCommsRoutes from './server/routes/aiAndCommsRoutes.ts';

async function startServer() {
  // Initialize SQLite database & seed airports idempotently at boot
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
        phase: APP_CONFIG.currentPhase,
        phaseLabel: APP_CONFIG.phaseLabel,
        database: {
          engine: 'SQLite (node:sqlite)',
          postgresReadySchema: true,
          airports: airportCount.cnt,
          flights: flightCount.cnt,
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

  if (APP_CONFIG.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(APP_CONFIG.port, '0.0.0.0', () => {
    console.log(`AeroNexus server running on http://0.0.0.0:${APP_CONFIG.port} (${APP_CONFIG.phaseLabel})`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start AeroNexus server:', err);
  process.exit(1);
});
