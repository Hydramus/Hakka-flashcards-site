// Tiny DOM helpers.

/** Look up an element by id (no caching; use for elements that may be re-rendered). */
export function $<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

const cache: Record<string, HTMLElement | null> = {};

/** Look up a static element by id, cached after the first lookup. */
export function $c<T extends HTMLElement = HTMLElement>(id: string): T {
  if (!(id in cache) || cache[id] === null) cache[id] = document.getElementById(id);
  return cache[id] as T;
}

export function setText(id: string, value: string | number): void {
  const el = $c(id);
  if (el) el.textContent = String(value);
}

export function escapeHTML(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>
  )[c]);
}

export const isMobileQuery = window.matchMedia('(max-width: 768px)');
export const isMobile = (): boolean => isMobileQuery.matches;
