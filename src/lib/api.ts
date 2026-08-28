/**
 * API client.
 *
 * Note what is NOT in this file: any Anthropic import, any model name, any key.
 * The browser talks to our own server and nothing else — constraint #4.
 */

import type {
  ChatMessage,
  ChatResponseBody,
  LeadInput,
  LeadResponseBody,
  PublicConfig,
} from '../../shared/types';
import type { QuoteStepId } from '../../shared/quote';

export class ApiClient {
  constructor(
    private readonly base: string,
    private readonly source: string | null,
  ) {}

  private url(path: string): string {
    const query = this.source ? `?src=${encodeURIComponent(this.source)}` : '';
    return `${this.base}${path}${query}`;
  }

  async getConfig(): Promise<PublicConfig> {
    const res = await fetch(this.url('/api/config'), { method: 'GET' });
    if (!res.ok) throw new Error(`config request failed: ${res.status}`);
    return (await res.json()) as PublicConfig;
  }

  async sendChat(args: {
    conversationId: string;
    messages: ChatMessage[];
    flowStep?: QuoteStepId | null;
  }): Promise<ChatResponseBody> {
    const res = await fetch(this.url('/api/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: args.conversationId,
        messages: args.messages,
        flowStep: args.flowStep ?? null,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as Partial<ChatResponseBody> & {
      message?: string;
    };

    if (!res.ok) {
      // The server sends a usable reply even on failure, so the customer always
      // gets a next step instead of an error dialog.
      if (typeof data.reply === 'string') {
        return { reply: data.reply, kind: data.kind ?? 'guarded', escalated: true };
      }
      throw new Error(data.message ?? `chat request failed: ${res.status}`);
    }

    return data as ChatResponseBody;
  }

  async submitLead(lead: LeadInput): Promise<LeadResponseBody> {
    const res = await fetch(this.url('/api/lead'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead),
    });
    return (await res.json()) as LeadResponseBody;
  }

  /**
   * Partial-lead recovery. Uses sendBeacon so it still goes out during
   * pagehide, when fetch is routinely cancelled. The server accepts text/plain
   * for exactly this reason.
   */
  savePartialLead(lead: LeadInput): void {
    const payload = JSON.stringify({ ...lead, partial: true });
    const url = this.url('/api/lead');

    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch {
      // Fall through to fetch.
    }

    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  }

  trackEvent(name: string, conversationId: string, props?: Record<string, unknown>): void {
    const payload = JSON.stringify({ name, conversationId, source: this.source, props });
    const url = this.url('/api/analytics');

    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch {
      // Fall through.
    }

    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  }
}
