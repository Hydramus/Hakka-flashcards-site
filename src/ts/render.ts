// Card markup: tone colouring, diacritics, front/back HTML, optional vocab images.
import { escapeHTML } from './dom';
import { reportsEnabled } from './reportconfig';
import { cardKeyOf } from './storage';
import { tonesForGlyphs } from './tones';
import type { Card } from './types';

// ===== Vocab images =====
// Set to a CDN/hosting URL to serve generated images in production.
// When empty, images are only used on a local dev server (served from public/),
// and the 220 KB image manifest is not fetched at all on the live site.
const IMAGE_BASE_URL = '';
const IS_LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const IMAGES_ENABLED = Boolean(IMAGE_BASE_URL) || IS_LOCAL;
let vocabImageManifest: Record<string, { image?: string }> = {};

export async function loadVocabImageManifest(): Promise<void> {
  if (!IMAGES_ENABLED) return;
  // Hide images that fail to load. Done here rather than with an inline onerror=,
  // which the Content-Security-Policy in _headers blocks. (A CDN in IMAGE_BASE_URL
  // also has to be added to img-src there.)
  document.addEventListener('error', e => {
    const t = e.target;
    if (t instanceof HTMLImageElement && t.classList.contains('vocab-img')) t.hidden = true;
  }, true);
  try {
    const res = await fetch('src/data/vocab-image-manifest.json');
    if (res.ok) vocabImageManifest = await res.json();
  } catch { /* images optional */ }
}

function vocabImageHTML(english: string): string {
  if (!IMAGES_ENABLED) return '';
  const entry = vocabImageManifest[english];
  if (!entry || !entry.image) return '';
  const src = IMAGE_BASE_URL ? `${IMAGE_BASE_URL}/${entry.image}` : `public/${entry.image}`;
  return `<img class="vocab-img" src="${escapeHTML(src)}" alt="${escapeHTML(english)}" decoding="async">`;
}

// ===== Tones =====
// Colours come from CSS classes .t1–.t6 (see style.css), not inline styles.
const TONE_DIACRITICS: Record<string, string> = { '1': '́', '2': '̄', '3': '̌', '4': '̀', '5': '̌', '6': '̀' };
const toneSpan = (t: string, n: string) => `<span class="t${n}">${t}</span>`;

const colorCache = new Map<string, string>();
export function colorizeCharacters(chars: string, pron: string): string {
  const key = chars + '|' + pron;
  const hit = colorCache.get(key);
  if (hit !== undefined) return hit;
  // Array.from splits by code point, so CJK Extension B characters (e.g. 𠊎) stay whole.
  const glyphs = Array.from(chars);
  const tones = tonesForGlyphs(glyphs, pron);
  const out = glyphs.map((g, i) => (tones[i] ? toneSpan(escapeHTML(g), tones[i]) : escapeHTML(g))).join('');
  colorCache.set(key, out);
  return out;
}

const diacriticCache = new Map<string, string>();
export function convertToneNumbersToDiacritics(pron: string): string {
  const hit = diacriticCache.get(pron);
  if (hit !== undefined) return hit;
  const out = escapeHTML(pron).replace(/([A-Za-z]+)([1-6])/g, (_m, syl: string, t: string) => {
    const mark = TONE_DIACRITICS[t] || '';
    const vs = [...syl].map((c, i) => ('aeiouAEIOU'.includes(c) ? i : -1)).filter(i => i >= 0);
    const idx = vs.length >= 2 ? vs[vs.length - 2] : (vs[0] ?? -1);
    if (idx >= 0) syl = syl.slice(0, idx + 1) + mark + syl.slice(idx + 1);
    return toneSpan(syl, t);
  });
  diacriticCache.set(pron, out);
  return out;
}

// ===== Shared bits =====
const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 001.5.9l11.3-7.2a1 1 0 000-1.8L8.5 3.9A1 1 0 007 4.8z"/></svg>';

/** Round play button. `pron` goes in data-pron for list buttons (lists.ts reads it). */
export function playButtonHTML(opts: { id?: string; pron?: string; small?: boolean; big?: boolean; extraClass?: string; label?: string } = {}): string {
  const id = opts.id ? ` id="${opts.id}"` : '';
  const data = opts.pron != null ? ` data-pron="${encodeURIComponent(opts.pron)}"` : '';
  const cls = ['play-btn', opts.small && 'small', opts.big && 'big', opts.extraClass].filter(Boolean).join(' ');
  const label = opts.label || 'Play audio';
  return `<button type="button"${id} class="${cls}"${data} aria-label="${label}" title="${label}">${PLAY_ICON}</button>`;
}

