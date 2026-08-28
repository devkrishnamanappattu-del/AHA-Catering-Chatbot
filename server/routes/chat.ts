/**
 * POST /api/chat — the Anthropic proxy.
 *
 * Order of operations, and none of it is negotiable:
 *
 *   1. inbound payment-data check   → refuse, never reaches the model
 *   2. inbound allergy check        → hand to phone, never reaches the model
 *   3. model call with the assembled system prompt
 *   4. outbound guard               → block unapproved figures / date claims
 *   5. log anything the bot couldn't answer
 */

import { Router, type Request, type Response } from 'express';

import { env } from '../env';
import type { AppContext } from '../context';
import { checkAssistantOutput, type GuardViolation } from '../lib/guards';
import { ModelError } from '../lib/anthropic';
import {
  buildAllergyResponse,
  buildDateResponse,
  buildUnknownResponse,
  detectAllergyIntent,
} from '../../shared/escalation';
import { containsPaymentData, redactPaymentData, PAYMENT_REFUSAL } from '../../shared/payment';
import { QUOTE_STEPS, type QuoteStepId } from '../../shared/quote';
import type { ChatMessage, ChatRequestBody, ChatResponseBody } from '../../shared/types';

const NO_ANSWER_MARKER = /\[\[\s*NO_ANSWER\s*\]\]/gi;
/** Belt and braces: strip any bracketed control token the model invents. */
const STRAY_MARKER = /\[\[[^\]]{0,40}\]\]/g;

function bad(res: Response, message: string): void {
  res.status(400).json({ error: 'invalid_request', message });
}

function sanitizeMessages(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ChatMessage[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant') return null;
    if (typeof content !== 'string') return null;
    const trimmed = redactPaymentData(content).slice(0, env.maxCharsPerMessage).trim();
    if (trimmed === '') continue;
    out.push({ role, content: trimmed });
  }
  return out;
}

/** The last user turn exactly as the client sent it, before any redaction. */
function lastRawUserContent(raw: unknown): string {
  if (!Array.isArray(raw)) return '';
  for (let i = raw.length - 1; i >= 0; i--) {
    const item = raw[i] as Partial<ChatMessage> | null;
    if (item?.role === 'user' && typeof item.content === 'string') return item.content;
  }
  return '';
}

/** Trusted, server-generated note so a freeform answer can point back to the flow. */
function flowContextNote(step: string | null | undefined): string {
  if (!step) return '';
  const def = QUOTE_STEPS[step as QuoteStepId];
  if (!def) return '';
  return (
    `\n\n[Context from the interface: the customer stepped out of the quote flow at the ` +
    `"${def.id}" step ("${def.question}"). Answer their question in a sentence or two, then ` +
    `point them back to that step in one short sentence. Do not re-ask anything they have ` +
    `already answered.]`
  );
}

