// Marking typed answers. The word lists hold dictionary entries ("Scale (offish)",
// "I, me", "Broad bean."), so an answer is compared by its words, not its punctuation.

export type AnswerMode = 'eng' | 'mandarin' | 'pron';
/** 'close' = a likely slip: not accepted as is, but worth telling the learner. */
export type Mark = 'right' | 'close' | 'wrong';

const NOTE = /[(（【[]([^)）】\]]*)([)）】\]]|$)/g;
const withoutNotes = (s: string) => s.replace(NOTE, ' ');
const withNotes = (s: string) => s.replace(NOTE, ' $1 ');
const SEPARATOR = /[;；/、，]|,(?!\d)/; // not the comma in 10,000
const MAX_ALTERNATIVE_WORDS = 3; // longer than this, a comma is part of a sentence

function english(s: string): string {
  return s.normalize('NFKC').toLowerCase()
    .replace(/['’‘]/g, '').replace(/(\d),(?=\d)/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(to|a|an|the) (?=.)/, '');
}
const chinese = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Every way of writing `text` that counts, normalised. */
function forms(text: string, norm: (s: string) => string): string[] {
  const out = new Set<string>();
  for (const version of [withoutNotes(text), withNotes(text)]) {
    out.add(norm(version));
    const parts = version.split(SEPARATOR).map(norm).filter(Boolean);
    if (parts.length > 1 && parts.every(p => p.split(' ').length <= MAX_ALTERNATIVE_WORDS)) parts.forEach(p => out.add(p));
  }
  out.delete('');
  return [...out];
}

/** One letter added, missing, changed, or two neighbours swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let x = a.length, y = b.length;
  while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; }
  const da = a.slice(i, x), db = b.slice(i, y);
  return da.length + db.length <= 2 && da.length <= 1 && db.length <= 1
    || da.length === 2 && db.length === 2 && da[0] === db[1] && da[1] === db[0];
}

export function markAnswer(typed: string, expected: string, mode: AnswerMode): Mark {
  if (!typed.trim() || !expected.trim()) return 'wrong';
  if (mode === 'pron') {
    const squash = (s: string) => s.toLowerCase().replace(/[^a-z1-6]/g, '');
    const t = squash(typed), e = squash(expected);
    if (t === e) return 'right';
    return t.replace(/\d/g, '') === e.replace(/\d/g, '') ? 'close' : 'wrong';
  }
  const norm = mode === 'mandarin' ? chinese : english;
  const accepted = forms(expected, norm);
  const given = forms(typed, norm);
  if (given.some(g => accepted.includes(g))) {
    // "sun, banana" isn't right just because one half is.
    const parts = typed.split(SEPARATOR).map(norm).filter(Boolean);
    if (accepted.includes(norm(typed)) || parts.every(p => accepted.includes(p)) || accepted.includes(norm(withoutNotes(typed)))) return 'right';
  }
  const t = norm(typed);
  return mode === 'eng' && accepted.some(a => a.length >= 5 && oneSlip(t, a)) ? 'close' : 'wrong';
}
