import 'dotenv/config';

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

function bool(name: string, fallback = false): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return v === 'true' || v === '1' || v === 'yes';
}

function int(name: string, fallback: number): number {
  const v = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(v) ? v : fallback;
}

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  isProduction: str('NODE_ENV', 'development') === 'production',

  port: int('PORT', 8787),
  allowedOrigins: str('ALLOWED_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  /** SERVER ONLY. Never referenced from anything under /src. */
  anthropicApiKey: str('ANTHROPIC_API_KEY'),
  anthropicModel: str('ANTHROPIC_MODEL', 'claude-sonnet-4-6'),

  configPath: str('CATERING_CONFIG_PATH', 'config/catering.config.json'),
  promptTemplatePath: str('PROMPT_TEMPLATE_PATH', 'config/system-prompt.md'),
  allowUnapprovedConfig: bool('ALLOW_UNAPPROVED_CONFIG', false),

  dataDir: str('DATA_DIR', 'data'),

  adminUser: str('ADMIN_USER', 'manager'),
  adminPassword: str('ADMIN_PASSWORD'),

  leadNotifyTo: str('LEAD_NOTIFY_TO'),
  leadNotifyFrom: str('LEAD_NOTIFY_FROM'),
  smtpHost: str('SMTP_HOST'),
  smtpPort: int('SMTP_PORT', 587),
  smtpSecure: bool('SMTP_SECURE', false),
  smtpUser: str('SMTP_USER'),
  smtpPassword: str('SMTP_PASSWORD'),

  /** Requests per window, per IP, on /api/chat. */
  chatRateLimit: int('CHAT_RATE_LIMIT', 30),
  chatRateWindowMs: int('CHAT_RATE_WINDOW_MS', 60_000),

  /** Hard caps so the proxy can't be used as a general-purpose model endpoint. */
  maxMessagesPerRequest: int('MAX_MESSAGES_PER_REQUEST', 40),
  maxCharsPerMessage: int('MAX_CHARS_PER_MESSAGE', 2000),
  maxOutputTokens: int('MAX_OUTPUT_TOKENS', 700),
} as const;

export function assertServerEnv(): string[] {
  const problems: string[] = [];

  if (!env.anthropicApiKey) {
    problems.push('ANTHROPIC_API_KEY is not set — /api/chat will return an error.');
  } else if (!env.anthropicApiKey.startsWith('sk-')) {
    problems.push('ANTHROPIC_API_KEY does not look like an Anthropic key.');
  }

  if (env.isProduction) {
    if (!env.adminPassword) {
      problems.push('ADMIN_PASSWORD must be set in production — /admin/stats is otherwise open.');
    }
    if (env.allowedOrigins.includes('*')) {
      problems.push('ALLOWED_ORIGINS must not be "*" in production.');
    }
  }

  return problems;
}
