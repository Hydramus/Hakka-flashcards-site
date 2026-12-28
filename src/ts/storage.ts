// Progress persistence.
//
// v3 (`srs_cards_v3`): only cards you've actually studied, and only their SRS
// numbers; the card text lives in the CSVs. A new user stores ~30 bytes, a
// heavy user a few tens of KB. (v2 stored all ~2,900 cards with their text:
// ~620 KB rewritten synchronously after every answer.)
//
// Cards that have progress but no longer exist in any CSV (e.g. imported from a
// backup, or removed from a CSV) keep their text in `extra` so they still show.
//
// v2 (`srs_cards_v2`, plus OPFS copy) and v1 (`srs_decks_v1`) are read once for
// migration and left in place untouched as a backup.
//
// The site can be open in several tabs, each holding all the progress in memory.
// Before saving, a tab picks up what the others saved since it last looked (pull()).
import type { CardPool, Progress } from './types';

const KEY_V3 = 'srs_cards_v3';
const KEY_V2 = 'srs_cards_v2';
const OPFS_V2 = 'srs_cards_v2.json';
const KEY_V1 = 'srs_decks_v1';
const OPFS_V1 = 'srs_decks_v1.json';
const KEY_V1_BACKUP = 'srs_decks_v1_backup';

/** [due, reps, ease, interval, firstSeenAt, lastSeenAt, seenCount, correctCount, incorrectCount, studied] */
type Packed = [number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null, 0 | 1];
interface ExtraText { c: string; p: string; m?: string; d?: string; e?: string }
export interface StateV3 {
  version: 3;
  cards: Record<string, Packed>;
  extra?: Record<string, ExtraText>;
}

/** Card shape stored by v2 (and inside v1 decks after parsing). */
interface V2Card extends Progress {
  id?: string;
  hakka_chars?: string;
  pronunciation?: string;
  mandarin?: string;
  chinese_def?: string;
  english?: string;
  sources?: string[];
}
interface StateV2 { version?: 2; cards: Record<string, V2Card> }

/** What the app gets back: progress per card key, plus text for orphans. */
export interface LoadedProgress {
  progress: Map<string, Progress>;
  extra: Map<string, V2Card>;
  /** True when this load migrated older data and should be saved once. */
  migrated: boolean;
}

// Saved data and backup files can hold anything, and some of these values end up in
// the page's HTML: only real numbers and strings get in.
const n = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
const u = (v: unknown): number | undefined => n(v) ?? undefined;
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export function hasProgress(p: Progress): boolean {
  return Boolean((p.reps || 0) > 0 || (p.seenCount || 0) > 0 || p.studied || p.due);
}

function pack(p: Progress): Packed {
  return [n(p.due), n(p.reps), n(p.ease), n(p.interval), n(p.firstSeenAt), n(p.lastSeenAt),
    n(p.seenCount), n(p.correctCount), n(p.incorrectCount), p.studied ? 1 : 0];
}

function unpack(a: Packed | []): Progress {
  return {
    due: u(a[0]), reps: u(a[1]), ease: u(a[2]), interval: u(a[3]),
    firstSeenAt: u(a[4]), lastSeenAt: u(a[5]), seenCount: u(a[6]),
    correctCount: u(a[7]), incorrectCount: u(a[8]), studied: a[9] === 1,
  };
}

function progressOf(c: Progress): Progress {
  return {
    due: c.due, reps: c.reps, ease: c.ease, interval: c.interval,
    firstSeenAt: c.firstSeenAt, lastSeenAt: c.lastSeenAt, seenCount: c.seenCount,
    correctCount: c.correctCount, incorrectCount: c.incorrectCount, studied: c.studied,
  };
}

