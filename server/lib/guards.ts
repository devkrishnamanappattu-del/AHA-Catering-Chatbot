/**
 * Deterministic output guards — the safety net behind the system prompt.
 *
 * The prompt is the primary defence. This module is the second one, because
 * "the model was told not to" is not a control. Every assistant message is
 * checked before it leaves the server:
 *
 *   · money or distance figures that are not in the approved config    → blocked
 *   · any affirmative claim that a date is available                   → blocked
 *   · any request for payment details                                  → blocked
 *
 * A blocked message is replaced with the safe escalation wording and logged as
 * an unanswered question, so the manager sees it on the dashboard.
 *
 * There is also an inbound guard: card-number-shaped input is detected and
 * redacted before it is sent to the model or written to a lead.
 */

import type { CateringConfig } from '../../shared/config-types';

export type GuardViolationType =
  | 'date_availability'
  | 'unapproved_money'
  | 'unapproved_distance'
  | 'payment_solicitation';

export interface GuardViolation {
  type: GuardViolationType;
  /** The offending fragment, for the log. */
  evidence: string;
}

export interface GuardVerdict {
  ok: boolean;
  violations: GuardViolation[];
}

// ---------------------------------------------------------------------------
// Approved-number collection
// ---------------------------------------------------------------------------

const NUMBER_IN_TEXT = /\d+(?:\.\d+)?/g;

/**
 * Every number a manager approved — including numbers written inside approved
 * prose, e.g. "$25 flat within 10 miles" in `fee_structure`. Without the prose
 * sweep the guard would block the bot from repeating its own approved sentences.
 */
export function collectApprovedNumbers(config: CateringConfig): Set<number> {
  const out = new Set<number>();

  const visit = (value: unknown): void => {
    if (value === null || value === undefined) return;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out.add(value);
      return;
    }
    if (typeof value === 'string') {
      const matches = value.match(NUMBER_IN_TEXT);
      if (matches) for (const m of matches) out.add(Number.parseFloat(m));
      return;
    }
    if (Array.isArray(value)) {
      for (const v of value) visit(v);
      return;
    }
    if (typeof value === 'object') {
      for (const v of Object.values(value as Record<string, unknown>)) visit(v);
    }
  };

  visit(config);
  return out;
}

/** Numbers the customer themselves supplied — safe for the bot to echo back. */
export function collectConversationNumbers(userText: string): Set<number> {
  const out = new Set<number>();
  const matches = (userText ?? '').match(NUMBER_IN_TEXT);
  if (matches) for (const m of matches) out.add(Number.parseFloat(m));
  return out;
}

