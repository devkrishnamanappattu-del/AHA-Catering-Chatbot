import { useEffect, useRef, useState } from 'react';

import { QUOTE_STEPS, stepProgress, type QuoteStepId } from '../../shared/quote';
import type { PublicConfig, QuoteAnswers } from '../../shared/types';
import { parseHeadcount } from '../../shared/validation';
import { ContactStep, ReviewStep } from './LeadForm';

interface QuoteFlowProps {
  step: QuoteStepId;
  answers: QuoteAnswers;
  config: PublicConfig | null;
  submitting: boolean;
  submitError: string | null;
  fieldErrors: Record<string, string>;
  /** Records an answer and advances the flow. */
  onAnswer: (patch: Partial<QuoteAnswers>, step: QuoteStepId) => void;
  /** Updates a contact field without advancing — called on every keystroke. */
  onContactChange: (patch: Partial<QuoteAnswers>) => void;
  onSkip: (step: QuoteStepId) => void;
  onSubmit: () => void;
  onEdit: (step: QuoteStepId) => void;
  onCancel: () => void;
}

/**
 * The guided flow, rendered as a dock above the composer rather than inline in
 * the transcript. Two reasons: the control stays put while the conversation
 * scrolls, and a freeform question mid-flow never displaces the step — which is
 * what makes "break out and come back" work without any extra state.
 */
export function QuoteFlow(props: QuoteFlowProps) {
  const { step, answers, config, onAnswer, onSkip } = props;
  const def = QUOTE_STEPS[step];
  const { current, total } = stepProgress(step);
  const headingRef = useRef<HTMLParagraphElement | null>(null);

  // Move screen-reader focus to the new question on each step change.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  return (
    <section
      aria-label="Quote request"
      className="border-t border-line bg-cream px-4 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <p
          ref={headingRef}
          tabIndex={-1}
          className="text-base font-semibold text-ink focus:outline-none"
        >
          {def.question}
        </p>
        <button
          type="button"
          onClick={props.onCancel}
          className="shrink-0 text-xs font-medium text-muted underline underline-offset-2"
        >
          Cancel
        </button>
      </div>

      {def.hint ? <p className="mb-3 text-xs text-muted">{def.hint}</p> : null}

      {step !== 'review' ? (
        <p className="mb-3 text-xs text-muted" aria-label={`Step ${current} of ${total}`}>
          Step {current} of {total}
        </p>
      ) : null}

      {step === 'date' ? <DateStep answers={answers} onAnswer={onAnswer} onSkip={onSkip} /> : null}

      {step === 'headcount' ? (
        <HeadcountStep answers={answers} onAnswer={onAnswer} onSkip={onSkip} />
      ) : null}

      {step === 'eventType' || step === 'fulfillment' ? (
        <ChoiceStep step={step} onAnswer={onAnswer} onSkip={onSkip} />
      ) : null}

      {step === 'contact' ? (
        <ContactStep
          answers={answers}
          errors={props.fieldErrors}
          onChange={props.onContactChange}
          onContinue={() => onAnswer({}, 'contact')}
        />
      ) : null}

      {step === 'review' ? (
        <ReviewStep
          answers={answers}
          config={config}
          submitting={props.submitting}
          error={props.submitError}
          onSubmit={props.onSubmit}
          onEdit={props.onEdit}
        />
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------

const skipClass =
  'min-h-[44px] rounded-full border border-line bg-white px-4 text-sm font-medium text-muted ' +
  'hover:border-muted';

const primaryClass =
  'min-h-[44px] shrink-0 rounded-xl bg-brick px-5 text-base font-semibold text-white ' +
  'transition-colors hover:bg-brick-dark disabled:cursor-not-allowed disabled:bg-line ' +
  'disabled:text-muted';

function DateStep({
  answers,
  onAnswer,
  onSkip,
}: Pick<QuoteFlowProps, 'answers' | 'onAnswer' | 'onSkip'>) {
  const [value, setValue] = useState(answers.eventDate ?? '');
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <label htmlFor="aha-date" className="aha-sr-only">
          Event date
        </label>
        <input
          id="aha-date"
          type="date"
          min={today}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-line bg-white px-3 text-base
                     text-ink focus:border-brick focus:outline-none"
        />
        <button
          type="button"
          className={primaryClass}
          disabled={value === ''}
          onClick={() => onAnswer({ eventDate: value }, 'date')}
        >
          Next
        </button>
      </div>
      <button type="button" className={skipClass} onClick={() => onSkip('date')}>
        Not sure yet
      </button>
    </div>
  );
}

const HEADCOUNT_PRESETS = [25, 50, 100, 150];

function HeadcountStep({
  answers,
  onAnswer,
  onSkip,
}: Pick<QuoteFlowProps, 'answers' | 'onAnswer' | 'onSkip'>) {
  const [value, setValue] = useState(answers.headcount ? String(answers.headcount) : '');
  const parsed = parseHeadcount(value);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {HEADCOUNT_PRESETS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onAnswer({ headcount: n }, 'headcount')}
            className="min-h-[44px] rounded-full border border-line bg-white px-4 text-sm
                       font-medium text-brick hover:border-brick hover:bg-brick-soft"
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <label htmlFor="aha-headcount" className="aha-sr-only">
          Number of guests
        </label>
        <input
          id="aha-headcount"
          type="number"
          inputMode="numeric"
          min={1}
          placeholder="Or type a number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-line bg-white px-3 text-base
                     text-ink placeholder:text-muted focus:border-brick focus:outline-none"
        />
        <button
          type="button"
          className={primaryClass}
          disabled={parsed === null}
          onClick={() => parsed !== null && onAnswer({ headcount: parsed }, 'headcount')}
        >
          Next
        </button>
      </div>
      <button type="button" className={skipClass} onClick={() => onSkip('headcount')}>
        Not sure yet
      </button>
    </div>
  );
}

function ChoiceStep({
  step,
  onAnswer,
  onSkip,
}: {
  step: 'eventType' | 'fulfillment';
  onAnswer: QuoteFlowProps['onAnswer'];
  onSkip: QuoteFlowProps['onSkip'];
}) {
  const choices = QUOTE_STEPS[step].choices ?? [];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={QUOTE_STEPS[step].question}>
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            onClick={() =>
              onAnswer(
                step === 'eventType'
                  ? { eventType: choice.value as QuoteAnswers['eventType'] }
                  : { fulfillment: choice.value as QuoteAnswers['fulfillment'] },
                step,
              )
            }
            className="min-h-[44px] rounded-full border border-line bg-white px-4 text-sm
                       font-medium text-brick hover:border-brick hover:bg-brick-soft"
          >
            {choice.label}
          </button>
        ))}
      </div>
      <button type="button" className={skipClass} onClick={() => onSkip(step)}>
        Skip
      </button>
    </div>
  );
}