// ===== Identity =====
export function nfcTrim(s: string | undefined): string {
  return (s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}
export function cardKeyOf(row: { hakka_chars?: string; pronunciation?: string }): string {
  return nfcTrim(row.hakka_chars) + '|' + nfcTrim((row.pronunciation || '').toLowerCase());
}

// ===== Legacy readers =====
async function readOpfsJson<T>(filename: string): Promise<T | null> {
  try {
    if (typeof navigator?.storage?.getDirectory !== 'function') return null;
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(filename, { create: false }).catch(() => null);
    if (!fh) return null;
    const text = await (await fh.getFile()).text();
    return text ? (JSON.parse(text) as T) : null;
  } catch { return null; }
}

function readLocalJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

/** v1 shape: { [deckName]: { cards: [{ back: JSON.stringify(row), ...progress }] } } */
export function v1ToV2(oldDecks: unknown): StateV2 {
  const out: StateV2 = { version: 2, cards: {} };
  if (!oldDecks || typeof oldDecks !== 'object') return out;
  for (const deck of Object.values(oldDecks as Record<string, { cards?: Array<V2Card & { back?: string }> }>)) {
    if (!deck || !Array.isArray(deck.cards)) continue;
    for (const card of deck.cards) {
      let row: V2Card | null = null;
      try { row = JSON.parse(card.back || ''); } catch { continue; }
      if (!row || !row.hakka_chars || !row.pronunciation) continue;
      const key = cardKeyOf(row);
      const existing = out.cards[key];
      if (!existing || (card.lastSeenAt || 0) > (existing.lastSeenAt || 0)) {
        out.cards[key] = { ...row, ...progressOf(card) };
      }
    }
  }
  return out;
}

function fromV2(state: StateV2): LoadedProgress {
  const progress = new Map<string, Progress>();
  const extra = new Map<string, V2Card>();
  for (const [key, c] of Object.entries(state.cards || {})) {
    if (!c) continue;
    const p = unpack(pack(c));
    if (!hasProgress(p)) continue;
    progress.set(key, p);
    extra.set(key, { // pruned to true orphans in buildCardPool
      hakka_chars: text(c.hakka_chars), pronunciation: text(c.pronunciation),
      mandarin: text(c.mandarin), chinese_def: text(c.chinese_def), english: text(c.english),
    });
  }
  return { progress, extra, migrated: true };
}

function fromV3(state: StateV3): LoadedProgress {
  const progress = new Map<string, Progress>();
  const extra = new Map<string, V2Card>();
  for (const [key, a] of Object.entries(state.cards || {})) {
    if (Array.isArray(a)) progress.set(key, unpack(a));
  }
  for (const [key, t] of Object.entries(state.extra || {})) {
    if (t) extra.set(key, { hakka_chars: text(t.c), pronunciation: text(t.p), mandarin: text(t.m), chinese_def: text(t.d), english: text(t.e) });
  }
  return { progress, extra, migrated: false };
}

/** Load progress: v3 if present, else migrate from v2 / v1 (OPFS or localStorage). */
export async function loadProgress(): Promise<LoadedProgress> {
  const raw = localStorage.getItem(KEY_V3);
  const v3 = parseV3(raw);
  if (v3) { lastRaw = raw; return fromV3(v3); }

  // v2: the old app preferred the OPFS copy, then localStorage.
  const v2 = (await readOpfsJson<StateV2>(OPFS_V2)) || readLocalJson<StateV2>(KEY_V2);
  if (v2 && v2.cards) return fromV2(v2);

  const v1 = (await readOpfsJson<unknown>(OPFS_V1)) || readLocalJson<unknown>(KEY_V1);
  if (v1 && typeof v1 === 'object' && Object.keys(v1).length) {
    try {
      const raw = localStorage.getItem(KEY_V1);
      if (raw && !localStorage.getItem(KEY_V1_BACKUP)) localStorage.setItem(KEY_V1_BACKUP, raw);
    } catch { /* quota */ }
    return fromV2(v1ToV2(v1));
  }
  return { progress: new Map(), extra: new Map(), migrated: false };
}

/** Parse any supported backup file (v1, v2 or v3) into progress + orphan text. */
export function parseBackup(json: unknown): LoadedProgress | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as { version?: number; cards?: unknown };
  if (obj.version === 3 && obj.cards) return fromV3(obj as StateV3);
  if (obj.version === 2 && obj.cards) return fromV2(obj as StateV2);
  return fromV2(v1ToV2(json));
}

const newerThan = (a: Progress, b: Progress): boolean =>
  (a.lastSeenAt || 0) !== (b.lastSeenAt || 0) ? (a.lastSeenAt || 0) > (b.lastSeenAt || 0) : (a.seenCount || 0) > (b.seenCount || 0);

/**
 * Add a backup to the pool. For a word with progress in both, the one studied most
 * recently wins, so an old backup can't undo newer work. Returns how many words
 * were kept as they are because the progress here is newer.
 */
export function mergeBackup(pool: CardPool, backup: LoadedProgress): number {
  let kept = 0;
  for (const [key, p] of backup.progress) {
    const card = pool.cards.get(key);
    const mine = card || pool.unplaced.get(key);
    if (mine && hasProgress(mine) && !newerThan(p, mine)) {
      if (newerThan(mine, p)) kept++;
      continue;
    }
    if (card) { Object.assign(card, p); continue; }
    const t = backup.extra.get(key);
    if (!t?.hakka_chars || !t.pronunciation) { pool.unplaced.set(key, p); continue; }
    pool.unplaced.delete(key);
    pool.cards.set(key, {
      id: key, hakka_chars: t.hakka_chars, pronunciation: t.pronunciation,
      mandarin: t.mandarin || '', chinese_def: t.chinese_def || '', english: t.english || '',
      sources: [], ...p,
    });
  }
  return kept;
}

