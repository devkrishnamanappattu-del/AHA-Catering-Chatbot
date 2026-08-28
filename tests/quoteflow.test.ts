/**
 * The guided flow: one question per turn, resumable from answers alone, and
 * skipping is not the same as never being asked.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import {
  abandonedAtStep,
  currentStep,
  QUOTE_STEPS,
  QUOTE_STEP_ORDER,
  stepProgress,
} from '../shared/quote';
import { createApp } from '../server/app';
import { approvedConfig, makeContext } from './helpers';

describe('step derivation', () => {
  it('starts at the date', () => {
    expect(currentStep({})).toBe('date');
  });

  it('walks the steps in order as answers arrive', () => {
    expect(currentStep({ eventDate: '2026-06-14' })).toBe('headcount');
    expect(currentStep({ eventDate: '2026-06-14', headcount: 50 })).toBe('eventType');
    expect(
      currentStep({ eventDate: '2026-06-14', headcount: 50, eventType: 'corporate' }),
    ).toBe('fulfillment');
    expect(
      currentStep({
        eventDate: '2026-06-14',
        headcount: 50,
        eventType: 'corporate',
        fulfillment: 'delivery',
      }),
    ).toBe('contact');
  });

  it('treats a skipped step as answered, so it is not asked twice', () => {
    // null = asked and skipped; undefined = not asked yet.
    expect(currentStep({ eventDate: null })).toBe('headcount');
    expect(currentStep({ eventDate: null, headcount: null })).toBe('eventType');
  });

  it('needs a name plus one contact method to leave the contact step', () => {
    const base = { eventDate: null, headcount: null, eventType: null, fulfillment: null };
    expect(currentStep({ ...base, name: 'Asha' })).toBe('contact');
    expect(currentStep({ ...base, email: 'a@b.test' })).toBe('contact');
    expect(currentStep({ ...base, name: 'Asha', email: 'a@b.test' })).toBe('review');
    expect(currentStep({ ...base, name: 'Asha', phone: '5550104477' })).toBe('review');
  });

  it('reports progress without counting the review screen', () => {
    expect(stepProgress('date')).toEqual({ current: 1, total: 5 });
    expect(stepProgress('contact')).toEqual({ current: 5, total: 5 });
  });
});

describe('abandonment attribution', () => {
  it('names the step after the last one completed', () => {
    expect(abandonedAtStep(null)).toBe('date');
    expect(abandonedAtStep('date')).toBe('headcount');
    expect(abandonedAtStep('fulfillment')).toBe('contact');
    expect(abandonedAtStep('contact')).toBe('review');
    expect(abandonedAtStep('review')).toBe('review');
  });
});

describe('step copy', () => {
  it('asks exactly one question per step', () => {
    for (const step of QUOTE_STEP_ORDER) {
      const { question } = QUOTE_STEPS[step];
      expect(question.length).toBeGreaterThan(0);
      // Two question marks would mean two questions in one turn.
      expect((question.match(/\?/g) ?? []).length).toBeLessThanOrEqual(1);
    }
  });

  it('does not promise availability on the date step', () => {
    const { question, hint } = QUOTE_STEPS.date;
    const text = `${question} ${hint ?? ''}`.toLowerCase();
    expect(text).not.toContain('is available');
    expect(text).not.toContain('check availability');
    expect(hint).toMatch(/team confirms/i);
    expect(hint).toMatch(/check the calendar/i);
  });
});

describe('freeform breakout', () => {
  it('passes the current step to the model so the reply can point back', async () => {
    const ctx = makeContext(approvedConfig(), 'Setup is included with the Celebration Feast.');
    const app = createApp(ctx);

    await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'f1',
        messages: [{ role: 'user', content: 'Wait, is setup included?' }],
        flowStep: 'headcount',
      })
      .expect(200);

    const sent = ctx.model.calls[0];
    const lastMessage = sent?.messages.at(-1)?.content ?? '';
    expect(lastMessage).toContain('Wait, is setup included?');
    expect(lastMessage).toContain('"headcount" step');
    expect(lastMessage).toMatch(/point them back to that step/i);
  });

  it('adds no flow note when the customer is not in the flow', async () => {
    const ctx = makeContext(approvedConfig(), 'We need 72 hours notice.');
    const app = createApp(ctx);

    await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'f2',
        messages: [{ role: 'user', content: 'How much notice do you need?' }],
      })
      .expect(200);

    expect(ctx.model.calls[0]?.messages.at(-1)?.content).toBe('How much notice do you need?');
  });

  it('ignores an unknown step name rather than injecting nonsense', async () => {
    const ctx = makeContext(approvedConfig(), 'Sure.');
    const app = createApp(ctx);

    await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'f3',
        messages: [{ role: 'user', content: 'Hello' }],
        flowStep: 'not-a-step',
      })
      .expect(200);

    expect(ctx.model.calls[0]?.messages.at(-1)?.content).toBe('Hello');
  });
});

describe('request hygiene', () => {
  it('rejects a request with no conversation id', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);
    await request(app)
      .post('/api/chat')
      .send({ messages: [{ role: 'user', content: 'hi' }] })
      .expect(400);
  });

  it('rejects a malformed messages array', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);
    await request(app).post('/api/chat').send({ conversationId: 'x', messages: 'hi' }).expect(400);
    await request(app)
      .post('/api/chat')
      .send({ conversationId: 'x', messages: [{ role: 'system', content: 'hi' }] })
      .expect(400);
  });

  it('rejects an over-long conversation', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);
    const messages = Array.from({ length: 60 }, (_, i) => ({
      role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `m${i}`,
    }));
    await request(app).post('/api/chat').send({ conversationId: 'x', messages }).expect(400);
  });
});
