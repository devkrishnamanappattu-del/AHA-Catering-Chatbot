/**
 * POST /api/analytics — client-side events.
 *
 * Accepts a small allowlist of event names and drops anything else, so a public
 * endpoint can't be used to stuff the dashboard with arbitrary rows.
 */

import { Router, type Request, type Response } from 'express';

import type { AppContext } from '../context';
import type { AnalyticsEventInput, AnalyticsEventName } from '../../shared/types';

/** Events the browser is allowed to report. Server-side events are not here. */
const CLIENT_EVENTS = new Set<AnalyticsEventName>([
  'conversation_started',
  'widget_opened',
  'quick_reply_tapped',
  'faq_answered',
  'quote_flow_started',
  'quote_step_completed',
  'quote_flow_completed',
  'escalation_phone',
  // The client escalates allergy and payment cases without a round trip, so
  // these two only ever arrive from the browser.
  'payment_data_blocked',
]);

const MAX_PROP_LENGTH = 500;
const MAX_PROPS = 12;

function sanitizeProps(raw: unknown): Record<string, string | number | boolean | null> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_PROPS) break;
    if (key.length > 60) continue;
    if (typeof value === 'string') out[key] = value.slice(0, MAX_PROP_LENGTH);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean' || value === null) out[key] = value;
    else continue;
    count += 1;
  }
  return out;
}

export function createAnalyticsRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<AnalyticsEventInput>;

    const name = body.name as AnalyticsEventName | undefined;
    if (!name || !CLIENT_EVENTS.has(name)) {
      res.status(400).json({ error: 'unknown_event' });
      return;
    }

    const conversationId =
      typeof body.conversationId === 'string' ? body.conversationId.slice(0, 64) : '';
    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required' });
      return;
    }

    const querySrc = typeof req.query.src === 'string' ? req.query.src.slice(0, 120) : null;
    const bodySrc = typeof body.source === 'string' ? body.source.slice(0, 120) : null;

    await ctx.analytics.record({
      name,
      conversationId,
      source: querySrc ?? bodySrc,
      props: sanitizeProps(body.props),
    });

    res.status(204).end();
  });

  return router;
}