const TONE_INFO = '<button type="button" class="info" data-tip-id="tip-tones" aria-label="How to read the pronunciation">i</button>';

/** Tone legend, used in the tones tip and in Help. */
export function toneTableHTML(): string {
  const examples: Array<[string, string, string]> = [
    ['1', 'sin1', '星'], ['2', 'teu2', '頭'], ['3', 'da3', '打'],
    ['4', 'sia4', '瀉'], ['5', 'ngit5', '日'], ['6', 'ngiet6', '月'],
  ];
  const cells = examples.map(([n, pron, han]) => `
    <div class="t${n}"><span class="tone-num t${n}">${n}</span>
      <span class="tone-eg">${convertToneNumbersToDiacritics(pron)}</span>
      <span lang="zh-Hant">${han}</span></div>`).join('');
  return `
    <p class="tone-intro">The pronunciation is spelled in letters. Each syllable has one of six tones, shown by its colour and accent mark. When typing, write the tone as a number: <em>ngit5 teu2</em>.</p>
    <div class="tone-table">${cells}</div>
    <p class="tone-note">Tones 5 and 6 are short, clipped syllables ending in p, t or k.</p>`;
}

// ===== Card faces =====
function meaningHTML(card: Card): string {
  const rows: string[] = [];
  const long = (s: string) => (s.length > 60 ? ' class="long"' : '');
  if (card.mandarin) rows.push(`<dt>Mandarin</dt><dd lang="zh-Hant">${escapeHTML(card.mandarin)}</dd>`);
  if (card.chinese_def) rows.push(`<dt>中文</dt><dd lang="zh-Hant"${long(card.chinese_def)}>${escapeHTML(card.chinese_def)}</dd>`);
  if (card.english) rows.push(`<dt>English</dt><dd${long(card.english)}>${escapeHTML(card.english)}</dd>`);
  return rows.length ? `<dl class="meaning">${rows.join('')}</dl>` : '';
}

// Phrases and sentences get smaller characters so they don't swamp the card.
function sizeClass(chars: string): string {
  const n = Array.from(chars).length;
  return n > 7 ? ' size-l' : n > 4 ? ' size-m' : '';
}

function headHTML(card: Card, extra = ''): string {
  return `
    <div class="hanzi${sizeClass(card.hakka_chars)}" lang="zh-Hant">${colorizeCharacters(card.hakka_chars, card.pronunciation)}</div>
    <div class="pron-line"><span class="pron">${convertToneNumbersToDiacritics(card.pronunciation)}</span>${TONE_INFO}${extra}</div>`;
}

/** How the front of a card asks: by its writing, writing and sound, or sound alone. */
export type CardPrompt = 'read' | 'both' | 'listen';

/** Front of a card. "both" adds a play button; "listen" shows only a big one, plus `hint`. */
export function frontHTML(card: Card, prompt: CardPrompt = 'read', hint = ''): string {
  if (prompt === 'both') return headHTML(card, playButtonHTML({ extraClass: 'play-front' }));
  if (prompt === 'listen') {
    return `
    <div class="listen-front">
      ${playButtonHTML({ big: true, extraClass: 'play-front', label: 'Play the word' })}
      ${hint ? `<p class="listen-hint">${hint}</p>` : ''}
    </div>`;
  }
  return headHTML(card);
}

/** Just the characters, for typing the pronunciation. No tone colours: they'd give it away. */
export function writingHTML(card: Card): string {
  return `
    <div class="hanzi${sizeClass(card.hakka_chars)}" lang="zh-Hant">${escapeHTML(card.hakka_chars)}</div>
    <p class="listen-hint">How do you say it?</p>`;
}

/** Listen mode for a word without a recording: say so and show the writing instead. */
export function noRecordingHTML(card: Card): string {
  return `<p class="no-recording">No recording for this word yet, so here it is written down.</p>${headHTML(card)}`;
}

export function backHTML(card: Card): string {
  return `
    ${headHTML(card, playButtonHTML({ id: 'play-tts' }))}
    ${vocabImageHTML(card.english)}
    ${meaningHTML(card)}
    ${reportsEnabled ? `<button type="button" class="report-btn" data-report="${escapeHTML(cardKeyOf(card))}">Report a problem with this word</button>` : ''}`;
}
