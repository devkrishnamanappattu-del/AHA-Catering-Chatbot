import { createApp } from './app';
import { assertServerEnv, env } from './env';
import { formatStartupReport, loadConfig } from './lib/configLoader';
import { buildSystemPrompt } from './lib/promptBuilder';
import { JsonlAnalyticsStore } from './lib/analyticsStore';
import { JsonFileLeadStore } from './lib/store';
import { createNotifier } from './lib/email';
import { getModelClient } from './lib/anthropic';
import type { AppContext } from './context';

function boot(): void {
  // 1. Config first — nothing else is meaningful without it.
  const loaded = loadConfig(env.configPath);
  console.log('');
  console.log(formatStartupReport(loaded));
  console.log('');

  if (loaded.report.errors.length > 0) {
    console.error('Refusing to start: the catering config has errors (listed above).');
    process.exit(1);
  }

  // 2. Nothing goes live unreviewed.
  if (!loaded.report.approved && !env.allowUnapprovedConfig) {
    console.error(
      'Refusing to start: approval.status is "pending".\n' +
        'A manager needs to review config/catering.config.json and set approval.status to "approved".\n' +
        'For local development set ALLOW_UNAPPROVED_CONFIG=true.',
    );
    process.exit(1);
  }

  for (const problem of assertServerEnv()) console.warn(`[env] ${problem}`);

  // 3. System prompt is assembled once, from the config.
  const systemPrompt = buildSystemPrompt(loaded.config, loaded.report, {
    templatePath: env.promptTemplatePath,
  });

  const ctx: AppContext = {
    config: loaded,
    systemPrompt,
    leads: new JsonFileLeadStore(env.dataDir),
    analytics: new JsonlAnalyticsStore(env.dataDir),
    notifier: createNotifier(),
    getModel: getModelClient,
  };

  const app = createApp(ctx);

  app.listen(env.port, () => {
    console.log(`AHA catering bot listening on http://localhost:${env.port}`);
    console.log(`  model      ${env.anthropicModel}`);
    console.log(`  dashboard  http://localhost:${env.port}/admin/stats`);
    console.log(`  embed      http://localhost:${env.port}/embed/aha-catering.js`);
    console.log('');
  });
}

boot();
