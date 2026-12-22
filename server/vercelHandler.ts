import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from './app.ts';

function normalizeApiUrl(rawUrl: string | undefined): string {
  const url = new URL(rawUrl || '/', 'http://localhost');

  if ((url.pathname === '/api/index' || url.pathname === '/api/index.mjs') && url.searchParams.has('__route')) {
    const requestedRoute = url.searchParams.get('__route') || '/api';
    url.searchParams.delete('__route');

    const safeRoute =
      (requestedRoute === '/api' || requestedRoute.startsWith('/api/')) &&
      !requestedRoute.includes('..') &&
      !requestedRoute.includes('\\')
        ? requestedRoute
        : '/api';

    const query = url.searchParams.toString();
    return query ? `${safeRoute}?${query}` : safeRoute;
  }

  return rawUrl || '/';
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  try {
    req.url = normalizeApiUrl(req.url);
    const app = createApiApp();
    app(req as never, res as never);
  } catch (err) {
    console.error('[AeroNexus Vercel API Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: 'API server initialization failed.',
        })
      );
    }
  }
}
