import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import { resolveConfig, type ResolveResult } from '../../shared/config-resolve';
import type { CateringConfig, ConfigReport } from '../../shared/config-types';

export interface LoadedConfig extends ResolveResult {
  path: string;
  loadedAt: Date;
}

let cached: LoadedConfig | null = null;

export function loadConfig(configPath: string, cwd = process.cwd()): LoadedConfig {
  const abs = resolvePath(cwd, configPath);

  let text: string;
  try {
    text = readFileSync(abs, 'utf8');
  } catch (err) {
    throw new Error(
      `Could not read catering config at ${abs}. ` +
        `Set CATERING_CONFIG_PATH, or copy config/catering.config.example.json to get started. ` +
        `(${(err as Error).message})`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `catering config at ${abs} is not valid JSON: ${(err as Error).message}. ` +
        `A trailing comma or a missing quote is the usual cause.`,
    );
  }

  const { config, report } = resolveConfig(raw);
  cached = { config, report, path: abs, loadedAt: new Date() };
  return cached;
}

export function getConfig(): LoadedConfig {
  if (!cached) throw new Error('config not loaded — call loadConfig() during startup');
  return cached;
}

/** Test seam: install a config without touching disk. */
export function setConfigForTesting(config: CateringConfig, report: ConfigReport): LoadedConfig {
  cached = { config, report, path: '<test>', loadedAt: new Date() };
  return cached;
}

export function clearConfigForTesting(): void {
  cached = null;
}

/**
 * The startup report. This is the thing that tells a manager what is still
 * pending, so print it loudly and print it every boot.
 */
export function formatStartupReport(loaded: LoadedConfig): string {
  const { report, path } = loaded;
  const lines: string[] = [];

  lines.push('─'.repeat(72));
  lines.push('  AHA catering config');
  lines.push(`  file     : ${path}`);
  lines.push(
    `  approval : ${report.approved ? 'APPROVED' : 'PENDING — not reviewed by a manager'}`,
  );
  lines.push(
    `  fields   : ${report.filled.length} filled · ${report.pending.length} pending approval · ${report.blank.length} blank`,
  );

  if (report.errors.length > 0) {
    lines.push('');
    lines.push('  ERRORS (the bot cannot run correctly until these are fixed):');
    for (const e of report.errors) lines.push(`    ✗ ${e}`);
  }

  if (report.pending.length > 0) {
    lines.push('');
    lines.push('  STILL MARKED PENDING_APPROVAL — the bot will refuse these topics:');
    for (const p of report.pending) lines.push(`    · ${p}`);
  }

  if (report.blank.length > 0) {
    lines.push('');
    lines.push('  BLANK (treated as unknown — the bot escalates instead of answering):');
    for (const b of report.blank) lines.push(`    · ${b}`);
  }

  if (report.warnings.length > 0) {
    lines.push('');
    lines.push('  WARNINGS:');
    for (const w of report.warnings) lines.push(`    ! ${w}`);
  }

  lines.push('─'.repeat(72));
  return lines.join('\n');
}
