import type { LoadedConfig } from './lib/configLoader';
import type { AnalyticsStore } from './lib/analyticsStore';
import type { LeadStore } from './lib/store';
import type { Notifier } from './lib/email';
import type { ModelClient } from './lib/anthropic';

/**
 * Everything the routes need, injected rather than imported, so tests can run
 * the real Express app against in-memory stores and a fake model.
 */
export interface AppContext {
  config: LoadedConfig;
  /** Assembled once at startup from the config. */
  systemPrompt: string;
  leads: LeadStore;
  analytics: AnalyticsStore;
  notifier: Notifier;
  /** Lazy so the app can boot without an API key (every other route still works). */
  getModel: () => ModelClient;
}
