// Progress from several tabs and from backups: whose version of a word is kept.
import { test, expect } from '@playwright/test';
import type { CardPool } from '../../src/ts/types';

// Stand-ins for the browser: storage.ts only needs these.
const store = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
g.document = { addEventListener() {}, visibilityState: 'visible' };
const listeners: Record<string, (e: unknown) => void> = {};
g.window = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; }, setTimeout };

const KEY = 'srs_cards_v3';
const row = (seen: number, last: number) => [last + 100, 1, 2.5, 1, 1, last, seen, seen, 0, 1];
const save = (cards: Record<string, unknown>) => { store.set(KEY, JSON.stringify({ version: 3, cards })); };
const savedSeen = () => Object.fromEntries(Object.entries(JSON.parse(store.get(KEY)!).cards as Record<string, number[]>).map(([k, a]) => [k, a[6]]));

/** Start "this tab" from what's saved. Words wait in `unplaced`, as before their list has loaded. */
async function openTab(cards: Record<string, unknown>) {
  save(cards);
  const s = await import('../../src/ts/storage');
  const loaded = await s.loadProgress();
  const pool: CardPool = { cards: new Map(), setsIndex: new Map(), unplaced: loaded.progress, unplacedText: new Map() };
  const pulled: string[][] = [];
  s.initPersistence(() => pool, keys => pulled.push([...keys].sort()));
  return { s, pool, pulled };
}

test('saving merges what another tab saved: added, changed and undone words', async () => {
  const { s, pool, pulled } = await openTab({ a: row(1, 10), b: row(1, 10), c: row(1, 10), d: row(1, 10), e: row(1, 10) });
  Object.assign(pool.unplaced.get('b')!, { seenCount: 2, lastSeenAt: 20 }); // studied here
  Object.assign(pool.unplaced.get('d')!, { seenCount: 2, lastSeenAt: 20 }); // both, there later
  Object.assign(pool.unplaced.get('e')!, { seenCount: 2, lastSeenAt: 40 }); // both, here later
  save({ a: row(5, 30), b: row(1, 10), d: row(7, 30), e: row(7, 30), f: row(1, 30) }); // c undone there, f new
  s.persistNow();
  expect(savedSeen()).toEqual({ a: 5, b: 2, d: 7, e: 2, f: 1 });
  expect(pulled).toEqual([['a', 'c', 'd', 'f']]);
});

test('an undo here is not brought back by another tab', async () => {
  const { s, pool } = await openTab({ a: row(1, 10), b: row(1, 10) });
  pool.unplaced.delete('a');
  save({ a: row(1, 10), b: row(2, 20) });
  s.persistNow();
  expect(savedSeen()).toEqual({ b: 2 });
});

test('another tab saving is picked up straight away; cleared or broken data is ignored', async () => {
  const { s, pool } = await openTab({ a: row(1, 10) });
  save({ a: row(2, 20) });
  listeners.storage({ key: KEY });
  expect(pool.unplaced.get('a')!.seenCount).toBe(2);
  for (const bad of [null, '{oops', '{"version":3}']) {
    if (bad === null) store.delete(KEY); else store.set(KEY, bad);
    s.persistNow();
    expect(savedSeen()).toEqual({ a: 2 });
  }
});

test('nothing is saved before the progress is in place', async () => {
  const { s, pool } = await openTab({ a: row(1, 10) });
  pool.unplaced.clear();
  s.persistNow();
  expect(savedSeen()).toEqual({ a: 1 });
});

test('backups in every format keep only real numbers and text', async () => {
  const { parseBackup } = await import('../../src/ts/storage');
  const evil = '<img src=x>';
  const v3 = parseBackup({ version: 3, cards: { a: [1, evil, null, -5, {}, 1, 3, [evil], evil, 1], b: evil }, extra: { a: { c: evil, p: 7 }, z: null } })!;
  expect(v3.progress.get('a')).toEqual({ due: 1, lastSeenAt: 1, seenCount: 3, studied: true });
  expect(v3.progress.has('b')).toBe(false);
  expect(v3.extra.get('a')).toEqual({ hakka_chars: evil }); // text is escaped when shown
  const v2 = parseBackup({ version: 2, cards: { a: { hakka_chars: 'x', pronunciation: 'y', seenCount: 2, incorrectCount: evil } } })!;
  expect(v2.progress.get('a')).toEqual({ seenCount: 2, studied: false });
  const v1 = parseBackup({ deck: { cards: [{ back: JSON.stringify({ hakka_chars: 'x', pronunciation: 'y' }), seenCount: 2, correctCount: evil }] } })!;
  expect(v1.progress.get('x|y')).toEqual({ seenCount: 2, studied: false });
});
