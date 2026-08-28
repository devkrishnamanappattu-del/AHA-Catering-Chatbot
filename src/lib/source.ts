/**
 * `?src=` attribution.
 *
 * Read from the page URL and kept for the tab's session, so a lead submitted
 * after the customer has clicked around still carries the campaign it came in
 * on. Lands on the lead's hidden `source` field and on every analytics event.
 */

const KEY = 'aha_catering_src';

export function resolveSource(): string | null {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('src');
    if (fromUrl) {
      const trimmed = fromUrl.slice(0, 120);
      window.sessionStorage.setItem(KEY, trimmed);
      return trimmed;
    }
    return window.sessionStorage.getItem(KEY);
  } catch {
    // Private mode / storage disabled — attribution is nice to have, not critical.
    return null;
  }
}
