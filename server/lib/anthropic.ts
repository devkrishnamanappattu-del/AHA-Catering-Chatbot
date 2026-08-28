/**
 * The only place in the codebase that talks to the Anthropic API.
 *
 * Constraint #4: the API key lives here, on the server, read from the
 * environment. Nothing under /src imports this file, and the widget bundle has
 * no code path that could reach it.
 *
 * Non-streaming on purpose. Every reply is checked by server/lib/guards.ts
 * before it is returned, and a guard can only inspect a complete message. The
 * bot's answers are two or three sentences by design, so the latency cost of
 * buffering is small and worth paying for an airtight price/date check.
 */

import Anthropic from '@anthropic-ai/sdk';

import { env } from '../env';
import type { ChatMessage } from '../../shared/types';

export interface CompleteArgs {
  system: string;
  messages: ChatMessage[];
}

export interface ModelClient {
  complete(args: CompleteArgs): Promise<string>;
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'rate_limit' | 'connection' | 'refusal' | 'unknown',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ModelError';
  }
}

export class AnthropicModelClient implements ModelClient {
  private client: Anthropic;

  constructor(
    apiKey: string = env.anthropicApiKey,
    private model: string = env.anthropicModel,
  ) {
    if (!apiKey) {
      throw new ModelError('ANTHROPIC_API_KEY is not set on the server.', 'auth');
    }
    this.client = new Anthropic({ apiKey });
  }

  async complete({ system, messages }: CompleteArgs): Promise<string> {
    try {
      const params: Record<string, unknown> = {
        model: this.model,
        max_tokens: env.maxOutputTokens,
        // The system prompt is identical on every request, so cache it. This is
        // a no-op if the prompt is below the model's cacheable minimum.
        system: [
          {
            type: 'text',
            text: system,
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        // A logistics FAQ bot wants short, fast, literal answers, and Sonnet 4.6
        // defaults to effort "high" — latency this use case doesn't need.
        thinking: { type: 'disabled' },
        output_config: { effort: 'low' },
      };

      // `output_config` is only typed on newer SDK releases; the API accepts it
      // either way, so the params object is assembled untyped and asserted here.
      const response = await this.client.messages.create(
        params as unknown as Anthropic.MessageCreateParamsNonStreaming,
      );

      if (response.stop_reason === 'refusal') {
        throw new ModelError('The model declined to answer.', 'refusal');
      }

      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('')
        .trim();

      if (!text) {
        throw new ModelError('The model returned an empty response.', 'unknown');
      }

      return text;
    } catch (err) {
      throw normalizeError(err);
    }
  }
}

function normalizeError(err: unknown): ModelError {
  if (err instanceof ModelError) return err;

  if (err instanceof Anthropic.AuthenticationError) {
    return new ModelError('Anthropic rejected the API key.', 'auth', err.status);
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new ModelError('Rate limited by Anthropic.', 'rate_limit', err.status);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new ModelError('Could not reach the Anthropic API.', 'connection');
  }
  if (err instanceof Anthropic.APIError) {
    return new ModelError(`Anthropic API error: ${err.message}`, 'unknown', err.status);
  }
  return new ModelError(`Unexpected model error: ${(err as Error)?.message ?? err}`, 'unknown');
}

// ---------------------------------------------------------------------------

let singleton: ModelClient | null = null;

export function getModelClient(): ModelClient {
  if (!singleton) singleton = new AnthropicModelClient();
  return singleton;
}

/** Test seam — lets the route tests run with no API key and no network. */
export function setModelClientForTesting(client: ModelClient | null): void {
  singleton = client;
}