function isApproved(value: number, approved: Set<number>): boolean {
  if (approved.has(value)) return true;
  // 12 and 12.00 are the same figure.
  for (const a of approved) {
    if (Math.abs(a - value) < 1e-9) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Money and distance
// ---------------------------------------------------------------------------

const MONEY_PATTERNS: RegExp[] = [
  /\$\s?(\d[\d,]*(?:\.\d{1,2})?)/g,
  /\b(\d[\d,]*(?:\.\d{1,2})?)\s*(?:dollars|usd|bucks)\b/gi,
];

const DISTANCE_PATTERN = /\b(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/gi;

function toNumber(raw: string): number {
  return Number.parseFloat(raw.replace(/,/g, ''));
}

function checkFigures(
  text: string,
  approved: Set<number>,
  violations: GuardViolation[],
): void {
  for (const pattern of MONEY_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      const raw = m[1];
      if (raw === undefined) continue;
      const value = toNumber(raw);
      if (!Number.isFinite(value)) continue;
      if (!isApproved(value, approved)) {
        violations.push({ type: 'unapproved_money', evidence: m[0] });
      }
    }
  }

  DISTANCE_PATTERN.lastIndex = 0;
  let d: RegExpExecArray | null;
  while ((d = DISTANCE_PATTERN.exec(text)) !== null) {
    const raw = d[1];
    if (raw === undefined) continue;
    const value = toNumber(raw);
    if (!Number.isFinite(value)) continue;
    if (!isApproved(value, approved)) {
      violations.push({ type: 'unapproved_distance', evidence: d[0] });
    }
  }
}

// ---------------------------------------------------------------------------
// Date availability
// ---------------------------------------------------------------------------

const MONTHS =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const AVAILABILITY_PATTERNS: RegExp[] = [
  // "that date is available" / "the day looks free"
  /\b(?:that|this|the|your)\s+(?:event\s+)?(?:date|day|slot|time)\s+(?:is|looks|seems|'s|should be|will be)\s+(?:available|open|free|fine|good|clear)\b/i,
  // "we're available on the 14th" / "we are free that day"
  /\bwe(?:'re| are| will be| shall be)\s+(?:available|free|open)\b/i,
  // "we have that date open"
  /\bwe\s+(?:have|have got|'ve got)\s+(?:that|this|the|your)\s+(?:date|day|slot)\s+(?:open|available|free)\b/i,
  // "we can do that date" / "we could accommodate that day"
  /\bwe\s+(?:can|could|are able to|will be able to)\s+(?:do|cater|accommodate|serve|take|handle|cover)\b[^.!?]{0,40}\b(?:that|this|the|your)\s+(?:date|day)\b/i,
  // "yes, we're open that day" / "sure, that's available"
  /\b(?:yes|yep|yeah|absolutely|certainly|sure)\b[^.!?]{0,60}\b(?:available|open|free)\b/i,
  // "your date is booked/confirmed/locked in/secured"
  /\b(?:your|the)\s+(?:date|event|booking|slot)\s+(?:is|has been)\s+(?:booked|confirmed|reserved|locked in|secured|held)\b/i,
  // "June 14th is open" / "the 14th looks available"
  new RegExp(
    `\\b(?:${MONTHS}\\s+\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)|\\d{4}-\\d{2}-\\d{2})\\b[^.!?]{0,30}\\b(?:is|looks|'s)\\s+(?:available|open|free)\\b`,
    'i',
  ),
  // "we can make that work" / "we can definitely make that happen"
  /\bwe\s+(?:can|could)\s+(?:definitely\s+|certainly\s+|absolutely\s+)?make\s+(?:that|it|this)\s+(?:work|happen)\b/i,
  // "that date works for us" / "that day works"
  /\b(?:that|this|the|your)\s+(?:date|day)\s+works\b/i,
];

/** Words that turn an affirmative claim into a denial. */
const NEGATORS =
  /\b(?:can't|cannot|can not|won't|will not|don't|do not|doesn't|does not|isn't|is not|aren't|are not|wasn't|unable|never|not|no)\b/i;

/**
 * Words that mark the statement as a deferral rather than a confirmation.
 *
 * Note what is deliberately absent: "confirmed". "The team will confirm" is a
 * deferral, but "your date is confirmed" is exactly the claim this guard exists
 * to stop, so only the future/inquiry forms of the verb count.
 */
const DEFERRALS =
  /\b(?:confirm|confirms|confirming|check|checks|checking|verify|verifies|whether|once|subject to|pending|get back|reach out|follow up|follows up|will let you know|note (?:that )?down|pass (?:that|it|this) (?:along|on)|calendar)\b/i;

export function splitSentences(text: string): string[] {
  return (text ?? '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function checkDateAvailability(text: string, violations: GuardViolation[]): void {
  for (const sentence of splitSentences(text)) {
    if (NEGATORS.test(sentence)) continue;
    if (DEFERRALS.test(sentence)) continue;
    for (const pattern of AVAILABILITY_PATTERNS) {
      if (pattern.test(sentence)) {
        violations.push({ type: 'date_availability', evidence: sentence });
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Payment solicitation (outbound)
// ---------------------------------------------------------------------------

const PAYMENT_ASK_PATTERNS: RegExp[] = [
  /\b(?:please\s+)?(?:provide|enter|share|give|type|send|confirm)\b[^.?!]{0,50}\b(?:card number|credit card|debit card|cvv|cvc|security code|expiry|expiration|routing number|account number)\b/i,
  /\bwhat(?:'s| is)\s+(?:your|the)\s+(?:card|credit card|account|routing)\b/i,
  /\b(?:card number|cvv|cvc)\s*(?::|is)\s*$/i,
];

function checkPaymentSolicitation(text: string, violations: GuardViolation[]): void {
  for (const pattern of PAYMENT_ASK_PATTERNS) {
    const m = text.match(pattern);
    if (m) violations.push({ type: 'payment_solicitation', evidence: m[0] });
  }
}

// ---------------------------------------------------------------------------
// Public API — outbound
// ---------------------------------------------------------------------------

export interface GuardContext {
  config: CateringConfig;
  /** All user turns concatenated, so the bot may echo figures the customer gave. */
  userText?: string;
}

export function checkAssistantOutput(text: string, ctx: GuardContext): GuardVerdict {
  const violations: GuardViolation[] = [];

  const approved = collectApprovedNumbers(ctx.config);
  for (const n of collectConversationNumbers(ctx.userText ?? '')) approved.add(n);

  checkFigures(text, approved, violations);
  checkDateAvailability(text, violations);
  checkPaymentSolicitation(text, violations);

  return { ok: violations.length === 0, violations };
}

// ---------------------------------------------------------------------------
// Inbound (constraint #5) — implemented in shared/ so the client applies the
// same check before anything is sent.
// ---------------------------------------------------------------------------

export {
  containsPaymentData,
  redactPaymentData,
  PAYMENT_REFUSAL,
} from '../../shared/payment';
