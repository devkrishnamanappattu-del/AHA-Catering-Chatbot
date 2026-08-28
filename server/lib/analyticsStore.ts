/**
 * Analytics storage and aggregation.
 *
 * The spec calls the unanswered-question log the most valuable output of the
 * whole project, and it is: it converts "the bot said it didn't know" into a
 * ranked list of exactly which config fields to fill in next. So the question
 * text is stored verbatim and surfaced first on the dashboard.
 */

import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';

import { abandonedAtStep, type QuoteStepId, QUOTE_STEP_ORDER } from '../../shared/quote';
import { headcountBand } from '../../shared/validation';
import type { AnalyticsEvent, AnalyticsEventInput, StoredLead } from '../../shared/types';

export interface AnalyticsStore {
  record(input: AnalyticsEventInput): Promise<AnalyticsEvent>;
  all(): Promise<AnalyticsEvent[]>;
}

function toEvent(input: AnalyticsEventInput): AnalyticsEvent {
  return {
    id: randomUUID(),
    ts: new Date().toISOString(),
    name: input.name,
    conversationId: input.conversationId,
    source: input.source ?? null,
    props: input.props ?? {},
  };
}

export class MemoryAnalyticsStore implements AnalyticsStore {
  private events: AnalyticsEvent[] = [];

  async record(input: AnalyticsEventInput): Promise<AnalyticsEvent> {
    const event = toEvent(input);
    this.events.push(event);
    return event;
  }

  async all(): Promise<AnalyticsEvent[]> {
    return [...this.events];
  }
}

/** Append-only JSON Lines — cheap to write, trivially greppable. */
export class JsonlAnalyticsStore implements AnalyticsStore {
  private readonly file: string;

  constructor(dataDir: string, cwd = process.cwd()) {
    this.file = resolvePath(cwd, dataDir, 'analytics.jsonl');
    mkdirSync(dirname(this.file), { recursive: true });
  }

  async record(input: AnalyticsEventInput): Promise<AnalyticsEvent> {
    const event = toEvent(input);
    appendFileSync(this.file, `${JSON.stringify(event)}\n`, 'utf8');
    return event;
  }

  async all(): Promise<AnalyticsEvent[]> {
    let text: string;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch {
      return [];
    }
    const out: AnalyticsEvent[] = [];
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        out.push(JSON.parse(trimmed) as AnalyticsEvent);
      } catch {
        // A torn final line from a crash mid-append. Skip it.
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export interface UnansweredQuestion {
  question: string;
  ts: string;
  conversationId: string;
  /** 'no_approved_fact' | 'guard_blocked' | … */
  reason: string;
}

export interface StatsSummary {
  generatedAt: string;

  conversationsStarted: number;
  reachedQuoteFlow: number;
  completedFlows: number;
  abandonedFlows: number;
  /** Step id → how many conversations were sitting on it when they went quiet. */
  abandonmentByStep: Record<string, number>;

  leadsTotal: number;
  leadsComplete: number;
  leadsPartial: number;
  leadsByEventType: Record<string, number>;
  leadsByHeadcountBand: Record<string, number>;
  leadsBySource: Record<string, number>;

  escalationsToPhone: number;
  escalationsByReason: Record<string, number>;

  guardTriggers: number;
  guardsByType: Record<string, number>;
  paymentDataBlocked: number;

  unansweredCount: number;
  unansweredQuestions: UnansweredQuestion[];

  /** Captured enquiries ÷ conversations started. The number that matters. */
  conversionRate: number;
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function distinctConversations(events: AnalyticsEvent[], name: string): Set<string> {
  const set = new Set<string>();
  for (const e of events) if (e.name === name) set.add(e.conversationId);
  return set;
}

export function summarize(
  events: AnalyticsEvent[],
  leads: StoredLead[],
  opts: { unansweredLimit?: number } = {},
): StatsSummary {
  const unansweredLimit = opts.unansweredLimit ?? 200;

  const started = distinctConversations(events, 'conversation_started');
  const reached = distinctConversations(events, 'quote_flow_started');
  const completed = distinctConversations(events, 'quote_flow_completed');

  // Last step each conversation actually finished.
  const lastStep = new Map<string, QuoteStepId>();
  for (const e of events) {
    if (e.name !== 'quote_step_completed') continue;
    const step = e.props?.step;
    if (typeof step !== 'string') continue;
    if (!QUOTE_STEP_ORDER.includes(step as QuoteStepId)) continue;
    const prev = lastStep.get(e.conversationId);
    const prevIdx = prev ? QUOTE_STEP_ORDER.indexOf(prev) : -1;
    const nextIdx = QUOTE_STEP_ORDER.indexOf(step as QuoteStepId);
    if (nextIdx > prevIdx) lastStep.set(e.conversationId, step as QuoteStepId);
  }

  const abandonmentByStep: Record<string, number> = {};
  let abandonedFlows = 0;
  for (const cid of reached) {
    if (completed.has(cid)) continue;
    abandonedFlows += 1;
    bump(abandonmentByStep, abandonedAtStep(lastStep.get(cid) ?? null));
  }

  const leadsByEventType: Record<string, number> = {};
  const leadsByHeadcountBand: Record<string, number> = {};
  const leadsBySource: Record<string, number> = {};
  let leadsPartial = 0;
  for (const lead of leads) {
    bump(leadsByEventType, lead.eventType ?? 'unspecified');
    bump(leadsByHeadcountBand, headcountBand(lead.headcount));
    bump(leadsBySource, lead.source ?? 'direct');
    if (lead.partial) leadsPartial += 1;
  }

  const escalationsByReason: Record<string, number> = {};
  const guardsByType: Record<string, number> = {};
  const unanswered: UnansweredQuestion[] = [];
  let escalationsToPhone = 0;
  let guardTriggers = 0;
  let paymentDataBlocked = 0;

  for (const e of events) {
    switch (e.name) {
      case 'escalation_phone': {
        escalationsToPhone += 1;
        const reason = e.props?.reason;
        bump(escalationsByReason, typeof reason === 'string' ? reason : 'unspecified');
        break;
      }
      case 'guard_triggered': {
        guardTriggers += 1;
        const type = e.props?.violation;
        bump(guardsByType, typeof type === 'string' ? type : 'unknown');
        break;
      }
      case 'payment_data_blocked':
        paymentDataBlocked += 1;
        break;
      case 'unanswered_question': {
        const question = e.props?.question;
        if (typeof question === 'string' && question.trim() !== '') {
          const reason = e.props?.reason;
          unanswered.push({
            question: question.trim(),
            ts: e.ts,
            conversationId: e.conversationId,
            reason: typeof reason === 'string' ? reason : 'no_approved_fact',
          });
        }
        break;
      }
      default:
        break;
    }
  }

  unanswered.sort((a, b) => (a.ts < b.ts ? 1 : -1)); // newest first

  return {
    generatedAt: new Date().toISOString(),

    conversationsStarted: started.size,
    reachedQuoteFlow: reached.size,
    completedFlows: completed.size,
    abandonedFlows,
    abandonmentByStep,

    leadsTotal: leads.length,
    leadsComplete: leads.length - leadsPartial,
    leadsPartial,
    leadsByEventType,
    leadsByHeadcountBand,
    leadsBySource,

    escalationsToPhone,
    escalationsByReason,

    guardTriggers,
    guardsByType,
    paymentDataBlocked,

    unansweredCount: unanswered.length,
    unansweredQuestions: unanswered.slice(0, unansweredLimit),

    conversionRate: started.size === 0 ? 0 : leads.length / started.size,
  };
}
