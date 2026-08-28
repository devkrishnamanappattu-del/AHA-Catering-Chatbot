import { createRoot } from 'react-dom/client';

// `?inline` returns the compiled Tailwind CSS as a string instead of emitting a
// stylesheet asset, which is what lets the whole widget ship as one file.
import css from './widget.css?inline';

import type { EmbedOptions } from './lib/embed';
import { Widget } from './widget/Widget';

const HOST_ID = 'aha-catering-widget';

/**
 * Mounts into a shadow root.
 *
 * The widget is embedded on a page whose CSS we don't control and mustn't
 * disturb. A shadow root gives isolation in both directions: the host page's
 * styles can't reach in and break the widget, and our reset can't leak out and
 * break their page.
 */
export function mount(options: EmbedOptions): void {
  if (document.getElementById(HOST_ID)) return; // already mounted

  const host = document.createElement('div');
  host.id = HOST_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = css;
  shadow.appendChild(style);

  const container = document.createElement('div');
  shadow.appendChild(container);

  createRoot(container).render(<Widget options={options} />);
}
