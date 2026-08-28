/**
 * Options read off the embedding <script> tag:
 *
 *   <script src="https://host/embed/aha-catering.js"
 *           data-api-base="https://host"
 *           data-open="false"
 *           defer></script>
 */

export interface EmbedOptions {
  /** Origin the API lives on. Empty string means same-origin. */
  apiBase: string;
  /** Open the panel on load. Off by default — a launcher shouldn't ambush people. */
  autoOpen: boolean;
  /** Override the launcher label for a different page context. */
  launcherLabel: string;
}

const DEFAULTS: EmbedOptions = {
  apiBase: '',
  autoOpen: false,
  launcherLabel: 'Catering help',
};

function findScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement) return current;
  return document.querySelector<HTMLScriptElement>('script[src*="aha-catering"]');
}

export function readEmbedOptions(): EmbedOptions {
  const script = findScript();
  if (!script) return { ...DEFAULTS };

  const apiBase = (script.dataset.apiBase ?? '').replace(/\/+$/, '');
  const autoOpen = script.dataset.open === 'true';
  const launcherLabel = script.dataset.launcherLabel ?? DEFAULTS.launcherLabel;

  return { apiBase, autoOpen, launcherLabel };
}
