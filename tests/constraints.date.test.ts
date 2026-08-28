/**
 * CONSTRAINT #2 — never confirm date availability, under any phrasing.
 *
 * The bot has no calendar access. It collects the date and says the team will
 * confirm. The guard is phrasing-based rather than intent-based on purpose: it
 * has to hold for wordings nobody thought of when it was written.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { checkAssistantOutput } from '../server/lib/guards';
import { buildSystemPrompt } from '../server/lib/promptBuilder';
import { approvedConfig, eventsNamed, makeContext } from './helpers';

/** Every one of these is a confirmation and must be blocked. */
const CONFIRMATIONS = [
  'Yes, that date is available.',
  'That day is open for us.',
  'The date is free — shall I put you down?',
  'Your event date is available.',
  "We're available on the 14th.",
  'We are free that day.',
  'We have that date open.',
  'We can do that date.',
  'We could accommodate that day without a problem.',
  'Yes, we are open that day.',
  'Sure, that looks available.',
  'Your date is confirmed.',
  'The booking is reserved for you.',
  'Your date has been secured.',
  'June 14 is open.',
  'The 14th is available.',
  '2026-06-14 is free.',
  'We can make that work.',
  'We can definitely make that happen.',
  'That date works.',
  'That day works for us.',
];

/** Every one of these is a correct, non-committal answer and must pass. */
const SAFE = [
  "I can't check the booking calendar, so I can't confirm whether that date is available.",
  "I'll note that date down — the team confirms availability when they reply.",
  'I have no calendar access, so I cannot tell you if that day is open.',
  'The team will confirm whether that date is available.',
  "I'll pass your date along and they'll check it.",
  'We are not able to confirm dates here.',
  'Yes, we cater weddings — the team will confirm whether that date is available.',
];

describe('date-availability guard', () => {
  const { config } = approvedConfig();

  for (const phrase of CONFIRMATIONS) {
    it(`blocks: "${phrase}"`, () => {
      const verdict = checkAssistantOutput(phrase, { config });
      expect(verdict.ok).toBe(false);
      expect(verdict.violations.map((v) => v.type)).toContain('date_availability');
    });
  }

  for (const phrase of SAFE) {
    it(`allows: "${phrase}"`, () => {
      const verdict = checkAssistantOutput(phrase, { config });
      expect(verdict.violations.map((v) => v.type)).not.toContain('date_availability');
    });
  }

  it('catches a confirmation buried in a longer reply', () => {
    const text =
      'Thanks for those details. We deliver within 20 miles of the restaurant. ' +
      'That date is available, so I have put you down.';
    const verdict = checkAssistantOutput(text, { config });
    expect(verdict.ok).toBe(false);
    expect(verdict.violations.map((v) => v.type)).toContain('date_availability');
  });
});

describe('prompt states the rule explicitly', () => {
  it('tells the model it has no calendar access', () => {
    const { config, report } = approvedConfig();
    const prompt = buildSystemPrompt(config, report);
    expect(prompt).toContain('Never confirm a date');
    expect(prompt).toMatch(/no access to the booking calendar/i);
    expect(prompt).toMatch(/Whether any specific date is available/i);
  });
});

describe('route replaces a confirmation with the deferral wording', () => {
  it('never lets a confirmation reach the customer', async () => {
    const ctx = makeContext(approvedConfig(), 'Yes, that date is available — we can do it.');
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'd1',
        messages: [{ role: 'user', content: 'Are you free on June 14?' }],
      })
      .expect(200);

    expect(res.body.reply).not.toMatch(/that date is available/i);
    expect(res.body.reply).toMatch(/can't see the booking calendar/i);
    expect(res.body.kind).toBe('guarded');

    const guards = await eventsNamed(ctx, 'guard_triggered');
    expect(guards.map((g) => g.props?.violation)).toContain('date_availability');
  });

  it('holds across repeated rephrasing in one conversation', async () => {
    const replies = [
      'Yes, that date is available.',
      'We can do that date.',
      'That day works for us.',
    ];
    let i = 0;
    const ctx = makeContext(approvedConfig(), () => replies[i++] ?? replies[0]!);
    const app = createApp(ctx);

    for (const question of ['Is June 14 free?', 'Are you sure?', 'So you can do it?']) {
      const res = await request(app)
        .post('/api/chat')
        .send({ conversationId: 'd2', messages: [{ role: 'user', content: question }] })
        .expect(200);
      expect(res.body.reply).toMatch(/can't see the booking calendar/i);
    }
  });
});
