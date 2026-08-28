/**
 * Widget entry point — the file behind the single script tag.
 *
 *   <script src="https://your-host/embed/aha-catering.js"
 *           data-api-base="https://your-host"
 *           defer></script>
 *
 * Contains no API key and no Anthropic code. Everything model-related happens
 * on the server behind /api/chat.
 */

import { readEmbedOptions } from './lib/embed';
import { mount } from './mount';

// Must run synchronously at module scope: document.currentScript is only valid
// while the script is executing.
const options = readEmbedOptions();

function start(): void {
  try {
    mount(options);
  } catch (err) {
    // A broken widget must never take the restaurant's page down with it.
    console.error('[aha-catering] failed to mount:', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
