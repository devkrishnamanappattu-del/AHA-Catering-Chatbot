import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiClient } from '../lib/api';
import type { EmbedOptions } from '../lib/embed';
import { newId } from '../lib/id';
import { loadSession, saveSession, type SessionState, type UiMessage } from '../lib/session';
import { resolveSource } from '../lib/source';

import { currentStep, QUOTE_STEPS, type QuoteStepId } from '../../shared/quote';
import { detectAllergyIntent } from '../../shared/escalation';
import { containsPaymentData, PAYMENT_REFUSAL } from '../../shared/payment';
import { validateLead } from '../../shared/validation';
import {
  EVENT_TYPES,
  type ChatMessage,
  type PublicConfig,
  type QuoteAnswers,
} from '../../shared/types';

import { ChatPanel } from './ChatPanel';
import { Composer } from './Composer';
import { Launcher } from './Launcher';
import { MessageList } from './MessageList';
import { QuickReplies } from './QuickReplies';
import { QuoteFlow } from '../flows/QuoteFlow';

const PANEL_ID = 'aha-catering-panel';
const START_QUOTE = '__START_QUOTE__';

/** Inactivity before an unfinished-but-contactable lead is saved anyway. */
const PARTIAL_SAVE_DELAY_MS = 90_000;

const GREETING =
  'Hi — I can answer catering questions and get your quote started. What do you need?';

const FALLBACK_ALLERGY =
  'For anything allergy-related I need to hand you to a person — please call the restaurant and ' +
  'the team will talk it through with you properly.';

function message(role: UiMessage['role'], text: string, escalated = false): UiMessage {
  return { id: newId(), role, text, escalated };
}

/**
 * The Messages API requires the first message to be from the user, but our
 * transcript opens with a greeting. Drop any leading assistant turns.
 */
function toApiMessages(messages: UiMessage[]): ChatMessage[] {
  const firstUser = messages.findIndex((m) => m.role === 'user');
  if (firstUser === -1) return [];
  return messages.slice(firstUser).map((m) => ({ role: m.role, content: m.text }));
}

function describeAnswer(step: QuoteStepId, answers: QuoteAnswers): string | null {
  switch (step) {
    case 'date':
      return answers.eventDate ?? 'Not sure on the date yet';
    case 'headcount':
      return answers.headcount ? `${answers.headcount} guests` : 'Not sure on numbers yet';
    case 'eventType':
      return EVENT_TYPES.find((t) => t.value === answers.eventType)?.label ?? 'Not sure yet';
    case 'fulfillment':
      if (answers.fulfillment === 'delivery') return 'Delivery';
      if (answers.fulfillment === 'pickup') return 'Pickup';
      return 'Not decided yet';
    case 'contact':
      return [answers.name, answers.email ?? answers.phone].filter(Boolean).join(' · ') || null;
    default:
      return null;
  }
}

const SKIP_PATCH: Record<string, Partial<QuoteAnswers>> = {
  date: { eventDate: null },
  headcount: { headcount: null },
  eventType: { eventType: null },
  fulfillment: { fulfillment: null },
};

