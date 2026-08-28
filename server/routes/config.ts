/**
 * GET /api/config — the public subset of the catering config.
 *
 * Deliberately narrow. The widget gets the restaurant name, the phone number to
 * escalate to, and whether pricing exists at all. It does NOT get the full
 * config: business facts are answered by the server, not assembled in the
 * browser where anyone can read them out of the bundle.
 */

import { Router, type Request, type Response } from 'express';

import type { AppContext } from '../context';
import { hasApprovedPricing, perPersonRange } from '../../shared/config-resolve';
import { buildAllergyResponse } from '../../shared/escalation';
import { EVENT_TYPES, type PublicConfig } from '../../shared/types';

export const QUICK_REPLIES = [
  { id: 'quote', label: 'Get a quote', prompt: '__START_QUOTE__' },
  { id: 'menu', label: 'See the menu', prompt: 'What can you cater from the menu?' },
  { id: 'delivery', label: 'Delivery & setup', prompt: 'How does delivery and setup work?' },
  { id: 'minimums', label: 'Lead time & minimums', prompt: 'What is the lead time and minimum order?' },
] as const;

export function createConfigRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/', (_req: Request, res: Response) => {
    const { config, report } = ctx.config;
    const priced = hasApprovedPricing(config);

    const payload: PublicConfig = {
      restaurantName: config.restaurant.name ?? 'our kitchen',
      phone: config.restaurant.phone,
      hasPricing: priced,
      responseTime: config.escalation.response_time,
      allergyMessage: buildAllergyResponse(config),
      quickReplies: QUICK_REPLIES.map((q) => ({ ...q })),
      eventTypes: EVENT_TYPES,
      configPending: !report.approved,
      estimate: priced ? perPersonRange(config, null) : null,
    };

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(payload);
  });

  return router;
}
