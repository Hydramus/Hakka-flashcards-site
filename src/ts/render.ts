// Card markup: tone colouring, diacritics, front/back HTML, optional vocab images.
import { escapeHTML } from './dom';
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
  return `<img class="vocab-img" src="${escapeHTML(src)}" alt="${escapeHTML(english)}" decoding="async" onerror="this.style.display='none'">`;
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
  const tones = pron.match(/[1-6]/g) || [];
  // Array.from splits by code point, so CJK Extension B characters (e.g. 𠊎) stay whole.
  const glyphs = Array.from(chars);
  let out = '';
  for (let i = 0; i < glyphs.length; i++) {
    out += toneSpan(escapeHTML(glyphs[i]), (tones.length ? tones[i % tones.length] : '') || '2');
  }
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

// ===== Card faces =====
function chineseLineHTML(card: Card): string {
  if (card.mandarin) return `<div style="font-size:24px;margin:6px 0"><strong>普通中文:</strong> ${escapeHTML(card.mandarin)}</div>`;
  if (card.chinese_def) return `<div style="font-size:18px;margin:6px 0;line-height:1.4"><strong>中文釋義:</strong> ${escapeHTML(card.chinese_def)}</div>`;
  return '';
}

export function frontHTML(card: Card): string {
  return `
    <div class="char">${colorizeCharacters(card.hakka_chars, card.pronunciation)}</div>
    <div class="label">Hakka Pronunciation:</div>
    <div class="pron">${convertToneNumbersToDiacritics(card.pronunciation)}</div>`;
}

export function backHTML(card: Card): string {
  return `
    <div class="char">${colorizeCharacters(card.hakka_chars, card.pronunciation)}</div>
    <div class="label">Hakka Pronunciation:</div>
    <div class="pron">${convertToneNumbersToDiacritics(card.pronunciation)}</div>
    ${vocabImageHTML(card.english)}
    ${chineseLineHTML(card)}
    <div style="font-size:24px;margin:6px 0"><strong>Eng:</strong> ${escapeHTML(card.english || '')}</div>
    <div style="text-align:center;margin-top:6px">
      <button id="play-tts" class="btn play-tts-btn" title="Play audio (Space)">▶</button>
      <div class="play-tts-hint"><kbd>Space</kbd> to replay</div>
    </div>`;
}
