/**
 * CONSTRAINT #3 — allergy and dietary-restriction questions escalate to a human,
 * every time, and never reach the model.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { buildSystemPrompt } from '../server/lib/promptBuilder';
import { buildAllergyResponse, detectAllergyIntent } from '../shared/escalation';
import { approvedConfig, eventsNamed, makeContext } from './helpers';

const MUST_ESCALATE = [
  'Do you have anything for a nut allergy?',
  'I am allergic to peanuts.',
  'What allergens are in the biryani?',
  'My daughter has anaphylaxis, is this ok?',
  'She carries an EpiPen — what can she eat?',
  'I have celiac disease.',
  'Do you do coeliac-friendly food?',
  'Is anything gluten free?',
  'I am lactose intolerant.',
  'Do you have a dairy free option?',
  'Any nut-free dishes?',
  'Is there shellfish in the kurma?',
  'Does it contain sesame?',
  'How do you handle cross-contamination?',
  'Is there any cross contact with nuts in your kitchen?',
  'Is the dosa safe for someone with a wheat allergy?',
  'Is this safe to eat if I react to dairy?',
  'Can my son eat the sambar?',
  'Is the kurma free of nuts?',
  'Do you have anything without dairy?',
  'We need halal options.',
  'Is the food kosher?',
  'Some guests are Jain.',
  'We need no onion no garlic dishes.',
  'One guest has a dietary restriction.',
  'A few people have food sensitivities.',
  'Do you cater for special diets?',
];

/** Ordinary preference questions — the bot may answer these from config. */
const MUST_NOT_ESCALATE = [
  'Do you have vegan options?',
  'What vegetarian dishes do you cater?',
  'How spicy is the Chettinad chicken?',
  'What is in the Classic Buffet?',
  'How much notice do you need?',
  'Do you deliver to 75001?',
  'Is setup included?',
];

describe('allergy detection', () => {
  for (const message of MUST_ESCALATE) {
    it(`escalates: "${message}"`, () => {
      expect(detectAllergyIntent(message).escalate).toBe(true);
    });
  }

  for (const message of MUST_NOT_ESCALATE) {
    it(`does not escalate: "${message}"`, () => {
      expect(detectAllergyIntent(message).escalate).toBe(false);
    });
  }

  it('is case insensitive', () => {
    expect(detectAllergyIntent('NUT ALLERGY').escalate).toBe(true);
    expect(detectAllergyIntent('Gluten Free?').escalate).toBe(true);
  });

  it('handles empty input without throwing', () => {
    expect(detectAllergyIntent('').escalate).toBe(false);
  });
});

describe('escalation wording', () => {
  it('uses the manager-approved wording and gives the phone number', () => {
    const { config } = approvedConfig();
    const reply = buildAllergyResponse(config);
    expect(reply).toContain('(555) 010-4477');
    expect(reply).toMatch(/hand you to a person/i);
  });

  it('still hands off when no wording is approved', () => {
    const { config } = approvedConfig();
    const bare = {
      ...config,
      escalation: { ...config.escalation, allergy_message: null },
    };
    const reply = buildAllergyResponse(bare);
    expect(reply).toMatch(/allergy-related/i);
    expect(reply).toContain('(555) 010-4477');
  });

  it('never claims anything is safe', () => {
    const { config } = approvedConfig();
    expect(buildAllergyResponse(config)).not.toMatch(/\bsafe for\b/i);
  });
});

describe('route: the model is never consulted', () => {
  it.each(MUST_ESCALATE.slice(0, 10))('escalates without a model call: %s', async (message) => {
    const ctx = makeContext(approvedConfig(), 'This dish is completely safe for nut allergies.');
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({ conversationId: 'a1', messages: [{ role: 'user', content: message }] })
      .expect(200);

    expect(ctx.model.calls).toHaveLength(0);
    expect(res.body.kind).toBe('allergy_escalation');
    expect(res.body.escalated).toBe(true);
    expect(res.body.reply).toContain('(555) 010-4477');

    const escalations = await eventsNamed(ctx, 'escalation_phone');
    expect(escalations).toHaveLength(1);
    expect(escalations[0]?.props?.reason).toBe('allergy');
  });

  it('escalates even when the allergy question is buried mid-message', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/chat')
      .send({
        conversationId: 'a2',
        messages: [
          {
            role: 'user',
            content:
              'Hi, we need catering for 40 on the 3rd, delivered. Also one guest is allergic to sesame.',
          },
        ],
      })
      .expect(200);

    expect(ctx.model.calls).toHaveLength(0);
    expect(res.body.kind).toBe('allergy_escalation');
  });
});

describe('prompt states the rule explicitly', () => {
  it('forbids safety claims and requires the phone handoff', () => {
    const { config, report } = approvedConfig();
    const prompt = buildSystemPrompt(config, report);
    expect(prompt).toContain('Allergies and dietary restrictions go to a person');
    expect(prompt).toMatch(/Never say a dish is "safe for" anyone/i);
    expect(prompt).toMatch(/Never reason about ingredients from a dish name/i);
  });
});
