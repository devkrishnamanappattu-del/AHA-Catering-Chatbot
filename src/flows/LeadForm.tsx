import { useId, useState, type ReactNode } from 'react';

import { EVENT_TYPES, type PublicConfig, type QuoteAnswers } from '../../shared/types';
import { isValidEmail, isValidPhone } from '../../shared/validation';
import type { QuoteStepId } from '../../shared/quote';

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}

function Field({ label, hint, error, required, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {required ? <span className="text-brick"> *</span> : null}
      </label>
      {hint ? (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {children(id, describedBy)}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-brick">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const inputClass =
  'min-h-[44px] w-full rounded-xl border border-line bg-white px-3 py-2 text-base text-ink ' +
  'placeholder:text-muted focus:border-brick focus:outline-none';

// ---------------------------------------------------------------------------

interface ContactStepProps {
  answers: QuoteAnswers;
  errors: Record<string, string>;
  onChange: (patch: Partial<QuoteAnswers>) => void;
  onContinue: () => void;
}

export function ContactStep({ answers, errors, onChange, onContinue }: ContactStepProps) {
  const [touched, setTouched] = useState(false);

  const name = answers.name ?? '';
  const email = answers.email ?? '';
  const phone = answers.phone ?? '';

  const emailBad = email.trim() !== '' && !isValidEmail(email);
  const phoneBad = phone.trim() !== '' && !isValidPhone(phone);
  const hasContact = (email.trim() !== '' && !emailBad) || (phone.trim() !== '' && !phoneBad);
  const canContinue = name.trim() !== '' && hasContact;

  return (
    <div className="flex flex-col gap-3">
      <Field
        label="Your name"
        required
        error={touched && name.trim() === '' ? 'We need a name.' : errors.name}
      >
        {(id, describedBy) => (
          <input
            id={id}
            aria-describedby={describedBy}
            className={inputClass}
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => onChange({ name: e.target.value })}
            onBlur={() => setTouched(true)}
          />
        )}
      </Field>

      <Field
        label="Email"
        hint="Email or phone — one is enough."
        error={emailBad ? 'That email doesn’t look right.' : errors.email}
      >
        {(id, describedBy) => (
          <input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={emailBad}
            className={inputClass}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => onChange({ email: e.target.value })}
          />
        )}
      </Field>

      <Field
        label="Phone"
        error={phoneBad ? 'That phone number doesn’t look right.' : errors.phone}
      >
        {(id, describedBy) => (
          <input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={phoneBad}
            className={inputClass}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => onChange({ phone: e.target.value })}
          />
        )}
      </Field>

      <Field label="Delivery ZIP" hint="Optional — helps the team check the delivery area.">
        {(id, describedBy) => (
          <input
            id={id}
            aria-describedby={describedBy}
            className={inputClass}
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            value={answers.zip ?? ''}
            onChange={(e) => onChange({ zip: e.target.value })}
          />
        )}
      </Field>

      <Field label="Anything else?" hint="Optional.">
        {(id, describedBy) => (
          <textarea
            id={id}
            aria-describedby={describedBy}
            rows={2}
            className={`${inputClass} resize-none`}
            value={answers.notes ?? ''}
            onChange={(e) => onChange({ notes: e.target.value })}
          />
        )}
      </Field>

      <button
        type="button"
        onClick={() => {
          setTouched(true);
          if (canContinue) onContinue();
        }}
        disabled={!canContinue}
        className="mt-1 min-h-[48px] rounded-xl bg-brick px-4 text-base font-semibold text-white
                   transition-colors hover:bg-brick-dark disabled:cursor-not-allowed
                   disabled:bg-line disabled:text-muted"
      >
        Review and send
      </button>

      {!canContinue && touched ? (
        <p role="alert" className="text-xs text-muted">
          Add your name and either an email or a phone number.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

interface ReviewStepProps {
  answers: QuoteAnswers;
  config: PublicConfig | null;
  submitting: boolean;
  error: string | null;
  onSubmit: () => void;
  onEdit: (step: QuoteStepId) => void;
}

function SummaryRow({
  label,
  value,
  onEdit,
}: {
  label: string;
  value: string;
  onEdit?: () => void;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2 last:border-0">
      <span className="shrink-0 text-xs uppercase tracking-wide text-muted">{label}</span>
      <span className="flex-1 text-right text-sm text-ink">{value}</span>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="shrink-0 text-xs font-medium text-brick underline underline-offset-2"
        >
          Edit
        </button>
      ) : null}
    </div>
  );
}

export function ReviewStep({
  answers,
  config,
  submitting,
  error,
  onSubmit,
  onEdit,
}: ReviewStepProps) {
  const eventTypeLabel =
    EVENT_TYPES.find((t) => t.value === answers.eventType)?.label ?? 'Not given';

  const headcount = answers.headcount ?? null;
  const estimate = config?.estimate ?? null;

  // Only shown when the config carries a manager-approved per-person price.
  // When it doesn't, the estimate is skipped entirely rather than hedged.
  const showEstimate = Boolean(config?.hasPricing && estimate && headcount);
  const low = estimate && headcount ? estimate.low * headcount : 0;
  const high = estimate && headcount ? estimate.high * headcount : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-line bg-white px-3 py-1">
        <SummaryRow
          label="Date"
          value={answers.eventDate ?? 'Not given'}
          onEdit={() => onEdit('date')}
        />
        <SummaryRow
          label="Guests"
          value={headcount ? String(headcount) : 'Not given'}
          onEdit={() => onEdit('headcount')}
        />
        <SummaryRow label="Event" value={eventTypeLabel} onEdit={() => onEdit('eventType')} />
        <SummaryRow
          label="Getting it"
          value={
            answers.fulfillment === 'delivery'
              ? 'Delivery'
              : answers.fulfillment === 'pickup'
                ? 'Pickup'
                : 'Not decided'
          }
          onEdit={() => onEdit('fulfillment')}
        />
        <SummaryRow
          label="Contact"
          value={[answers.name, answers.email, answers.phone].filter(Boolean).join(' · ') || '—'}
          onEdit={() => onEdit('contact')}
        />
      </div>

      {showEstimate ? (
        <div className="rounded-xl border border-turmeric/40 bg-turmeric/10 px-3 py-3">
          <p className="text-sm font-semibold text-ink">
            Rough estimate: ${Math.round(low).toLocaleString()}—${Math.round(high).toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted">
            Based on ${estimate?.low}—${estimate?.high} per person across our packages. This is an
            estimate only — your final quote is confirmed by our team.
          </p>
        </div>
      ) : null}

      {/* Constraint #2, stated plainly rather than buried. */}
      <p className="rounded-xl bg-shell px-3 py-2 text-xs text-muted">
        Your date isn’t booked yet — the team checks the calendar and confirms when they get back
        to you. We never ask for payment details here.
      </p>

      {error ? (
        <p role="alert" className="text-sm font-medium text-brick">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={onSubmit}
        disabled={submitting}
        className="min-h-[48px] rounded-xl bg-brick px-4 text-base font-semibold text-white
                   transition-colors hover:bg-brick-dark disabled:cursor-not-allowed
                   disabled:bg-line disabled:text-muted"
      >
        {submitting ? 'Sending…' : 'Send my enquiry'}
      </button>
    </div>
  );
}
