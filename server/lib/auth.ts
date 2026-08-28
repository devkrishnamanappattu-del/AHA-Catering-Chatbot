/** HTTP Basic auth for /admin/*, with a timing-safe comparison. */

import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  // timingSafeEqual throws on length mismatch, so compare lengths separately —
  // length is not the secret here, the password is.
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function basicAuth(opts: { user: string; password: string; realm?: string }) {
  const realm = opts.realm ?? 'AHA catering admin';

  return function requireAuth(req: Request, res: Response, next: NextFunction): void {
    if (!opts.password) {
      res.status(503).json({
        error: 'admin_disabled',
        message:
          'ADMIN_PASSWORD is not set, so the dashboard is disabled. Set it in the server environment.',
      });
      return;
    }

    const header = req.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');

    if (scheme !== 'Basic' || !encoded) {
      res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
      res.status(401).send('Authentication required');
      return;
    }

    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const user = sep === -1 ? decoded : decoded.slice(0, sep);
    const password = sep === -1 ? '' : decoded.slice(sep + 1);

    const userOk = safeEqual(user, opts.user);
    const passOk = safeEqual(password, opts.password);

    if (!userOk || !passOk) {
      res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
      res.status(401).send('Authentication required');
      return;
    }

    next();
  };
}
