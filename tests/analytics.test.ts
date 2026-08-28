/**
 * Analytics — with particular attention to the unanswered-question log, which is
 * the output that tells the manager which config fields to fill in next.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { MemoryAnalyticsStore, summarize } from '../server/lib/analyticsStore';
import type { AnalyticsEvent, StoredLead } from '../shared/types';
import { approvedConfig, eventsNamed, makeContext, pendingConfig } from './helpers';

function event(
  name: AnalyticsEvent['name'],
  conversationId: string,
  props: Record<string, string | number | boolean | null> = {},
): AnalyticsEvent {
  return { id: `${name}-${conversationId}-${Math.random()}`, ts: new Date().toISOString(), name, conversationId, source: null, props };
}

function lead(partial: Partial<StoredLead>): StoredLead {
  return {
    id: Math.random().toString(36).slice(2),
    conversationId: 'c',
    name: 'A',
    email: 'a@b.test',
    phone: null,
    eventDate: null,
    headcount: null,
    eventType: null,
    fulfillment: null,
    zip: null,
    notes: null,
    source: null,
    partial: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

describe('unanswered questions', () => {
  it('logs the question verbatim when the model declares it has no answer', async () => {
    const ctx = makeContext(
      pendingConfig(),
      '[[NO_ANSWER]] I don’t have that one — the team can tell you directly.',
    );
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'u1',
        messages: [{ role: 'user', content: 'Do you provide linens and tablecloths?' }],
      })
      .expect(200);

    // The control marker must never be shown to the customer.
    expect(res.body.reply).not.toContain('NO_ANSWER');
    expect(res.body.reply).not.toMatch(/\[\[/);
    expect(res.body.escalated).toBe(true);

    const logged = await eventsNamed(ctx, 'unanswered_question');
    expect(logged).toHaveLength(1);
    expect(logged[0]?.props?.question).toBe('Do you provide linens and tablecloths?');
    expect(logged[0]?.props?.reason).toBe('no_approved_fact');
  });

  it('logs the question when a guard blocks the reply instead', async () => {
    const ctx = makeContext(pendingConfig(), 'Delivery is about 12 miles.');
    const app = createApp(ctx);

    await request(app)
      .post('/api/chat')
      .send({ conversationId: 'u2', messages: [{ role: 'user', content: 'How far do you deliver?' }] })
      .expect(200);

    const logged = await eventsNamed(ctx, 'unanswered_question');
    expect(logged).toHaveLength(1);
    expect(logged[0]?.props?.question).toBe('How far do you deliver?');
    expect(String(logged[0]?.props?.reason)).toContain('guard_blocked');
  });

  it('does not log a question the bot answered', async () => {
    const ctx = makeContext(approvedConfig(), 'We need 72 hours notice.');
    const app = createApp(ctx);

    await request(app)
      .post('/api/chat')
      .send({ conversationId: 'u3', messages: [{ role: 'user', content: 'How much notice?' }] })
      .expect(200);

    expect(await eventsNamed(ctx, 'unanswered_question')).toHaveLength(0);
  });

  it('surfaces them newest first in the summary', () => {
    const events = [
      { ...event('unanswered_question', 'a', { question: 'Older?' }), ts: '2026-01-01T00:00:00.000Z' },
      { ...event('unanswered_question', 'b', { question: 'Newer?' }), ts: '2026-02-01T00:00:00.000Z' },
    ];
    const summary = summarize(events, []);
    expect(summary.unansweredCount).toBe(2);
    expect(summary.unansweredQuestions[0]?.question).toBe('Newer?');
  });
});

describe('funnel and abandonment', () => {
  it('names the step a conversation was sitting on when it went quiet', () => {
    const events = [
      event('conversation_started', 'a'),
      event('quote_flow_started', 'a'),
      event('quote_step_completed', 'a', { step: 'date' }),
      event('quote_step_completed', 'a', { step: 'headcount' }),
      // stops here — was on eventType

      event('conversation_started', 'b'),
      event('quote_flow_started', 'b'),
      // never answered anything — was on date

      event('conversation_started', 'c'),
      event('quote_flow_started', 'c'),
      event('quote_step_completed', 'c', { step: 'date' }),
      event('quote_step_completed', 'c', { step: 'headcount' }),
      event('quote_step_completed', 'c', { step: 'eventType' }),
      event('quote_step_completed', 'c', { step: 'fulfillment' }),
      event('quote_step_completed', 'c', { step: 'contact' }),
      event('quote_flow_completed', 'c'),
    ];

    const summary = summarize(events, [lead({ conversationId: 'c', eventType: 'wedding', headcount: 120 })]);

    expect(summary.conversationsStarted).toBe(3);
    expect(summary.reachedQuoteFlow).toBe(3);
    expect(summary.completedFlows).toBe(1);
    expect(summary.abandonedFlows).toBe(2);
    expect(summary.abandonmentByStep.eventType).toBe(1);
    expect(summary.abandonmentByStep.date).toBe(1);
  });

  it('ignores out-of-order step events when picking the furthest step', () => {
    const events = [
      event('conversation_started', 'a'),
      event('quote_flow_started', 'a'),
      event('quote_step_completed', 'a', { step: 'eventType' }),
      event('quote_step_completed', 'a', { step: 'date' }), // an edit, not a regression
    ];
    const summary = summarize(events, []);
    expect(summary.abandonmentByStep.fulfillment).toBe(1);
  });

  it('splits leads by event type, headcount band and source', () => {
    const leads = [
      lead({ eventType: 'corporate', headcount: 40, source: 'instagram' }),
      lead({ eventType: 'corporate', headcount: 250, source: 'instagram' }),
      lead({ eventType: 'wedding', headcount: 150, source: null }),
      lead({ eventType: null, headcount: null, partial: true }),
    ];
    const summary = summarize([event('conversation_started', 'a')], leads);

    expect(summary.leadsTotal).toBe(4);
    expect(summary.leadsPartial).toBe(1);
    expect(summary.leadsComplete).toBe(3);
    expect(summary.leadsByEventType.corporate).toBe(2);
    expect(summary.leadsByEventType.unspecified).toBe(1);
    expect(summary.leadsByHeadcountBand['200+']).toBe(1);
    expect(summary.leadsBySource.instagram).toBe(2);
    expect(summary.leadsBySource.direct).toBe(2);
    expect(summary.conversionRate).toBe(4);
  });

  it('counts escalations and guard trips by reason', () => {
    const events = [
      event('escalation_phone', 'a', { reason: 'allergy' }),
      event('escalation_phone', 'b', { reason: 'allergy' }),
      event('escalation_phone', 'c', { reason: 'no_approved_fact' }),
      event('guard_triggered', 'd', { violation: 'date_availability' }),
      event('payment_data_blocked', 'e'),
    ];
    const summary = summarize(events, []);
    expect(summary.escalationsToPhone).toBe(3);
    expect(summary.escalationsByReason.allergy).toBe(2);
    expect(summary.guardsByType.date_availability).toBe(1);
    expect(summary.paymentDataBlocked).toBe(1);
  });

  it('handles an empty dataset', () => {
    const summary = summarize([], []);
    expect(summary.conversationsStarted).toBe(0);
    expect(summary.conversionRate).toBe(0);
    expect(summary.unansweredQuestions).toEqual([]);
  });
});

describe('client event endpoint', () => {
  it('accepts allowlisted events', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/analytics')
      .send({ name: 'quote_flow_started', conversationId: 'e1' })
      .expect(204);

    expect(await eventsNamed(ctx, 'quote_flow_started')).toHaveLength(1);
  });

  it('rejects anything else', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/analytics')
      .send({ name: 'unanswered_question', conversationId: 'e2', props: { question: 'spoofed' } })
      .expect(400);

    expect(await ctx.analytics.all()).toHaveLength(0);
  });
});

describe('store', () => {
  it('records and reads back', async () => {
    const store = new MemoryAnalyticsStore();
    await store.record({ name: 'conversation_started', conversationId: 'z' });
    const all = await store.all();
    expect(all).toHaveLength(1);
    expect(all[0]?.ts).toBeTruthy();
  });
});

describe('admin dashboard', () => {
  it('is behind auth', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);
    const res = await request(app).get('/admin/stats');
    // 401 when a password is configured, 503 when it is not — never 200.
    expect([401, 503]).toContain(res.status);
  });
});
