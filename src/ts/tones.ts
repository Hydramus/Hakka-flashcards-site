// Which tone each written character carries.

/** Characters that stand for a syllable (not punctuation, spaces or symbols). */
const isSyllable = (g: string) => /[\p{L}\p{N}]/u.test(g);
const OPEN = '（([【', CLOSE = '）)]】';

/**
 * One entry per glyph: '1'–'6', or '' for no colour (punctuation, toneless
 * syllables like 唔 "m", or notes in brackets). If the spelling and the characters
 * can't be lined up, nothing is coloured: no colour is better than a wrong one.
 */
export function tonesForGlyphs(glyphs: string[], pron: string): string[] {
  const tones = (pron.match(/[A-Za-z]+[1-6]?/g) || []).map(s => /[1-6]$/.test(s) ? s.slice(-1) : '');
  const all: number[] = [];
  const outside: number[] = []; // skipping notes in brackets, e.g. 雞籠【可移動】
  let depth = 0;
  glyphs.forEach((g, i) => {
    if (OPEN.includes(g)) depth++;
    else if (CLOSE.includes(g)) depth = Math.max(0, depth - 1);
    else if (isSyllable(g)) { all.push(i); if (!depth) outside.push(i); }
  });
  const spoken = all.length === tones.length ? all : outside.length === tones.length ? outside : [];
  const out = glyphs.map(() => '');
  spoken.forEach((glyph, n) => { out[glyph] = tones[n]; });
  return out;
}
