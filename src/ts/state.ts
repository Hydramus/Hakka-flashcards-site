// Shared app state, set helpers, the review queue and summary counters.
import { $c, setText } from './dom';
import { ALL_SET_ID } from './data';
import { now, shuffle } from './srs';
import { prefetchTTS } from './audio';
import { setTitle } from './setinfo';
import type { Card, CardPool, SetMeta } from './types';

export const app = {
  pool: { cards: new Map(), setsIndex: new Map(), unplaced: new Map() } as CardPool,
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
  setNameByFile = new Map(app.sets.map(s => [s.file, setTitle(s)]));
}
export const setDisplayName = (file: string): string => setNameByFile.get(file) || file.replace(/\.csv$/, '');

// ===== Streak counters =====
let session = 0;
export function getLife(): number { return parseInt(localStorage.getItem('streak_life') || '0', 10) || 0; }
export function renderCounters(): void {
  const life = getLife();
  setText('streak-session', session);
  const chip = $c('score-chip');
  if (chip) {
    chip.dataset.tip = `Correct answers: ${session} this visit, ${life.toLocaleString()} all time.`;
    // Starts with the visible "N correct" so voice control can find the button by what it shows.
    chip.setAttribute('aria-label', `${session} correct this visit, ${life.toLocaleString()} all time`);
  }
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
  // Words you've seen that are due come first, most overdue first (this is what
  // brings a "Forgot" word back after 10 minutes); then new words, shuffled.
  const due = entries.filter(([, c]) => c.due && c.due <= t).sort((a, b) => (a[1].due || 0) - (b[1].due || 0));
  const fresh = entries.filter(([, c]) => !c.due);
  let keys = [...due.map(([k]) => k), ...shuffle(fresh.map(([k]) => k))];
  // Nothing due and no new words: practise words still in their short relearning step.
  if (!keys.length) keys = shuffle(entries.filter(([, c]) => !c.reps).map(([k]) => k));
  app.queue = keys;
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
  let total = 0, due = 0, learned = 0;
  for (const [, c] of currentSetEntries()) {
    total++;
    if (!c.due || c.due <= t) due++;
    if (c.reps) learned++;
  }
  setText('set-total', total.toLocaleString());
  setText('set-due', due.toLocaleString());
  setText('set-learned', learned.toLocaleString());
  renderCounters();
}
