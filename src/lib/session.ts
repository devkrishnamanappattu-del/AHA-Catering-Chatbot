/**
 * Conversation persistence.
 *
 * sessionStorage ONLY. This blob contains the customer's name, email and phone
 * once they reach the contact step, and that must not outlive the tab —
 * localStorage would leave contact details on a shared or public machine.
 */

import type { QuoteAnswers } from '../../shared/types';
import type { QuoteStepId } from '../../shared/quote';
import { newId } from './id';

const KEY = 'aha_catering_session';
const VERSION = 1;

export interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** Escalations get a phone affordance rendered under them. */
  escalated?: boolean;
}

export interface SessionState {
  version: number;
  conversationId: string;
  messages: UiMessage[];
  answers: QuoteAnswers;
  flowActive: boolean;
  step: QuoteStepId;
  submitted: boolean;
  confirmation: string | null;
  /** Set once the abandonment beacon has fired, so it only fires once. */
  partialSaved: boolean;
  startedAt: number;
}

export function freshSession(): SessionState {
  return {
    version: VERSION,
    conversationId: newId(),
    messages: [],
    answers: {},
    flowActive: false,
    step: 'date',
    submitted: false,
    confirmation: null,
    partialSaved: false,
    startedAt: Date.now(),
  };
}

export function loadSession(): SessionState {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return freshSession();
    const parsed = JSON.parse(raw) as SessionState;
    if (parsed.version !== VERSION || typeof parsed.conversationId !== 'string') {
      return freshSession();
    }
    return {
      ...freshSession(),
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      answers: typeof parsed.answers === 'object' && parsed.answers ? parsed.answers : {},
    };
  } catch {
    return freshSession();
  }
}

export function saveSession(state: SessionState): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked. The conversation still works in memory; it just
    // won't survive a refresh.
  }
}

export function clearSession(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
