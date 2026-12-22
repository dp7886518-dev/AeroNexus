import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { APP_CONFIG } from './server/config.ts';
import { closeDb } from './server/db.ts';
import { createApiApp } from './server/app.ts';

async function startServer() {
  const app = createApiApp();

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
