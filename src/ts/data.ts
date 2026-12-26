// Loading sets: manifest + CSVs, and building the deduplicated card pool.
import type { Card, CardPool, LoadedSet, Row, SetMeta } from './types';
import { cardKeyOf, type LoadedProgress } from './storage';

export const ALL_SET_ID = 'all';

const BUILTIN_SETS_FALLBACK: SetMeta[] = [
  { id: 'core', displayName: 'Core Vocabulary', file: 'Hakka Vocabulary.csv', schema: 'main', isDefault: true },
  { id: 'idiom-2', displayName: '2 Character Idioms (兩字熟語)', file: 'flashcards-兩字熟語.csv', schema: 'idiom' },
  { id: 'idiom-3', displayName: '3 Character Idioms (三字熟語)', file: 'flashcards-三字熟語.csv', schema: 'idiom' },
  { id: 'idiom-4', displayName: '4 Character Idioms (四字熟語)', file: 'flashcards-四字熟語.csv', schema: 'idiom' },
  { id: 'idiom-5', displayName: '5+ Character Phrases (五字以上)', file: 'flashcards-五字以上.csv', schema: 'idiom' },
  { id: 'riddles', displayName: 'Slang & Riddles (歇後語謎語)', file: 'flashcards-歇後語謎語.csv', schema: 'idiom' },
];

// Note: no `cache: 'no-cache'` any more. That forced a revalidation round trip
// for every file on every visit. The host's normal caching (max-age=600 on
// GitHub Pages) now applies, so an edited CSV can take up to ~10 minutes to
// show for a returning visitor.
const DATA_DIR = 'Hakka%20Dictionary/';

export function csvUrl(file: string): string {
  return DATA_DIR + encodeURIComponent(file);
}

export async function loadSetsManifest(): Promise<SetMeta[]> {
  try {
    const res = await fetch(DATA_DIR + 'manifest.json');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.sets) && data.sets.length) return data.sets as SetMeta[];
    }
  } catch { /* fall back */ }
  return BUILTIN_SETS_FALLBACK.slice();
}

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let cur = '';
  let inQ = false;
  let cols: string[] = [];
  const push = () => { cols.push(cur); cur = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\r') continue;
    if (ch === '\n') {
      if (inQ) cur += '\n';
      else { push(); rows.push(cols); cols = []; }
      continue;
    }
    if (ch === '"') { inQ = !inQ; continue; }
    if (ch === ',' && !inQ) { push(); continue; }
    cur += ch;
  }
  if (cur.length || cols.length) { push(); rows.push(cols); }
  return rows;
}

const stripBom = (s: string) => (s && s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

function rowMapper(header: string[]): (r: string[]) => Row {
  const at = (name: string) => header.indexOf(name);
  const idx = {
    mandarin: at('普通中文'),
    hakka_chars: at('客家汉字'),
    pronunciation: at('Hakka Pronunciation'),
    chinese_def: at('Chinese definition') >= 0 ? at('Chinese definition') : at('Chinese Definition'),
    english: at('English Definition'),
  };
  const get = (r: string[], i: number) => (i >= 0 ? r[i] || '' : '');
  return r => ({
    mandarin: get(r, idx.mandarin),
    hakka_chars: get(r, idx.hakka_chars),
    pronunciation: get(r, idx.pronunciation),
    chinese_def: get(r, idx.chinese_def),
    english: get(r, idx.english),
  });
}

async function loadCsvForSet(meta: SetMeta): Promise<Row[]> {
  try {
    const res = await fetch(csvUrl(meta.file));
    if (!res.ok) return [];
    const rows = parseCSV(stripBom(await res.text()));
    if (!rows.length) return [];
    const toRow = rowMapper(rows[0].map(h => (h || '').trim()));
    return rows.slice(1).map(toRow).filter(x => x.hakka_chars && x.pronunciation);
  } catch {
    return [];
  }
}

export function loadAllSets(sets: SetMeta[]): Promise<LoadedSet[]> {
  return Promise.all(sets.map(async meta => ({ meta, rows: await loadCsvForSet(meta) })));
}

let uidCounter = 0;
const uid = () => (++uidCounter).toString(36) + Date.now().toString(36);

export function buildCardPool(loadedSets: LoadedSet[], saved: LoadedProgress): CardPool {
  const cards = new Map<string, Card>();
  const setsIndex = new Map<string, Set<string>>();
  const unplaced: CardPool['unplaced'] = new Map();

  for (const { meta, rows } of loadedSets) {
    const keysForSet = new Set<string>();
    setsIndex.set(meta.file, keysForSet);
    for (const row of rows) {
      const key = cardKeyOf(row);
      let card = cards.get(key);
      if (!card) {
        card = { id: uid(), ...row, sources: [], ...(saved.progress.get(key) || {}) };
        cards.set(key, card);
      } else {
        if (!card.mandarin && row.mandarin) card.mandarin = row.mandarin;
        if (!card.chinese_def && row.chinese_def) card.chinese_def = row.chinese_def;
        if (!card.english && row.english) card.english = row.english;
      }
      if (!card.sources.includes(meta.file)) card.sources.push(meta.file);
      keysForSet.add(key);
    }
  }

  // Cards with progress that are not in any CSV (orphans) still show, using saved text.
  // Without text (e.g. their CSV failed to load) they can't show, but must be kept.
  for (const [key, p] of saved.progress) {
    if (cards.has(key)) continue;
    const t = saved.extra.get(key);
    if (!t || !t.hakka_chars || !t.pronunciation) { unplaced.set(key, p); continue; }
    cards.set(key, {
      id: uid(),
      hakka_chars: t.hakka_chars,
      pronunciation: t.pronunciation,
      mandarin: t.mandarin || '',
      chinese_def: t.chinese_def || '',
      english: t.english || '',
      sources: [],
      ...p,
    });
  }

  return { cards, setsIndex, unplaced };
}
