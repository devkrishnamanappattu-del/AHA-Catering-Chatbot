import { loadConfig, type LoadedConfig } from '../server/lib/configLoader';
import { buildSystemPrompt } from '../server/lib/promptBuilder';
import { MemoryAnalyticsStore, type AnalyticsStore } from '../server/lib/analyticsStore';
import { MemoryLeadStore, type LeadStore } from '../server/lib/store';
import type { CompleteArgs, ModelClient } from '../server/lib/anthropic';
import type { Notifier } from '../server/lib/email';
import type { AppContext } from '../server/context';
import type { StoredLead } from '../shared/types';

/** Fully-filled fictional config — prices, radius, policies all approved. */
export function approvedConfig(): LoadedConfig {
  return loadConfig('config/catering.config.example.json');
}

/** The real config as shipped: everything PENDING_APPROVAL. No prices at all. */
export function pendingConfig(): LoadedConfig {
  return loadConfig('config/catering.config.json');
}

/** Returns a canned reply, and records what it was asked. */
export class FakeModel implements ModelClient {
  calls: CompleteArgs[] = [];

  constructor(private reply: string | ((args: CompleteArgs) => string)) {}

  async complete(args: CompleteArgs): Promise<string> {
    this.calls.push(args);
    return typeof this.reply === 'function' ? this.reply(args) : this.reply;
  }
}

export class RecordingNotifier implements Notifier {
  sent: StoredLead[] = [];
  async notifyNewLead(lead: StoredLead): Promise<void> {
    this.sent.push(lead);
  }
}

export interface TestContext extends AppContext {
  model: FakeModel;
  analytics: AnalyticsStore & MemoryAnalyticsStore;
  leads: LeadStore & MemoryLeadStore;
  notifier: RecordingNotifier;
}

export function makeContext(
  loaded: LoadedConfig,
  modelReply: string | ((args: CompleteArgs) => string) = 'Sure thing.',
): TestContext {
  const model = new FakeModel(modelReply);
  const analytics = new MemoryAnalyticsStore();
  const leads = new MemoryLeadStore();
  const notifier = new RecordingNotifier();

  return {
    config: loaded,
    systemPrompt: buildSystemPrompt(loaded.config, loaded.report),
    leads,
    analytics,
    notifier,
    getModel: () => model,
    model,
  };
}

/** Every analytics event of a given name that was recorded. */
export async function eventsNamed(ctx: TestContext, name: string) {
  return (await ctx.analytics.all()).filter((e) => e.name === name);
}
