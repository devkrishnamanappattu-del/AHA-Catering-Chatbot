/**
 * Lead validation, shared by the form and the server.
 *
 * The governing rule: **a partial lead is worth far more than an abandoned form.**
 * Only name plus one contact method is required. Everything else is optional and
 * a bad optional value is dropped rather than blocking the submit.
 */

import { redactPaymentData } from './payment';
import type { EventType, Fulfillment, LeadInput } from './types';

export const LIMITS = {
  name: 120,
  email: 254,
  phone: 40,
  zip: 12,
  notes: 2000,
  source: 120,
  message: 4000,
  headcountMin: 1,
  headcountMax: 100_000,
} as const;

// Deliberately permissive: one @, something either side, a dot in the domain.
// Anything stricter rejects real addresses, and a bounced email costs less than
// a lost lead.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length > 0 && v.length <= LIMITS.email && EMAIL_RE.test(v);
}

/** Digits only, ignoring formatting. 7—15 covers domestic and international. */
export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  // Reject obvious filler like 0000000000 / 1111111111.
  return !/^(\d)\1+$/.test(digits);
}

export function normalizePhone(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** US-style ZIP, but tolerant of anything short and alphanumeric. */
export function isValidZip(value: string): boolean {
  const v = value.trim();
  return v.length > 0 && v.length <= LIMITS.zip && /^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(v);
}

/** ISO `YYYY-MM-DD` and a real calendar date. */
export function isValidDate(value: string): boolean {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

export function isPastDate(value: string, today = new Date()): boolean {
  if (!isValidDate(value)) return false;
  const t = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  return new Date(`${value}T00:00:00Z`).getTime() < t.getTime();
}

export function parseHeadcount(value: unknown): number | null {
  const n =
    typeof value === 'number' ? value : Number.parseInt(String(value ?? '').replace(/\D/g, ''), 10);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < LIMITS.headcountMin || rounded > LIMITS.headcountMax) return null;
  return rounded;
}

const EVENT_TYPE_VALUES = new Set<EventType>([
  'corporate',
  'wedding',
  'party',
  'religious',
  'other',
]);
const FULFILLMENT_VALUES = new Set<Fulfillment>(['delivery', 'pickup', 'undecided']);

function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = redactPaymentData(value).trim().slice(0, max);
  return trimmed === '' ? null : trimmed;
}

export interface LeadValidation {
  valid: boolean;
  /** Field name → message. Only ever populated for the required fields. */
  errors: Record<string, string>;
  /** Sanitised, length-capped, payment-redacted. Safe to persist. */
  cleaned: LeadInput;
}

export function validateLead(input: Partial<LeadInput>): LeadValidation {
  const errors: Record<string, string> = {};

  const name = clean(input.name, LIMITS.name);
  const emailRaw = clean(input.email, LIMITS.email);
  const phoneRaw = clean(input.phone, LIMITS.phone);

  const email = emailRaw && isValidEmail(emailRaw) ? emailRaw.toLowerCase() : null;
  const phone = phoneRaw && isValidPhone(phoneRaw) ? normalizePhone(phoneRaw) : null;

  if (emailRaw && !email) errors.email = 'That email address doesn’t look right.';
  if (phoneRaw && !phone) errors.phone = 'That phone number doesn’t look right.';

  if (!name) errors.name = 'We need a name.';
  if (!email && !phone) {
    // Don't double-report: if they typed a malformed value, that message stands.
    if (!errors.email && !errors.phone) {
      errors.contact = 'Add an email or a phone number so the team can reach you.';
    }
  }

  const eventDateRaw = clean(input.eventDate, 20);
  const eventDate = eventDateRaw && isValidDate(eventDateRaw) ? eventDateRaw : null;

  const zipRaw = clean(input.zip, LIMITS.zip);
  const zip = zipRaw && isValidZip(zipRaw) ? zipRaw : null;

  const eventType =
    input.eventType && EVENT_TYPE_VALUES.has(input.eventType) ? input.eventType : null;
  const fulfillment =
    input.fulfillment && FULFILLMENT_VALUES.has(input.fulfillment) ? input.fulfillment : null;

  const cleaned: LeadInput = {
    conversationId: clean(input.conversationId, 64) ?? '',
    name,
    email,
    phone,
    eventDate,
    headcount: parseHeadcount(input.headcount),
    eventType,
    fulfillment,
    zip,
    notes: clean(input.notes, LIMITS.notes),
    source: clean(input.source, LIMITS.source),
    partial: input.partial === true,
  };

  if (!cleaned.conversationId) errors.conversationId = 'Missing conversation id.';

  return { valid: Object.keys(errors).length === 0, errors, cleaned };
}

/**
 * The looser bar for auto-saved partial leads: a conversation id plus at least
 * one contact detail. Name is not required — half a lead still beats nothing.
 */
export function isWorthSavingPartial(input: Partial<LeadInput>): boolean {
  const { cleaned } = validateLead(input);
  if (!cleaned.conversationId) return false;
  return Boolean(cleaned.email || cleaned.phone);
}

export function headcountBand(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'unknown';
  if (n < 25) return '1-24';
  if (n < 50) return '25-49';
  if (n < 100) return '50-99';
  if (n < 200) return '100-199';
  return '200+';
}
