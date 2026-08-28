/**
 * GET /admin/stats       basic-auth HTML dashboard
 * GET /admin/stats.json  the same data as JSON
 *
 * Server-rendered on purpose — no build step, no client bundle, nothing to keep
 * in sync. The manager opens a URL and reads it.
 */

import { Router, type Request, type Response } from 'express';

import { env } from '../env';
import type { AppContext } from '../context';
import { basicAuth } from '../lib/auth';
import { summarize, type StatsSummary } from '../lib/analyticsStore';
import { QUOTE_STEPS, QUOTE_STEP_ORDER, type QuoteStepId } from '../../shared/quote';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function countRows(map: Record<string, number>, emptyLabel = 'Nothing yet'): string {
  const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return `<p class="empty">${emptyLabel}</p>`;
  const max = Math.max(...entries.map(([, v]) => v));
  return `<table>${entries
    .map(
      ([key, value]) => `<tr>
        <th>${esc(key)}</th>
        <td class="num">${value}</td>
        <td class="bar"><span style="width:${max === 0 ? 0 : (value / max) * 100}%"></span></td>
      </tr>`,
    )
    .join('')}</table>`;
}

function renderHtml(summary: StatsSummary, ctx: AppContext): string {
  const { report } = ctx.config;

  const funnelRows = [
    ['Conversations started', summary.conversationsStarted],
    ['Reached the quote flow', summary.reachedQuoteFlow],
    ['Completed the flow', summary.completedFlows],
    ['Abandoned the flow', summary.abandonedFlows],
    ['Enquiries captured', summary.leadsTotal],
  ] as const;

  const abandonment = QUOTE_STEP_ORDER.map((step: QuoteStepId) => {
    const count = summary.abandonmentByStep[step] ?? 0;
    return [`${step} — “${QUOTE_STEPS[step].question}”`, count] as const;
  }).filter(([, count]) => count > 0);

  const abandonmentMap: Record<string, number> = {};
  for (const [label, count] of abandonment) abandonmentMap[label] = count;

  const unanswered =
    summary.unansweredQuestions.length === 0
      ? '<p class="empty">Nothing logged yet. Once customers start asking things the config doesn’t cover, they appear here.</p>'
      : `<ol class="questions">${summary.unansweredQuestions
          .map(
            (q) => `<li>
              <p class="q">${esc(q.question)}</p>
              <p class="meta">${esc(q.ts.replace('T', ' ').slice(0, 16))} · ${esc(q.reason)}</p>
            </li>`,
          )
          .join('')}</ol>`;

  const pendingFields =
    report.pending.length + report.blank.length === 0
      ? '<p class="empty">Every field is filled in.</p>'
      : `<ul class="fields">${[...report.pending, ...report.blank]
          .slice(0, 200)
          .map((f) => `<li><code>${esc(f)}</code></li>`)
          .join('')}</ul>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AHA catering bot — stats</title>
<style>
  :root {
    --bg: #fbf7f2; --card: #fff; --ink: #2a1c14; --muted: #7c6555;
    --line: #e8ddd1; --accent: #a8341a; --accent-soft: #f2d9cf;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink);
    font: 16px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .wrap { max-width: 1000px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 1.6rem; margin: 0 0 4px; }
  .sub { color: var(--muted); margin: 0 0 28px; font-size: .9rem; }
  section { background: var(--card); border: 1px solid var(--line); border-radius: 14px;
    padding: 20px 22px; margin-bottom: 18px; }
  section h2 { font-size: 1rem; text-transform: uppercase; letter-spacing: .06em;
    color: var(--muted); margin: 0 0 14px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 14px; }
  .kpi { background: var(--bg); border-radius: 10px; padding: 14px 16px; }
  .kpi .v { font-size: 1.9rem; font-weight: 650; line-height: 1.1; }
  .kpi .l { color: var(--muted); font-size: .82rem; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-weight: 500; padding: 6px 10px 6px 0; vertical-align: middle; }
  td.num { width: 56px; text-align: right; font-variant-numeric: tabular-nums; padding-right: 12px; }
  td.bar { width: 45%; }
  td.bar span { display: block; height: 8px; border-radius: 4px; background: var(--accent-soft); }
  tr + tr th, tr + tr td { border-top: 1px solid var(--line); }
  .empty { color: var(--muted); font-size: .9rem; margin: 0; }
  .highlight { border-color: var(--accent); border-width: 2px; }
  .highlight h2 { color: var(--accent); }
  ol.questions { margin: 0; padding-left: 20px; }
  ol.questions li { margin-bottom: 12px; }
  ol.questions .q { margin: 0; }
  ol.questions .meta { margin: 2px 0 0; color: var(--muted); font-size: .78rem; }
  ul.fields { columns: 2; margin: 0; padding-left: 18px; font-size: .85rem; color: var(--muted); }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .85em; }
  .banner { background: var(--accent-soft); border: 1px solid var(--accent);
    border-radius: 10px; padding: 12px 16px; margin-bottom: 18px; font-size: .9rem; }
  @media (max-width: 640px) { ul.fields { columns: 1; } }
</style>
</head>
<body>
<div class="wrap">
  <h1>AHA catering bot</h1>
  <p class="sub">Generated ${esc(summary.generatedAt.replace('T', ' ').slice(0, 16))} ·
     config: <code>${esc(ctx.config.path)}</code></p>

  ${
    report.approved
      ? ''
      : '<div class="banner"><strong>Config is not approved.</strong> ' +
        'approval.status is still “pending”, so a manager has not signed off on the facts ' +
        'the bot is allowed to state.</div>'
  }

  <section>
    <h2>Funnel</h2>
    <div class="kpis">
      ${funnelRows
        .map(([label, value]) => `<div class="kpi"><div class="v">${value}</div><div class="l">${esc(label)}</div></div>`)
        .join('')}
      <div class="kpi"><div class="v">${pct(summary.conversionRate)}</div>
        <div class="l">Conversations → enquiries</div></div>
    </div>
  </section>

  <section>
    <h2>Where flows are abandoned</h2>
    ${countRows(abandonmentMap, 'No abandoned flows yet.')}
  </section>

  <section class="highlight">
    <h2>Unanswered questions — ${summary.unansweredCount} logged</h2>
    <p class="sub" style="margin-top:-8px">
      Every question the bot had no approved answer for. This list is the to-do list
      for <code>catering.config.json</code> — work down it in order of repetition.
    </p>
    ${unanswered}
  </section>

  <section>
    <h2>Enquiries captured</h2>
    <div class="kpis">
      <div class="kpi"><div class="v">${summary.leadsComplete}</div><div class="l">Complete</div></div>
      <div class="kpi"><div class="v">${summary.leadsPartial}</div><div class="l">Partial (recovered)</div></div>
    </div>
    <h2 style="margin-top:22px">By event type</h2>
    ${countRows(summary.leadsByEventType)}
    <h2 style="margin-top:22px">By headcount</h2>
    ${countRows(summary.leadsByHeadcountBand)}
    <h2 style="margin-top:22px">By source (<code>?src=</code>)</h2>
    ${countRows(summary.leadsBySource)}
  </section>

  <section>
    <h2>Escalations to a person — ${summary.escalationsToPhone}</h2>
    ${countRows(summary.escalationsByReason)}
  </section>

  <section>
    <h2>Safety guards</h2>
    <div class="kpis">
      <div class="kpi"><div class="v">${summary.guardTriggers}</div>
        <div class="l">Replies blocked before sending</div></div>
      <div class="kpi"><div class="v">${summary.paymentDataBlocked}</div>
        <div class="l">Payment data blocked</div></div>
    </div>
    ${Object.keys(summary.guardsByType).length > 0 ? countRows(summary.guardsByType) : ''}
  </section>

  <section>
    <h2>Config fields still unfilled — ${report.pending.length + report.blank.length}</h2>
    ${pendingFields}
  </section>
</div>
</body>
</html>`;
}

export function createStatsRouter(ctx: AppContext): Router {
  const router = Router();
  const auth = basicAuth({ user: env.adminUser, password: env.adminPassword });

  const build = async (): Promise<StatsSummary> =>
    summarize(await ctx.analytics.all(), await ctx.leads.list());

  router.get('/stats.json', auth, async (_req: Request, res: Response) => {
    res.json(await build());
  });

  router.get('/stats', auth, async (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderHtml(await build(), ctx));
  });

  return router;
}
