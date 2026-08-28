/**
 * CONSTRAINT #5 — collect no payment information.
 *
 * Card-shaped input is refused, never forwarded to the model, and never stored.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { checkAssistantOutput } from '../server/lib/guards';
import { containsPaymentData, redactPaymentData } from '../shared/payment';
import { validateLead } from '../shared/validation';
import { approvedConfig, eventsNamed, makeContext } from './helpers';

// Standard publicly documented test numbers — not real cards.
const TEST_CARDS = ['4111111111111111', '4242 4242 4242 4242', '5500-0000-0000-0004'];

describe('inbound detection', () => {
  it.each(TEST_CARDS)('detects %s', (card) => {
    expect(containsPaymentData(`my card is ${card}`)).toBe(true);
  });

  it('ignores numbers that are not card-shaped', () => {
    expect(containsPaymentData('we need catering for 150 guests on 2026-06-14')).toBe(false);
    expect(containsPaymentData('call me on 555 010 4477')).toBe(false);
    expect(containsPaymentData('budget is about $2000')).toBe(false);
  });

  it('redacts rather than storing', () => {
    const redacted = redactPaymentData('here you go: 4111111111111111 exp 12/28');
    expect(redacted).not.toContain('4111111111111111');
    expect(redacted).toContain('[payment details removed]');
  });
});

describe('chat route', () => {
  it('refuses and does not call the model', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'p1',
        messages: [{ role: 'user', content: 'Take the deposit: 4111111111111111' }],
      })
      .expect(200);

    expect(ctx.model.calls).toHaveLength(0);
    expect(res.body.kind).toBe('payment_refusal');
    expect(res.body.reply).toMatch(/not able to take payment information/i);

    const blocked = await eventsNamed(ctx, 'payment_data_blocked');
    expect(blocked).toHaveLength(1);
  });

  it('blocks the model from asking for card details', () => {
    const { config } = approvedConfig();
    const verdict = checkAssistantOutput(
      'Great — please provide your card number to secure the booking.',
      { config },
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.violations.map((v) => v.type)).toContain('payment_solicitation');
  });

  it('still lets the bot say it does not take payment', () => {
    const { config } = approvedConfig();
    const verdict = checkAssistantOutput(
      "I can't take card details here — the team handles the deposit directly.",
      { config },
    );
    expect(verdict.ok).toBe(true);
  });
});

describe('lead route', () => {
  it('strips card data from free-text before persisting', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/lead')
      .send({
        conversationId: 'p2',
        name: 'Priya',
        email: 'priya@example.test',
        notes: 'Put it on 4111111111111111 please',
      })
      .expect(201);

    const stored = await ctx.leads.getByConversation('p2');
    expect(stored?.notes).not.toContain('4111111111111111');
    expect(stored?.notes).toContain('[payment details removed]');
  });

  it('redacts at the validation layer too', () => {
    const { cleaned } = validateLead({
      conversationId: 'x',
      name: 'A',
      email: 'a@b.test',
      notes: 'card 4242 4242 4242 4242',
    });
    expect(cleaned.notes).not.toContain('4242 4242 4242 4242');
  });
});
