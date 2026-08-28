/**
 * Allergy / dietary-restriction detection.
 *
 * Constraint #3: these questions ALWAYS go to a human on the phone. This is
 * enforced in three independent places:
 *
 *   1. Here, in code, on the client — the message never reaches the model.
 *   2. Here, in code, on the server — in case the client is bypassed.
 *   3. In the system prompt — for anything the keyword list misses.
 *
 * The keyword list is deliberately broad. A false positive costs one extra tap
 * ("that wasn't an allergy question" → carry on). A false negative is a safety
 * problem. The trade is not close.
 *
 * `vegan` and `vegetarian` are deliberately NOT triggers: those are attributes
 * the config marks explicitly, and the bot is allowed to repeat them.
 */

import type { CateringConfig } from './config-types';

/**
 * Substrings checked against the lowercased message. Stems (e.g. "allerg") are
 * used where every inflection should match.
 */
export const ALLERGY_STEMS: readonly string[] = [
  'allerg', // allergy, allergies, allergic, allergen(s)
  'anaphyla', // anaphylaxis, anaphylactic
  'epipen',
  'epi-pen',
  'epi pen',
  'celiac',
  'coeliac',
  'gluten',
  'lactose',
  'intoleran', // intolerant, intolerance
  'cross-contam',
  'cross contam',
  'cross-contact',
  'cross contact',
  'peanut',
  'tree nut',
  'treenut',
  'nut-free',
  'nut free',
  'shellfish',
  'shell fish',
  'sesame',
  'dairy-free',
  'dairy free',
  'egg-free',
  'egg free',
  'soy-free',
  'soy free',
  'halal',
  'kosher',
  'jain',
  'satvik',
  'sattvic',
  'no onion no garlic',
  'no-onion-no-garlic',
  'dietary restriction',
  'dietary requirement',
  'dietary need',
  'special diet',
  'medical diet',
  'food sensitiv',
  'sensitivit',
];

/** Phrasings that ask for a safety guarantee without naming an allergen. */
export const ALLERGY_PATTERNS: readonly RegExp[] = [
  /\bsafe\s+(?:for|to\s+eat|if|with)\b/i,
  /\bis\s+(?:it|this|that|the\s+\w+)\s+safe\b/i,
  /\bcan\s+(?:my|our|a|an|someone|somebody|people)\s+[\w\s]{0,20}\beat\b/i,
  /\bfree\s+of\b/i,
  /\bwithout\s+(?:any\s+)?(?:nuts?|dairy|gluten|eggs?|soy|sesame|milk|wheat)\b/i,
  /\breact(?:ion|s)?\s+to\b/i,
];

export interface AllergyCheck {
  escalate: boolean;
  /** Which stems/patterns fired — logged for analytics, never shown to users. */
  matched: string[];
}

export function detectAllergyIntent(text: string): AllergyCheck {
  const haystack = (text ?? '').toLowerCase();
  if (haystack.trim() === '') return { escalate: false, matched: [] };

  const matched: string[] = [];

  for (const stem of ALLERGY_STEMS) {
    if (haystack.includes(stem)) matched.push(stem);
  }
  for (const pattern of ALLERGY_PATTERNS) {
    if (pattern.test(haystack)) matched.push(pattern.source);
  }

  return { escalate: matched.length > 0, matched };
}

/**
 * The exact wording shown for an allergy question. Uses the manager-approved
 * `escalation.allergy_message` when present, and falls back to a safe built-in
 * otherwise — the handoff itself is never skipped, config or no config.
 */
export function buildAllergyResponse(config: CateringConfig): string {
  const phone = config.restaurant.phone;
  const approved = config.escalation.allergy_message;

  const opener =
    approved ??
    "For anything allergy-related I have to hand you to a person — I'm not able to give " +
      'safety advice about ingredients or how our kitchen handles cross-contact.';

  const call = phone
    ? `Please call us at ${phone} and the team will talk it through with you properly.`
    : 'Please call the restaurant directly and the team will talk it through with you properly.';

  const hours = config.escalation.phone_hours_note;

  return [opener, call, hours].filter(Boolean).join(' ');
}

/**
 * The wording for anything the config doesn't cover. Constraint #1: treat this
 * as a successful outcome, so it always ends with a single next step.
 */
export function buildUnknownResponse(config: CateringConfig, opts?: { offerForm?: boolean }): string {
  const phone = config.restaurant.phone;
  const offerForm = opts?.offerForm ?? true;

  const opener = "I don't have an approved answer for that one, and I'd rather not guess.";
  const call = phone ? `Our team can tell you directly — call ${phone}.` : 'Our team can tell you directly.';
  const form = offerForm
    ? 'Or leave your details and they’ll come back to you with an answer.'
    : '';

  return [opener, call, form].filter(Boolean).join(' ');
}

/** The only acceptable answer to "is my date available?". */
export function buildDateResponse(config: CateringConfig): string {
  const responseTime = config.escalation.response_time;
  const when = responseTime ? ` They confirm ${responseTime}.` : '';
  return (
    "I can't see the booking calendar, so I can't confirm whether a date is open — " +
    `our team checks that themselves.${when} I'll pass your date along with the rest of your details.`
  );
}
