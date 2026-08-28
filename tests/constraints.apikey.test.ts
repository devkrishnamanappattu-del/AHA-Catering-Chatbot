/**
 * CONSTRAINT #4 — the Anthropic API key never reaches the client.
 *
 * Checked structurally rather than by grepping a build artifact, so it holds
 * even when `dist/` hasn't been built: nothing that gets bundled into the
 * browser may reference the key, the SDK, or any server module. If `dist/`
 * does exist, the built file is scanned too.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Directories whose contents are compiled into the browser bundle. */
const CLIENT_DIRS = ['src', 'shared'];

function walk(dir: string, exts: string[]): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full, exts));
    } else if (exts.some((e) => full.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

const clientFiles = CLIENT_DIRS.flatMap((d) => walk(d, ['.ts', '.tsx']));

describe('client source', () => {
  it('has files to check (guards against a silently empty scan)', () => {
    expect(clientFiles.length).toBeGreaterThan(10);
  });

  it('never references the API key env var', () => {
    const offenders = clientFiles.filter((f) =>
      readFileSync(f, 'utf8').includes('ANTHROPIC_API_KEY'),
    );
    expect(offenders).toEqual([]);
  });

  it('contains no key-shaped literal', () => {
    const offenders = clientFiles.filter((f) => /sk-ant-[A-Za-z0-9]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('never imports the Anthropic SDK', () => {
    const offenders = clientFiles.filter((f) =>
      /from\s+['"]@anthropic-ai\/sdk['"]/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('never imports anything from the server directory', () => {
    const offenders = clientFiles.filter((f) =>
      /from\s+['"][^'"]*\/server\//.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('exposes no VITE_ variable that could carry a secret', () => {
    // Vite only inlines VITE_-prefixed vars, so this is the only way a secret
    // could legitimately reach the bundle. There must be none.
    const offenders: string[] = [];
    for (const file of clientFiles) {
      const matches = readFileSync(file, 'utf8').match(/VITE_[A-Z0-9_]+/g) ?? [];
      if (matches.some((m) => /KEY|SECRET|TOKEN|PASSWORD|ANTHROPIC/.test(m))) {
        offenders.push(relative(process.cwd(), file));
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('vite configs', () => {
  it('do not define any secret into the bundle', () => {
    for (const config of ['vite.config.ts', 'vite.widget.config.ts']) {
      const text = readFileSync(config, 'utf8');
      expect(text).not.toContain('ANTHROPIC_API_KEY');
      expect(text).not.toMatch(/sk-ant-/);
    }
  });
});

describe('built widget bundle', () => {
  const bundle = 'dist/widget/aha-catering.js';

  it.runIf(existsSync(bundle))('contains no key material', () => {
    const text = readFileSync(bundle, 'utf8');
    expect(text).not.toMatch(/sk-ant-/);
    expect(text).not.toContain('ANTHROPIC_API_KEY');
    expect(text).not.toContain('api.anthropic.com');
  });
});

describe('server source', () => {
  it('reads the key from the environment and nowhere else', () => {
    const envFile = readFileSync('server/env.ts', 'utf8');
    expect(envFile).toContain("str('ANTHROPIC_API_KEY')");

    // Allowlist: env.ts reads it, anthropic.ts uses it, app.ts only checks
    // whether it is present for the health endpoint. Nothing else may see it.
    const allowed = ['server/env.ts', 'server/lib/anthropic.ts', 'server/app.ts'];
    const users = walk('server', ['.ts'])
      .filter((f) => readFileSync(f, 'utf8').includes('anthropicApiKey'))
      .map((f) => relative(process.cwd(), f).replace(/\\/g, '/'));

    expect(users.sort()).toEqual(allowed.sort());
  });

  it('never hard-codes a key', () => {
    for (const file of walk('server', ['.ts'])) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/sk-ant-[A-Za-z0-9]{10}/);
    }
  });
});
