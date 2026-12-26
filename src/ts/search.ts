// Dictionary search: matching and ranking. Kept free of the DOM so it can be tested.
import type { Card } from './types';

interface Entry { text: string; english: string; withTones?: string; plain?: string }

/** " ngit5teu2 teu2": the spelling run together from each syllable on, so a search
 * matches from the start of any syllable, with or without spaces. */
function runs(syllables: string[]): string {
  let tail = '', out = '';
  for (let i = syllables.length - 1; i >= 0; i--) { tail = syllables[i] + tail; out += ' ' + tail; }
  return out;
}

const entries = new WeakMap<Card, Entry>();
function entryFor(c: Card): Entry {
  let e = entries.get(c);
  if (!e) {
    const english = c.english.toLowerCase();
    entries.set(c, e = { text: `${c.mandarin} ${c.chinese_def} ${c.hakka_chars} ${c.pronunciation} `.toLowerCase() + english, english });
  }
  return e;
}
function spellingFor(c: Card, e: Entry, toned: boolean): string {
  if (e.withTones === undefined) {
    e.withTones = runs(c.pronunciation.toLowerCase().match(/[a-z]+[1-6]?/g) || []);
    e.plain = e.withTones.replace(/[1-6]/g, '');
  }
  return toned ? e.withTones : e.plain!;
}

/** Prepare the search text ahead of the first letter typed. */
export function warmSearch(cards: Iterable<Card>): void {
  for (const c of cards) spellingFor(c, entryFor(c), false);
}

/** Forget a card's search text (its row gained details from another list). */
export const forgetSearchText = (c: Card): void => { entries.delete(c); };

const isLetter = (ch: string | undefined) => ch !== undefined && ch >= 'a' && ch <= 'z';

/** 0 = the meaning, 1 = a whole word of it, 2 = the start of a word, 3 = elsewhere. */
function englishRank(english: string, q: string): number {
  if (q.length === 1) return english === q ? 0 : english.startsWith(q) ? 2 : 3;
  let best = 3;
  for (let i = english.indexOf(q); i >= 0; i = english.indexOf(q, i + 1)) {
    if (isLetter(english[i - 1])) continue;
    if (isLetter(english[i + q.length])) { best = Math.min(best, 2); continue; }
    const before = english.slice(0, i).trimEnd().slice(-1), after = english.slice(i + q.length).trimStart()[0];
    if ((!before || ';,/'.includes(before)) && (!after || ';,/.(（'.includes(after))) return 0;
    best = 1;
  }
  return best;
}

/** Cards matching `query`, best matches first, otherwise in list order. */
export function searchCards(cards: Card[], query: string): Card[] {
  const q = query.trim().toLowerCase();
  if (!q) return cards;
  // As typed on a phone, or copied as shown (ngǐt tēu): drop accents, spaces and punctuation.
  const spelled = q.normalize('NFD').replace(/[\u0300-\u036f\s.,;–-]/g, '');
  // (One letter is in nearly every word; it isn't worth ranking by spelling.)
  const pron = /^[a-z][a-z1-6]+$/.test(spelled) ? ' ' + spelled : '';
  const toned = /[1-6]/.test(spelled);
  const ranked: Card[][] = [[], [], [], []];
  for (const c of cards) {
    const e = entryFor(c);
    const pronText = pron ? spellingFor(c, e, toned) : '';
    const inPron = pron !== '' && pronText.includes(pron);
    if (!inPron && !e.text.includes(q)) continue;
    let rank = englishRank(e.english, q);
    if (rank && (c.hakka_chars === q || c.mandarin === q)) rank = 0;
    // The whole pronunciation is an exact match; its first syllables are a good one.
    if (rank && inPron) rank = pronText.endsWith(pron) && pronText.lastIndexOf(' ') === pronText.length - pron.length ? 0 : Math.min(rank, pron.length > 4 ? 1 : 2);
    ranked[rank].push(c);
  }
  return ranked[0].concat(ranked[1], ranked[2], ranked[3]);
}