export function createChatRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const body = req.body as Partial<ChatRequestBody>;

    const conversationId = typeof body.conversationId === 'string' ? body.conversationId.slice(0, 64) : '';
    if (!conversationId) return bad(res, 'conversationId is required');

    const messages = sanitizeMessages(body.messages);
    if (messages === null) return bad(res, 'messages must be an array of {role, content}');
    if (messages.length === 0) return bad(res, 'messages must contain at least one message');
    if (messages.length > env.maxMessagesPerRequest) {
      return bad(res, `conversation is too long (max ${env.maxMessagesPerRequest} messages)`);
    }

    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return bad(res, 'the last message must be from the user');

    const question = lastUser.content;
    const source = typeof req.query.src === 'string' ? req.query.src.slice(0, 120) : null;

    const reply = (payload: ChatResponseBody): void => {
      res.json(payload);
    };

    // --- 1. Constraint #5: payment data never reaches the model or the store --
    // Checked against the RAW body, not the sanitised copy: sanitizeMessages has
    // already redacted anything card-shaped, so only the original can reveal
    // that the customer tried.
    const rawLastUser = lastRawUserContent(body.messages);
    if (containsPaymentData(rawLastUser)) {
      await ctx.analytics.record({
        name: 'payment_data_blocked',
        conversationId,
        source,
      });
      return reply({ reply: PAYMENT_REFUSAL, kind: 'payment_refusal', escalated: false });
    }

    // --- 2. Constraint #3: allergies always go to a human ---------------------
    const allergy = detectAllergyIntent(question);
    if (allergy.escalate) {
      await ctx.analytics.record({
        name: 'escalation_phone',
        conversationId,
        source,
        props: { reason: 'allergy', matched: allergy.matched.slice(0, 5).join(',') },
      });
      return reply({
        reply: buildAllergyResponse(ctx.config.config),
        kind: 'allergy_escalation',
        escalated: true,
      });
    }

    // --- 3. Model ------------------------------------------------------------
    let raw: string;
    try {
      const note = flowContextNote(body.flowStep);
      const outbound = note
        ? messages.map((m, i) =>
            i === messages.length - 1 && m.role === 'user'
              ? { ...m, content: m.content + note }
              : m,
          )
        : messages;

      raw = await ctx.getModel().complete({ system: ctx.systemPrompt, messages: outbound });
    } catch (err) {
      const modelError = err instanceof ModelError ? err : null;
      console.error('[chat] model call failed:', modelError?.kind ?? err);

      // Failing safe means failing towards a human, not towards an apology.
      await ctx.analytics.record({
        name: 'escalation_phone',
        conversationId,
        source,
        props: { reason: `model_error:${modelError?.kind ?? 'unknown'}` },
      });
      const status = modelError?.kind === 'rate_limit' ? 429 : 502;
      res.status(status).json({
        error: 'model_unavailable',
        reply: buildUnknownResponse(ctx.config.config),
        kind: 'guarded',
        escalated: true,
      });
      return;
    }

    // --- 4. Outbound guards --------------------------------------------------
    const declaredUnknown = NO_ANSWER_MARKER.test(raw);
    NO_ANSWER_MARKER.lastIndex = 0;

    let text = raw.replace(NO_ANSWER_MARKER, '').replace(STRAY_MARKER, '').trim();

    const userText = messages.filter((m) => m.role === 'user').map((m) => m.content).join(' ');
    const verdict = checkAssistantOutput(text, { config: ctx.config.config, userText });

    if (!verdict.ok) {
      for (const violation of verdict.violations) {
        await ctx.analytics.record({
          name: 'guard_triggered',
          conversationId,
          source,
          props: { violation: violation.type, evidence: violation.evidence.slice(0, 300) },
        });
      }
      await ctx.analytics.record({
        name: 'unanswered_question',
        conversationId,
        source,
        props: {
          question: question.slice(0, 500),
          reason: `guard_blocked:${verdict.violations.map((v) => v.type).join('|')}`,
        },
      });
      await ctx.analytics.record({
        name: 'escalation_phone',
        conversationId,
        source,
        props: { reason: 'guard_blocked' },
      });

      return reply({
        reply: fallbackFor(verdict.violations, ctx),
        kind: 'guarded',
        escalated: true,
      });
    }

    // --- 5. Log what we couldn't answer -------------------------------------
    if (declaredUnknown) {
      await ctx.analytics.record({
        name: 'unanswered_question',
        conversationId,
        source,
        props: { question: question.slice(0, 500), reason: 'no_approved_fact' },
      });
      await ctx.analytics.record({
        name: 'escalation_phone',
        conversationId,
        source,
        props: { reason: 'no_approved_fact' },
      });
    }

    if (text === '') text = buildUnknownResponse(ctx.config.config);

    return reply({ reply: text, kind: 'model', escalated: declaredUnknown });
  });

  return router;
}

function fallbackFor(violations: GuardViolation[], ctx: AppContext): string {
  const types = new Set(violations.map((v) => v.type));
  if (types.has('date_availability')) return buildDateResponse(ctx.config.config);
  if (types.has('payment_solicitation')) return PAYMENT_REFUSAL;
  return buildUnknownResponse(ctx.config.config);
}
