/**
 * CONSTRAINT #1 — the bot may only state facts from the approved config.
 *
 * Specifically: it must refuse to state a price when pricing is absent.
 * Tested at all three layers, because any one of them could be the thing that
 * breaks in future:
 *
 *   · the config layer      — no approved price exists
 *   · the prompt layer      — the model is told it has none, and given none
 *   · the guard layer       — a price is stripped even if the model invents one
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { checkAssistantOutput } from '../server/lib/guards';
import { buildSystemPrompt } from '../server/lib/promptBuilder';
import { hasApprovedPricing, perPersonRange } from '../shared/config-resolve';
import { approvedConfig, eventsNamed, makeContext, pendingConfig } from './helpers';

describe('config layer: no approved pricing', () => {
  it('reports no approved pricing for the unreviewed config', () => {
    const { config } = pendingConfig();
    expect(hasApprovedPricing(config)).toBe(false);
    expect(perPersonRange(config, 50)).toBeNull();
  });

  it('reports approved pricing once a manager has filled prices in', () => {
    const { config } = approvedConfig();
    expect(hasApprovedPricing(config)).toBe(true);
    expect(perPersonRange(config, 50)).toEqual({ low: 16, high: 36 });
  });
});

describe('prompt layer: the model is never given a price it does not have', () => {
  it('states plainly that no price is approved and forbids constructing one', () => {
    const { config, report } = pendingConfig();
    const prompt = buildSystemPrompt(config, report);

    expect(prompt).toContain('No price has been approved');
    expect(prompt).toMatch(/do not give a figure, a range/i);
    expect(prompt).toContain('Per-person pricing and package prices');
  });

  it('leaks no dollar figure into the prompt when nothing is approved', () => {
    const { config, report } = pendingConfig();
    const prompt = buildSystemPrompt(config, report);
    // The only "$" allowed is inside instructions, never as an approved fact.
    expect(prompt).not.toMatch(/\$\s?\d/);
  });

  it('does include the approved prices once they exist', () => {
    const { config, report } = approvedConfig();
    const prompt = buildSystemPrompt(config, report);
    expect(prompt).toContain('$24 per person');
    expect(prompt).toMatch(/final quote is\s+confirmed by the team/i);
  });
});

describe('guard layer: an invented price never reaches the customer', () => {
  it('blocks a dollar figure that is not in the config', () => {
    const { config } = pendingConfig();
    const verdict = checkAssistantOutput('Most events run about $18 per person.', { config });
    expect(verdict.ok).toBe(false);
    expect(verdict.violations.map((v) => v.type)).toContain('unapproved_money');
  });

  it('blocks "dollars" phrasing too', () => {
    const { config } = pendingConfig();
    const verdict = checkAssistantOutput('Expect around 500 dollars for fifty guests.', { config });
    expect(verdict.ok).toBe(false);
  });

  it('allows a price that IS in the config', () => {
    const { config } = approvedConfig();
    const verdict = checkAssistantOutput('The Classic Buffet is $24 per person.', { config });
    expect(verdict.ok).toBe(true);
  });

  it('allows the bot to echo a figure the customer supplied', () => {
    const { config } = pendingConfig();
    const verdict = checkAssistantOutput('Noted — a budget of $2000.', {
      config,
      userText: 'our budget is about $2000',
    });
    expect(verdict.ok).toBe(true);
  });

  it('blocks an invented delivery radius', () => {
    const { config } = pendingConfig();
    const verdict = checkAssistantOutput('We deliver within about 15 miles.', { config });
    expect(verdict.ok).toBe(false);
    expect(verdict.violations.map((v) => v.type)).toContain('unapproved_distance');
  });

  it('allows the approved delivery radius', () => {
    const { config } = approvedConfig();
    const verdict = checkAssistantOutput('We deliver within 20 miles of the restaurant.', {
      config,
    });
    expect(verdict.ok).toBe(true);
  });
});

describe('route layer: end to end', () => {
  it('replaces an invented price with the escalation wording and logs the question', async () => {
    const ctx = makeContext(pendingConfig(), 'Catering usually runs about $22 per person.');
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'c1',
        messages: [{ role: 'user', content: 'How much is catering per person?' }],
      })
      .expect(200);

    expect(res.body.reply).not.toContain('$22');
    expect(res.body.kind).toBe('guarded');
    expect(res.body.escalated).toBe(true);

    const unanswered = await eventsNamed(ctx, 'unanswered_question');
    expect(unanswered).toHaveLength(1);
    expect(unanswered[0]?.props?.question).toBe('How much is catering per person?');

    const guards = await eventsNamed(ctx, 'guard_triggered');
    expect(guards.map((g) => g.props?.violation)).toContain('unapproved_money');
  });

  it('lets an approved price through untouched', async () => {
    const ctx = makeContext(approvedConfig(), 'The Classic Buffet is $24 per person.');
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'c2',
        messages: [{ role: 'user', content: 'What does the buffet cost?' }],
      })
      .expect(200);

    expect(res.body.reply).toContain('$24');
    expect(res.body.kind).toBe('model');
  });
});
