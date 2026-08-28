/**
 * The guided quote flow.
 *
 * Deterministic and code-driven rather than model-driven. Three reasons:
 *   · the shortest path to a submitted form is a fixed one
 *   · a code-driven date step cannot accidentally confirm availability
 *   · resuming after a freeform question is just "recompute from answers"
 *
 * Shared so the widget can render it and the stats route can name the step a
 * conversation was abandoned on.
 */

import { EVENT_TYPES, type QuoteAnswers } from './types';

export type QuoteStepId =
  | 'date'
  | 'headcount'
  | 'eventType'
  | 'fulfillment'
  | 'contact'
  | 'review';

export const QUOTE_STEP_ORDER: readonly QuoteStepId[] = [
  'date',
  'headcount',
  'eventType',
  'fulfillment',
  'contact',
  'review',
];

export interface QuoteChoice {
  value: string;
  label: string;
}

export interface QuoteStepDef {
  id: QuoteStepId;
  /** Asked one per turn, never two. */
  question: string;
  kind: 'date' | 'number' | 'choice' | 'contact' | 'review';
  choices?: QuoteChoice[];
  /** Shown under the question — kept to one short line for mobile. */
  hint?: string;
  skippable?: boolean;
}

export const QUOTE_STEPS: Record<QuoteStepId, QuoteStepDef> = {
  date: {
    id: 'date',
    kind: 'date',
    question: 'What date is your event?',
    // Wording matters here: constraint #2 lives in this sentence.
    hint: 'The team confirms availability — I can’t check the calendar.',
    skippable: true,
  },
  headcount: {
    id: 'headcount',
    kind: 'number',
    question: 'Roughly how many guests?',
    hint: 'An estimate is fine.',
    skippable: true,
  },
  eventType: {
    id: 'eventType',
    kind: 'choice',
    question: 'What kind of event is it?',
    choices: EVENT_TYPES.map((t) => ({ value: t.value, label: t.label })),
    skippable: true,
  },
  fulfillment: {
    id: 'fulfillment',
    kind: 'choice',
    question: 'Delivery or pickup?',
    choices: [
      { value: 'delivery', label: 'Delivery' },
      { value: 'pickup', label: 'Pickup' },
      { value: 'undecided', label: 'Not sure yet' },
    ],
    skippable: true,
  },
  contact: {
    id: 'contact',
    kind: 'contact',
    question: 'Last thing — how should the team reach you?',
    hint: 'Name plus an email or phone is enough.',
  },
  review: {
    id: 'review',
    kind: 'review',
    question: 'Here’s what I have.',
  },
};

function isAnswered(step: QuoteStepId, answers: QuoteAnswers): boolean {
  switch (step) {
    case 'date':
      return answers.eventDate !== undefined;
    case 'headcount':
      return answers.headcount !== undefined;
    case 'eventType':
      return answers.eventType !== undefined;
    case 'fulfillment':
      return answers.fulfillment !== undefined;
    case 'contact':
      return Boolean(answers.name) && Boolean(answers.email || answers.phone);
    case 'review':
      return false;
  }
}

/**
 * Where the flow should be, derived purely from what's been answered. Called
 * after every answer and after every freeform breakout, so returning to the
 * flow always lands on the right question.
 *
 * `undefined` means not yet asked; `null` means asked and skipped. That's why
 * `isAnswered` checks for `undefined` rather than truthiness — a skipped step
 * must not be asked again.
 */
export function currentStep(answers: QuoteAnswers): QuoteStepId {
  for (const step of QUOTE_STEP_ORDER) {
    if (!isAnswered(step, answers)) return step;
  }
  return 'review';
}

export function stepIndex(step: QuoteStepId): number {
  return QUOTE_STEP_ORDER.indexOf(step);
}

/** Progress for the "step 2 of 5" affordance. `review` is not counted. */
export function stepProgress(step: QuoteStepId): { current: number; total: number } {
  const total = QUOTE_STEP_ORDER.length - 1;
  return { current: Math.min(stepIndex(step) + 1, total), total };
}

/**
 * Given the last step a conversation completed, the step it was sitting on when
 * it went quiet. Used by the stats route to report where flows are lost.
 */
export function abandonedAtStep(lastCompleted: QuoteStepId | null): QuoteStepId {
  if (lastCompleted === null) return QUOTE_STEP_ORDER[0]!;
  const next = QUOTE_STEP_ORDER[stepIndex(lastCompleted) + 1];
  return next ?? 'review';
}
