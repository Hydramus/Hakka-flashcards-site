// Shared app state, set helpers, the review queue and summary counters.
import { $c, setText } from './dom';
import { ALL_SET_ID } from './data';
import { now, shuffle } from './srs';
import { prefetchTTS } from './audio';
import type { Card, CardPool, SetMeta } from './types';

export const app = {
  pool: { cards: new Map(), setsIndex: new Map() } as CardPool,
  sets: [] as SetMeta[],
  activeSetId: null as string | null,
  queue: [] as string[],
  index: null as number | null,
};

const ACTIVE_SET_KEY = 'active_set_v1';
export const getSavedSetId = (): string | null => localStorage.getItem(ACTIVE_SET_KEY);
export function setActiveSetId(id: string): void {
  app.activeSetId = id;
  try { localStorage.setItem(ACTIVE_SET_KEY, id); } catch { /* ignore */ }
}

export function activeSetMeta(): SetMeta | null {
  if (!app.activeSetId || app.activeSetId === ALL_SET_ID) return null;
  return app.sets.find(s => s.id === app.activeSetId) || null;
}
export function activeSetSchema(): string {
  const meta = activeSetMeta();
  return meta ? meta.schema || 'main' : 'mixed';
}

export function currentSetEntries(): Array<[string, Card]> {
  const meta = activeSetMeta();
  if (!meta) return Array.from(app.pool.cards.entries());
  const keys = app.pool.setsIndex.get(meta.file);
  if (!keys) return [];
  const out: Array<[string, Card]> = [];
  for (const k of keys) {
    const c = app.pool.cards.get(k);
    if (c) out.push([k, c]);
  }
  return out;
}
export const currentSetCards = (): Card[] => currentSetEntries().map(e => e[1]);

export function currentFlashCard(): Card | null {
  if (app.index == null) return null;
  return app.pool.cards.get(app.queue[app.index]) || null;
}

// Display names for set badges, by CSV file name.
let setNameByFile = new Map<string, string>();
export function indexSetNames(): void {
  setNameByFile = new Map(app.sets.map(s => [s.file, s.displayName]));
}
export const setDisplayName = (file: string): string => setNameByFile.get(file) || file.replace(/\.csv$/, '');

// ===== Streak counters =====
let session = 0;
export function getLife(): number { return parseInt(localStorage.getItem('streak_life') || '0', 10) || 0; }
export function renderCounters(): void {
  const life = getLife();
  setText('streak-session', 'Session: ' + session);
  setText('streak-life', 'Lifetime: ' + life);
  setText('vocab-session', session);
  setText('vocab-life', life);
}
export function bumpStreak(): void {
  session += 1;
  try { localStorage.setItem('streak_life', String(getLife() + 1)); } catch { /* ignore */ }
  renderCounters();
}

// ===== Queue =====
let onEmptyChange: (empty: boolean) => void = () => {};
export function setEmptyHandler(fn: (empty: boolean) => void): void { onEmptyChange = fn; }

export function buildQueue(): void {
  const entries = currentSetEntries();
  const t = now();
  let keys = entries.filter(([, c]) => !c.due || c.due <= t).map(([k]) => k);
  if (!keys.length) keys = entries.filter(([, c]) => !c.reps).map(([k]) => k);
  app.queue = shuffle(keys);
  app.index = app.queue.length ? 0 : null;
  const info = $c('queue-info');
  if (info) info.textContent = `${app.queue.length} due`;
  onEmptyChange(app.queue.length === 0);
  summarizeStats();
}

/** Warm audio for the current card and the next few. */
export function prefetchUpcoming(): void {
  if (app.index == null) return;
  const prons: string[] = [];
  for (let i = app.index; i < Math.min(app.queue.length, app.index + 4); i++) {
    const c = app.pool.cards.get(app.queue[i]);
    if (c) prons.push(c.pronunciation);
  }
  prefetchTTS(prons);
}

export function summarizeStats(): void {
  const t = now();
  let total = 0, due = 0, fresh = 0, learned = 0;
  for (const [, c] of currentSetEntries()) {
    total++;
    if (!c.due || c.due <= t) due++;
    if (!c.reps) fresh++; else learned++;
  }
  setText('stat-due', due);
  setText('stat-new', fresh);
  setText('stat-review', Math.max(0, due - fresh));
  setText('stat-total', total);
  setText('set-total', total);
  setText('set-due', due);
  setText('set-learned', learned);
  renderCounters();
}
