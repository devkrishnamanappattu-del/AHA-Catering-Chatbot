/** Wire types shared by the widget and the server. */

export type Role = 'user' | 'assistant';

export interface ChatMessage {
  role: Role;
  content: string;
}

export type EventType = 'corporate' | 'wedding' | 'party' | 'religious' | 'other';

export const EVENT_TYPES: { value: EventType; label: string }[] = [
  { value: 'corporate', label: 'Corporate' },
  { value: 'wedding', label: 'Wedding' },
  { value: 'party', label: 'Party' },
  { value: 'religious', label: 'Religious / community' },
  { value: 'other', label: 'Something else' },
];

export type Fulfillment = 'delivery' | 'pickup' | 'undecided';

/** What the guided flow has collected so far. Every field is optional. */
export interface QuoteAnswers {
  eventDate?: string | null;
  headcount?: number | null;
  eventType?: EventType | null;
  fulfillment?: Fulfillment | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  zip?: string | null;
  notes?: string | null;
}

// ---------------------------------------------------------------------------
// /api/chat
// ---------------------------------------------------------------------------

export interface ChatRequestBody {
  conversationId: string;
  messages: ChatMessage[];
  /** Where the flow was when the user broke out, so the reply can point back. */
  flowStep?: string | null;
  answers?: QuoteAnswers;
}

export type ChatReplyKind = 'model' | 'allergy_escalation' | 'guarded' | 'payment_refusal';

export interface ChatResponseBody {
  reply: string;
  kind: ChatReplyKind;
  /** True when the reply is a handoff, so the UI can show the phone chip. */
  escalated: boolean;
}

// ---------------------------------------------------------------------------
// /api/lead
// ---------------------------------------------------------------------------

export interface LeadInput {
  conversationId: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  eventDate?: string | null;
  headcount?: number | null;
  eventType?: EventType | null;
  fulfillment?: Fulfillment | null;
  zip?: string | null;
  notes?: string | null;
  /** Hidden — filled from ?src= or the referrer. */
  source?: string | null;
  /** True when saved by the abandonment timer rather than a submit. */
  partial?: boolean;
}

export interface StoredLead extends LeadInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  partial: boolean;
  source: string | null;
}

export interface LeadResponseBody {
  ok: boolean;
  leadId?: string;
  /** Copy for the confirmation screen, built from the config's response_time. */
  confirmation?: string;
  errors?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export type AnalyticsEventName =
  | 'conversation_started'
  | 'widget_opened'
  | 'quick_reply_tapped'
  | 'faq_answered'
  | 'quote_flow_started'
  | 'quote_step_completed'
  | 'quote_flow_completed'
  | 'lead_captured'
  | 'lead_partial_saved'
  | 'escalation_phone'
  | 'unanswered_question'
  | 'guard_triggered'
  | 'payment_data_blocked';

export interface AnalyticsEventInput {
  name: AnalyticsEventName;
  conversationId: string;
  source?: string | null;
  props?: Record<string, string | number | boolean | null>;
}

export interface AnalyticsEvent extends AnalyticsEventInput {
  id: string;
  ts: string;
}

// ---------------------------------------------------------------------------
// /api/config — the public subset the widget is allowed to see
// ---------------------------------------------------------------------------

export interface PublicConfig {
  restaurantName: string;
  phone: string | null;
  /** Drives whether the estimate step renders at all. */
  hasPricing: boolean;
  responseTime: string | null;
  /**
   * The manager-approved allergy handoff wording, so the client can escalate
   * instantly on a keyword match without a model round trip.
   */
  allergyMessage: string;
  quickReplies: { id: string; label: string; prompt: string }[];
  eventTypes: { value: EventType; label: string }[];
  /** True when approval.status is still "pending" — shows a dev-only banner. */
  configPending: boolean;
  /** Only present when pricing is approved. */
  estimate: { low: number; high: number } | null;
}