export function Widget({ options }: { options: EmbedOptions }) {
  const [open, setOpen] = useState(options.autoOpen);
  const [state, setState] = useState<SessionState>(() => loadSession());
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [thinking, setThinking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const api = useMemo(
    () => new ApiClient(options.apiBase, resolveSource()),
    [options.apiBase],
  );

  const cid = state.conversationId;

  // -- persistence --------------------------------------------------------
  useEffect(() => {
    saveSession(state);
  }, [state]);

  // -- public config ------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    api
      .getConfig()
      .then((c) => {
        if (!cancelled) setConfig(c);
      })
      .catch(() => {
        /* The widget still works; it just loses the phone chip and estimate. */
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  // -- open / close -------------------------------------------------------
  const openPanel = useCallback(() => {
    setOpen(true);
    setState((s) => {
      const started = s.messages.length > 0;
      if (!started) api.trackEvent('conversation_started', s.conversationId);
      api.trackEvent('widget_opened', s.conversationId);
      return started ? s : { ...s, messages: [message('assistant', GREETING)] };
    });
  }, [api]);

  const closePanel = useCallback(() => {
    setOpen(false);
    launcherRef.current?.focus();
  }, []);

  // Escape closes and hands focus back to the launcher.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closePanel();
      }
    };
    const node = panelRef.current;
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, [open, closePanel]);

  // -- partial-lead recovery ---------------------------------------------
  // Timer resets whenever answers change, so this is an inactivity timeout.
  useEffect(() => {
    if (state.submitted || state.partialSaved) return;
    if (!state.answers.email && !state.answers.phone) return;

    const timer = window.setTimeout(() => {
      api.savePartialLead({ conversationId: cid, ...state.answers, partial: true });
      setState((s) => ({ ...s, partialSaved: true }));
    }, PARTIAL_SAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [api, cid, state.answers, state.submitted, state.partialSaved]);

  // Same idea for a customer who simply closes the tab.
  useEffect(() => {
    const flush = (): void => {
      const s = stateRef.current;
      if (s.submitted || s.partialSaved) return;
      if (!s.answers.email && !s.answers.phone) return;
      api.savePartialLead({ conversationId: s.conversationId, ...s.answers, partial: true });
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush();
    };

    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api]);

  // -- messaging ----------------------------------------------------------
  const appendPair = useCallback(
    (userText: string, assistantText: string, escalated: boolean) => {
      setState((s) => ({
        ...s,
        messages: [
          ...s.messages,
          message('user', userText),
          message('assistant', assistantText, escalated),
        ],
      }));
    },
    [],
  );

  const sendUserText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (trimmed === '' || thinking) return;

      // Constraint #5 — card-shaped input never leaves the browser.
      if (containsPaymentData(trimmed)) {
        appendPair('(payment details removed)', PAYMENT_REFUSAL, false);
        api.trackEvent('payment_data_blocked', cid, { where: 'composer' });
        return;
      }

      // Constraint #3 — allergy questions escalate instantly, no model call.
      // The server enforces this too, in case anything bypasses the widget.
      if (detectAllergyIntent(trimmed).escalate) {
        appendPair(trimmed, config?.allergyMessage ?? FALLBACK_ALLERGY, true);
        api.trackEvent('escalation_phone', cid, { reason: 'allergy' });
        return;
      }

      const userMessage = message('user', trimmed);
      const history = toApiMessages([...stateRef.current.messages, userMessage]);

      setState((s) => ({ ...s, messages: [...s.messages, userMessage] }));
      setThinking(true);

      try {
        const response = await api.sendChat({
          conversationId: cid,
          messages: history,
          flowStep: stateRef.current.flowActive ? stateRef.current.step : null,
        });
        setState((s) => ({
          ...s,
          messages: [...s.messages, message('assistant', response.reply, response.escalated)],
        }));
      } catch {
        setState((s) => ({
          ...s,
          messages: [
            ...s.messages,
            message(
              'assistant',
              config?.phone
                ? `Something went wrong on my end. Call ${config.phone} and the team will help.`
                : 'Something went wrong on my end. Please try again in a moment.',
              true,
            ),
          ],
        }));
      } finally {
        setThinking(false);
      }
    },
    [api, appendPair, cid, config, thinking],
  );

  // -- quote flow ---------------------------------------------------------
  const startFlow = useCallback(() => {
    setState((s) => ({
      ...s,
      flowActive: true,
      step: currentStep(s.answers),
      messages: [
        ...s.messages,
        message('assistant', 'Good — a few quick questions and I’ll pass this to the team.'),
      ],
    }));
    api.trackEvent('quote_flow_started', cid);
  }, [api, cid]);

  const handleAnswer = useCallback(
    (patch: Partial<QuoteAnswers>, step: QuoteStepId) => {
      setState((s) => {
        const answers = { ...s.answers, ...patch };
        const echo = describeAnswer(step, answers);
        return {
          ...s,
          answers,
          step: currentStep(answers),
          messages: echo ? [...s.messages, message('user', echo)] : s.messages,
        };
      });
      api.trackEvent('quote_step_completed', cid, { step });
    },
    [api, cid],
  );

  const handleContactChange = useCallback((patch: Partial<QuoteAnswers>) => {
    setState((s) => ({ ...s, answers: { ...s.answers, ...patch } }));
  }, []);

  const handleSkip = useCallback(
    (step: QuoteStepId) => {
      handleAnswer(SKIP_PATCH[step] ?? {}, step);
    },
    [handleAnswer],
  );

  const handleEdit = useCallback((step: QuoteStepId) => {
    setState((s) => ({ ...s, step }));
  }, []);

  const handleSubmit = useCallback(async () => {
    setSubmitting(true);
    setSubmitError(null);
    setFieldErrors({});

    const { valid, errors, cleaned } = validateLead({
      ...stateRef.current.answers,
      conversationId: cid,
    });

    if (!valid) {
      setFieldErrors(errors);
      setState((s) => ({ ...s, step: 'contact' }));
      setSubmitError('Just need a couple of details before I send this.');
      setSubmitting(false);
      return;
    }

    try {
      const result = await api.submitLead({ ...cleaned, partial: false });
      if (!result.ok) {
        setFieldErrors(result.errors ?? {});
        setSubmitError('That didn’t go through. Check the details and try again.');
        setState((s) => ({ ...s, step: 'contact' }));
        return;
      }

      api.trackEvent('quote_flow_completed', cid, {
        eventType: cleaned.eventType ?? 'unspecified',
        headcount: cleaned.headcount ?? 0,
      });

      const confirmation =
        result.confirmation ?? 'Thanks — your enquiry is with the team and they’ll be in touch.';

      setState((s) => ({
        ...s,
        submitted: true,
        flowActive: false,
        confirmation,
        messages: [...s.messages, message('assistant', confirmation, false)],
      }));
    } catch {
      setSubmitError(
        config?.phone
          ? `Couldn’t send that. Call ${config.phone} and the team will take it directly.`
          : 'Couldn’t send that. Please try again in a moment.',
      );
    } finally {
      setSubmitting(false);
    }
  }, [api, cid, config]);

  const cancelFlow = useCallback(() => {
    setState((s) => ({ ...s, flowActive: false }));
  }, []);

  // -- quick replies ------------------------------------------------------
  const handleQuickReply = useCallback(
    (reply: { id: string; label: string; prompt: string }) => {
      api.trackEvent('quick_reply_tapped', cid, { id: reply.id });
      if (reply.prompt === START_QUOTE) {
        startFlow();
        return;
      }
      void sendUserText(reply.prompt);
    },
    [api, cid, sendUserText, startFlow],
  );

  const showOpeningChips =
    !state.flowActive && !state.submitted && state.messages.length <= 1 && config !== null;

  /**
   * After any answer, exactly one next step — never a stack of CTAs.
   */
  const nextStepChip =
    !state.flowActive && !state.submitted && state.messages.length > 1
      ? [
          {
            id: 'quote',
            label: Object.keys(state.answers).length > 0 ? 'Finish your quote' : 'Get a quote',
            prompt: START_QUOTE,
          },
        ]
      : [];

  const subtitle = state.submitted
    ? 'Enquiry sent'
    : config?.responseTime
      ? `Replies ${config.responseTime}`
      : 'Catering enquiries';

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[2147483000] flex flex-col items-end gap-3">
      {open ? (
        <ChatPanel
          ref={panelRef}
          id={PANEL_ID}
          title={config?.restaurantName ?? 'Catering'}
          subtitle={subtitle}
          onClose={closePanel}
        >
          {config?.configPending ? (
            <p className="bg-turmeric/20 px-4 py-2 text-xs text-ink">
              Preview mode — the catering config hasn’t been approved yet, so most answers will be
              handed to a person.
            </p>
          ) : null}

          <MessageList messages={state.messages} thinking={thinking} phone={config?.phone ?? null}>
            {showOpeningChips || nextStepChip.length > 0 ? (
              <div className="mt-3">
                <QuickReplies
                  replies={showOpeningChips ? (config?.quickReplies ?? []) : nextStepChip}
                  onPick={handleQuickReply}
                  disabled={thinking}
                  label={showOpeningChips ? 'Suggested questions' : 'Next step'}
                />
              </div>
            ) : null}
          </MessageList>

          {state.flowActive ? (
            <QuoteFlow
              step={state.step}
              answers={state.answers}
              config={config}
              submitting={submitting}
              submitError={submitError}
              fieldErrors={fieldErrors}
              onAnswer={handleAnswer}
              onContactChange={handleContactChange}
              onSkip={handleSkip}
              onSubmit={handleSubmit}
              onEdit={handleEdit}
              onCancel={cancelFlow}
            />
          ) : null}

          <Composer
            onSend={(text) => void sendUserText(text)}
            disabled={thinking}
            placeholder={
              state.flowActive
                ? `Ask something else — ${QUOTE_STEPS[state.step].question.toLowerCase()}`
                : 'Ask a question…'
            }
          />
        </ChatPanel>
      ) : null}

      <Launcher
        ref={launcherRef}
        open={open}
        label={options.launcherLabel}
        panelId={PANEL_ID}
        onClick={open ? closePanel : openPanel}
      />
    </div>
  );
}