// ===== Saving =====
export function snapshot(pool: CardPool): StateV3 {
  const cards: Record<string, Packed> = {};
  const extra: Record<string, ExtraText> = {};
  for (const [key, p] of pool.unplaced) {
    cards[key] = pack(p);
    const t = pool.unplacedText.get(key);
    if (t?.hakka_chars && t.pronunciation) {
      extra[key] = { c: t.hakka_chars, p: t.pronunciation, m: t.mandarin || undefined, d: t.chinese_def || undefined, e: t.english || undefined };
    }
  }
  for (const [key, c] of pool.cards) {
    if (!hasProgress(c)) continue;
    cards[key] = pack(c);
    if (!c.sources.length) {
      extra[key] = { c: c.hakka_chars, p: c.pronunciation, m: c.mandarin || undefined, d: c.chinese_def || undefined, e: c.english || undefined };
    }
  }
  const out: StateV3 = { version: 3, cards };
  if (Object.keys(extra).length) out.extra = extra;
  return out;
}

let getPool: (() => CardPool) | null = null;
let timer: number | undefined;
let dirty = false;
/** The saved text this tab last read or wrote. Anything else in there came from another tab. */
let lastRaw: string | null = null;
let onPulled: (keys: Set<string>) => void = () => {};

function parseV3(raw: string | null): StateV3 | null {
  try {
    const s = raw ? JSON.parse(raw) as StateV3 : null;
    return s && s.version === 3 && s.cards ? s : null;
  } catch { return null; }
}

const isEmpty = (pool: CardPool) => !pool.cards.size && !pool.unplaced.size;

/**
 * Take in what other tabs have saved. A word only they changed (studied, or a rating
 * undone) gets their version; one changed on both sides keeps the latest answer.
 * Costs one string comparison when nothing changed.
 */
function pull(): void {
  if (!getPool) return;
  const pool = getPool();
  const raw = localStorage.getItem(KEY_V3);
  if (raw === lastRaw || isEmpty(pool)) return; // empty: still starting up
  const theirs = parseV3(raw);
  if (!theirs) return; // cleared or unreadable: keep what we have
  const before = parseV3(lastRaw)?.cards || {};
  const same = (a?: Packed, b?: Packed) => JSON.stringify(a) === JSON.stringify(b);
  const changed = new Set<string>();
  for (const key of new Set([...Object.keys(before), ...Object.keys(theirs.cards)])) {
    const their = theirs.cards[key], old = before[key];
    if (same(their, old)) continue;
    const card = pool.cards.get(key);
    const mine = card || pool.unplaced.get(key);
    const packed = mine && hasProgress(mine) ? pack(mine) : undefined;
    if (same(packed, their)) continue;
    if (packed && !same(packed, old) && (!their || !newerThan(unpack(their), unpack(packed)))) continue;
    if (card) Object.assign(card, unpack(their || []));
    else if (their) {
      pool.unplaced.set(key, unpack(their));
      const t = theirs.extra?.[key];
      if (t) pool.unplacedText.set(key, { hakka_chars: text(t.c), pronunciation: text(t.p), mandarin: text(t.m), chinese_def: text(t.d), english: text(t.e) });
    } else pool.unplaced.delete(key);
    changed.add(key);
  }
  lastRaw = raw;
  if (changed.size) onPulled(changed);
}

function writeNow(): void {
  if (!getPool || isEmpty(getPool())) return;
  clearTimeout(timer);
  timer = undefined;
  dirty = false;
  try {
    pull();
    const raw = JSON.stringify(snapshot(getPool()));
    localStorage.setItem(KEY_V3, raw);
    lastRaw = raw;
  } catch { /* quota / private mode */ }
}

/**
 * Wire up saving. Flushes pending writes when the page is hidden (iOS may kill it without warning).
 * `pulled` gets the words whose progress another tab has just changed.
 */
export function initPersistence(poolGetter: () => CardPool, pulled: (keys: Set<string>) => void = () => {}): void {
  getPool = poolGetter;
  onPulled = pulled;
  const flush = () => { if (dirty) writeNow(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else pull(); });
  window.addEventListener('storage', e => { if (e.key === KEY_V3) pull(); }); // another tab saved
  window.addEventListener('pagehide', flush);
}

/** Save soon (debounced). */
export function persistSoon(): void {
  dirty = true;
  clearTimeout(timer);
  timer = window.setTimeout(writeNow, 500);
}

/** Save right away. */
export function persistNow(): void { writeNow(); }

export function progressFieldsOf(c: Progress): Progress { return progressOf(c); }
export type { V2Card };
