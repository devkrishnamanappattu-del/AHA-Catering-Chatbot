/**
 * POST /api/lead — capture an enquiry.
 *
 * Two modes:
 *   full     the customer pressed submit. Requires name + one contact method.
 *   partial  the abandonment timer or a pagehide beacon fired. Requires only a
 *            contact method. A half-finished lead is worth far more than an
 *            abandoned form, so the bar is deliberately lower here.
 *
 * Both upsert on conversationId, so a partial that later completes is filled in
 * rather than duplicated.
 */

import { Router, type Request, type Response } from 'express';

import type { AppContext } from '../context';
import { headcountBand, isWorthSavingPartial, validateLead } from '../../shared/validation';
import { containsPaymentData } from '../../shared/payment';
import type { LeadInput, LeadResponseBody } from '../../shared/types';

function confirmationCopy(ctx: AppContext): string {
  const responseTime = ctx.config.config.escalation.response_time;
  const phone = ctx.config.config.restaurant.phone;

  const first = responseTime
    ? `Got it — your enquiry is with the catering team and they'll come back to you ${responseTime}.`
    : "Got it — your enquiry is with the catering team and they'll come back to you.";

  const second = phone ? ` If it's urgent, call ${phone}.` : '';
  const third = ' They confirm your date when they reply.';

  return first + second + third;
}

export function createLeadRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<LeadInput>;
    const isPartial = body.partial === true;

    // Constraint #5. validateLead redacts free-text fields, but if a card number
    // shows up we also want it on the dashboard as a blocked event.
    const rawText = [body.notes, body.name, body.zip].filter(Boolean).join(' ');
    if (containsPaymentData(rawText)) {
      await ctx.analytics.record({
        name: 'payment_data_blocked',
        conversationId: typeof body.conversationId === 'string' ? body.conversationId : 'unknown',
        props: { where: 'lead_form' },
      });
    }

    const { valid, errors, cleaned } = validateLead(body);

    if (isPartial) {
      // A partial only needs to be worth keeping.
      if (!isWorthSavingPartial(body)) {
        const payload: LeadResponseBody = { ok: false, errors: { contact: 'Nothing to save yet.' } };
        res.status(200).json(payload);
        return;
      }
    } else if (!valid) {
      const payload: LeadResponseBody = { ok: false, errors };
      res.status(400).json(payload);
      return;
    }

    const source = resolveSource(req, cleaned);
    const input: LeadInput = { ...cleaned, source, partial: isPartial };

    const lead = await ctx.leads.upsertByConversation(input);

    await ctx.analytics.record({
      name: isPartial ? 'lead_partial_saved' : 'lead_captured',
      conversationId: lead.conversationId,
      source: lead.source,
      props: {
        leadId: lead.id,
        eventType: lead.eventType ?? 'unspecified',
        headcountBand: headcountBand(lead.headcount),
        partial: lead.partial,
        hasEmail: Boolean(lead.email),
        hasPhone: Boolean(lead.phone),
      },
    });

    // Fire and forget: the lead is already durable, so a slow SMTP server must
    // not hold up the confirmation screen.
    void ctx.notifier.notifyNewLead(lead);

    const payload: LeadResponseBody = {
      ok: true,
      leadId: lead.id,
      confirmation: confirmationCopy(ctx),
    };
    res.status(isPartial ? 202 : 201).json(payload);
  });

  return router;
}

/** `?src=` wins, then the body, then the referrer, then "direct". */
function resolveSource(req: Request, cleaned: LeadInput): string | null {
  const query = typeof req.query.src === 'string' ? req.query.src.slice(0, 120) : null;
  if (query) return query;
  if (cleaned.source) return cleaned.source;

  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer) {
    try {
      const url = new URL(referer);
      const src = url.searchParams.get('src');
      if (src) return src.slice(0, 120);
      return `referrer:${url.hostname}`.slice(0, 120);
    } catch {
      // Unparseable referrer — fall through.
    }
  }
  return null;
}
