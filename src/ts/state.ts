// Shared app state, set helpers, the review queue and summary counters.
import { $c, setText } from './dom';
import { ALL_SET_ID } from './data';
import { now, shuffle } from './srs';
import { prefetchTTS } from './audio';
import { setTitle } from './setinfo';
import type { Card, CardPool, Progress, Rating, SetMeta } from './types';

/** The last flashcard rating, kept until the next answer so it can be undone. */
export interface LastRating { key: string; rating: Rating; before: Progress; day: string; isNew: boolean }

export const app = {
  pool: { cards: new Map(), setsIndex: new Map(), unplaced: new Map(), unplacedText: new Map() } as CardPool,
  sets: [] as SetMeta[],
  activeSetId: null as string | null,
  /** Some word lists are still on their way. */
  loading: true,
  queue: [] as string[],
  index: null as number | null,
  lastRating: null as LastRating | null,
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
/** Show the cards, or that their words are loading / couldn't be loaded (style.css, [data-words]). */
export function renderWordsStatus(): boolean {
  const failed = !app.loading && app.sets.some(s => !app.pool.setsIndex.has(s.file));
  const meta = activeSetMeta();
  const ready = meta ? app.pool.setsIndex.has(meta.file) : !app.loading && app.pool.setsIndex.size > 0;
  const status = ready ? (failed ? 'partial' : 'ready') : app.loading ? 'loading' : 'failed';
  document.querySelector<HTMLElement>('.page')!.dataset.words = status;
  return ready;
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
export function bumpStreak(by: 1 | -1 = 1): void {
  session = Math.max(0, session + by);
  try { localStorage.setItem('streak_life', String(Math.max(0, getLife() + by))); } catch { /* ignore */ }
  renderCounters();
}

// ===== Queue =====
let onEmptyChange: (empty: boolean) => void = () => {};
export function setEmptyHandler(fn: (empty: boolean) => void): void { onEmptyChange = fn; }

export function buildQueue(): void {
  app.lastRating = null;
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

/**
 * Move on from a word just answered. The rest of the queue keeps its order, so the
 * audio already fetched for the next words gets used; words that have come due
 * since then join ahead of the new ones.
 */
export function advanceQueue(answeredKey: string): void {
  const t = now();
  const queue = app.queue.filter(k => k !== answeredKey);
  const queued = new Set(queue);
  const due = currentSetEntries()
    .filter(([k, c]) => c.due && c.due <= t && !queued.has(k))
    .sort((a, b) => (a[1].due || 0) - (b[1].due || 0))
    .map(([k]) => k);
  if (due.length) {
    const firstNew = queue.findIndex(k => !app.pool.cards.get(k)?.due);
    queue.splice(firstNew < 0 ? queue.length : firstNew, 0, ...due);
  }
  if (!queue.length) { buildQueue(); return; }
  app.queue = queue;
  app.index = 0;
  onEmptyChange(false);
  summarizeStats();
}

/** Another tab changed these words: don't ask them again here, but leave the card on screen alone. */
export function studiedElsewhere(keys: Set<string>): void {
  if (app.lastRating && keys.has(app.lastRating.key)) app.lastRating = null; // undoing it would undo their answer
  const t = now();
  const current = app.index == null ? undefined : app.queue[app.index];
  app.queue = app.queue.filter(k => k === current || !keys.has(k) || (app.pool.cards.get(k)?.due || 0) <= t);
  if (current !== undefined) app.index = app.queue.indexOf(current);
  summarizeStats();
}

/** Put a word back at the front, e.g. after undoing its rating. */
export function requeueFirst(key: string): void {
  app.queue = [key, ...app.queue.filter(k => k !== key)];
  app.index = 0;
  onEmptyChange(false);
  summarizeStats();
}

/** Put the current word at the back of the queue, unrated. */
export function skipCurrent(): void {
  if (app.index == null) return;
  app.queue.push(...app.queue.splice(app.index, 1));
  app.index = 0;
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
