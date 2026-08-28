import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import { env } from './env';
import type { AppContext } from './context';
import { createRateLimiter } from './lib/rateLimit';
import { createAnalyticsRouter } from './routes/analytics';
import { createChatRouter } from './routes/chat';
import { createConfigRouter } from './routes/config';
import { createLeadRouter } from './routes/lead';
import { createStatsRouter } from './routes/stats';

function cors(allowed: string[]) {
  const allowAll = allowed.includes('*');

  return function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
    const origin = req.headers.origin;

    if (typeof origin === 'string' && (allowAll || allowed.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (allowAll) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export function createApp(ctx: AppContext): Express {
  const app = express();

  // Behind a proxy, req.ip must reflect the real client for rate limiting.
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  app.use(cors(env.allowedOrigins));

  // `text/plain` is accepted because navigator.sendBeacon posts Blobs that way,
  // and the partial-lead recovery path relies on beacons during pagehide.
  app.use(express.json({ limit: '128kb', type: ['application/json', 'text/plain'] }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      configApproved: ctx.config.report.approved,
      configPath: ctx.config.path,
      model: env.anthropicModel,
      modelConfigured: Boolean(env.anthropicApiKey),
    });
  });

  app.use('/api/config', createConfigRouter(ctx));
  app.use(
    '/api/chat',
    createRateLimiter({ limit: env.chatRateLimit, windowMs: env.chatRateWindowMs }),
    createChatRouter(ctx),
  );
  app.use('/api/lead', createLeadRouter(ctx));
  app.use('/api/analytics', createAnalyticsRouter(ctx));
  app.use('/admin', createStatsRouter(ctx));

  // Serve the built widget so a single script tag works out of the box:
  //   <script src="https://your-host/embed/aha-catering.js" defer></script>
  const widgetDir = resolvePath(process.cwd(), 'dist/widget');
  if (existsSync(widgetDir)) {
    app.use(
      '/embed',
      express.static(widgetDir, {
        maxAge: '1h',
        setHeaders: (res) => res.setHeader('Access-Control-Allow-Origin', '*'),
      }),
    );
  }

  // The local demo page (npm run build:web).
  const webDir = resolvePath(process.cwd(), 'dist/web');
  if (existsSync(webDir)) app.use(express.static(webDir));

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] unhandled error:', err);
    res.status(500).json({ error: 'server_error' });
  });

  return app;
}
