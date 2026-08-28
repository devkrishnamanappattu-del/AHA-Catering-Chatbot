/**
 * Constraint #5: collect no payment information — not card numbers, not partial
 * card numbers. Deposits are handled by staff off-platform.
 *
 * Shared by client and server so card-shaped text is caught before it is sent,
 * and again before anything is written to a lead.
 */

function luhnValid(digits: string): boolean {
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

/** Digit runs of 13–19 (allowing spaces/dashes) that pass a Luhn check. */
const CARD_CANDIDATE = /\b(?:\d[ -]?){12,22}\d\b/g;

export function findCardCandidates(text: string): string[] {
  const found: string[] = [];
  CARD_CANDIDATE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CARD_CANDIDATE.exec(text ?? '')) !== null) {
    const digits = m[0].replace(/[^\d]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      found.push(m[0]);
    }
  }
  return found;
}

export function containsPaymentData(text: string): boolean {
  return findCardCandidates(text).length > 0;
}

/** Replaces anything card-shaped. Never store or transmit the original. */
export function redactPaymentData(text: string): string {
  let out = text ?? '';
  for (const candidate of findCardCandidates(out)) {
    out = out.split(candidate).join('[payment details removed]');
  }
  return out;
}

/** Shown when a customer starts typing card details. */
export const PAYMENT_REFUSAL =
  "Please don't send card details here — I'm not able to take payment information of any " +
  'kind. The team handles deposits and payment directly with you once your enquiry is in.';
