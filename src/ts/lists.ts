// Vocabulary and Reviewing lists.
//
// The old code rendered every matching card at once (~2,900 cards ≈ 50k DOM
// nodes, ~7 s on a throttled phone profile) and re-rendered the whole list on
// every window `resize`, which iOS fires whenever the toolbar collapses while
// scrolling. Now:
//  - rows are appended in pages of PAGE_SIZE as you scroll (IntersectionObserver);
//  - the list re-renders only when the layout actually switches between the
//    mobile and desktop breakpoints (matchMedia change), not on every resize;
//  - static vocab markup is memoised per card.
import { $, escapeHTML, isMobile, isMobileQuery } from './dom';
import { colorizeCharacters, convertToneNumbersToDiacritics } from './render';
import { playTTS } from './audio';
import { now, timeUntil } from './srs';
import { app, currentSetCards, setDisplayName, summarizeStats } from './state';
import type { Card } from './types';

const PAGE_SIZE = 60;
const observers = new WeakMap<HTMLElement, IntersectionObserver>();

interface PagedOptions {
  items: Card[];
  mobileItem: (c: Card) => string;
  tableHead: string;
  tableRow: (c: Card) => string;
}

function renderPaged(container: HTMLElement, opts: PagedOptions): void {
  observers.get(container)?.disconnect();
  const mobile = isMobile();
  container.innerHTML = mobile
    ? '<div class="mobile-card-list"></div><div class="list-more small"></div>'
    : `<table><thead><tr>${opts.tableHead}</tr></thead><tbody></tbody></table><div class="list-more small"></div>`;
  const target = container.querySelector<HTMLElement>(mobile ? '.mobile-card-list' : 'tbody')!;
  const more = container.querySelector<HTMLElement>('.list-more')!;
  const make = mobile ? opts.mobileItem : opts.tableRow;
  let shown = 0;

  const appendPage = () => {
    const slice = opts.items.slice(shown, shown + PAGE_SIZE);
    target.insertAdjacentHTML('beforeend', slice.map(make).join(''));
    shown += slice.length;
    const left = opts.items.length - shown;
    more.textContent = left > 0 ? `Showing ${shown} of ${opts.items.length}…` : '';
    if (left <= 0) observers.get(container)?.disconnect();
  };

  appendPage();
  if (shown < opts.items.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      appendPage();
      // Re-observe so we get called again if the sentinel is still in range
      // (the observer only fires on changes).
      if (shown < opts.items.length) { io.unobserve(more); io.observe(more); }
    }, { rootMargin: '800px 0px' });
    io.observe(more);
    observers.set(container, io);
  } else if (shown < opts.items.length) {
    // Very old browsers: render the rest in one go.
    while (shown < opts.items.length) appendPage();
  }
}

const playButton = (c: Card, extraClass = '') =>
  `<button class="btn play${extraClass}" data-pron="${encodeURIComponent(c.pronunciation || '')}" title="Play audio">▶</button>`;

function translationsHTML(c: Card): string {
  return `
        <div class="translations">
          ${c.mandarin ? `<div class="mandarin"><strong>普通中文:</strong> ${escapeHTML(c.mandarin)}</div>` : ''}
          ${c.chinese_def ? `<div class="mandarin"><strong>中文釋義:</strong> ${escapeHTML(c.chinese_def)}</div>` : ''}
          <div class="english"><strong>English:</strong> ${escapeHTML(c.english || '')}</div>
        </div>`;
}

function badgesHTML(c: Card): string {
  return c.sources.map(file => {
    const label = escapeHTML(setDisplayName(file));
    return `<span class="badge-pill" title="${label}">${label}</span>`;
  }).join('');
}

function pronCell(c: Card): string {
  return `<div class="rev-pron">${convertToneNumbersToDiacritics(c.pronunciation)} ${playButton(c)}</div>`;
}

// ===== Vocabulary (always the full pool) =====
function vocabMobile(c: Card): string {
  const memo = (c._html ||= {});
  return memo.vocab ||= `
      <div class="mobile-vocab-card">
        <div class="char-row">
          <div class="hakka-chars">${colorizeCharacters(c.hakka_chars, c.pronunciation)}</div>
          ${playButton(c, ' play-btn')}
        </div>
        <div class="pronunciation">${convertToneNumbersToDiacritics(c.pronunciation)}</div>
        ${translationsHTML(c)}
        <div style="margin-top:8px">${badgesHTML(c)}</div>
      </div>`;
}

function vocabRow(c: Card): string {
  const memo = (c._html ||= {});
  return memo.vocabRow ||= `
        <tr>
          <td>${escapeHTML(c.mandarin || c.chinese_def || '')}</td>
          <td><div class="rev-hakka">${colorizeCharacters(c.hakka_chars, c.pronunciation)}</div></td>
          <td>${pronCell(c)}</td>
          <td>${escapeHTML(c.english || '')}</td>
          <td>${badgesHTML(c)}</td>
        </tr>`;
}

// Lower-cased search text per card, built once.
const searchText = new WeakMap<Card, string>();
function haystack(c: Card): string {
  let s = searchText.get(c);
  if (s === undefined) {
    s = `${c.mandarin} ${c.chinese_def} ${c.hakka_chars} ${c.pronunciation} ${c.english}`.toLowerCase();
    searchText.set(c, s);
  }
  return s;
}

export function renderVocab(): void {
  const box = $('vocab-list');
  if (!box) return;
  const all = Array.from(app.pool.cards.values());
  if (!all.length) { box.innerHTML = '<div class="small">No vocabulary loaded.</div>'; return; }
  const q = ($<HTMLInputElement>('vocab-search')?.value || '').trim().toLowerCase();
  const list = q ? all.filter(c => haystack(c).includes(q)) : all;
  if (!list.length) { box.innerHTML = '<div class="small">No matches</div>'; return; }
  renderPaged(box, {
    items: list,
    mobileItem: vocabMobile,
    tableHead: '<th>普通中文 / 中文釋義</th><th>客家汉字</th><th>Hakka Pronunciation</th><th>English Definition</th><th>Sets</th>',
    tableRow: vocabRow,
  });
}

// ===== Reviewing =====
function reviewMobile(c: Card): string {
  return `
      <div class="mobile-review-card">
        <div class="char-row">
          <div class="hakka-chars">${colorizeCharacters(c.hakka_chars, c.pronunciation)}</div>
          ${playButton(c, ' play-btn')}
        </div>
        <div class="pronunciation">${convertToneNumbersToDiacritics(c.pronunciation)}</div>
        ${translationsHTML(c)}
        <div class="stats-row">
          <div class="accuracy">${c.correctCount || 0} ✓ / ${c.incorrectCount || 0} ✗</div>
          <div class="due-info">${timeUntil(c.due)}</div>
        </div>
      </div>`;
}

function reviewRow(c: Card): string {
  return `
        <tr>
          <td>${escapeHTML(c.mandarin || c.chinese_def || '')}</td>
          <td><div class="rev-hakka">${colorizeCharacters(c.hakka_chars, c.pronunciation)}</div></td>
          <td>${pronCell(c)}</td>
          <td>${escapeHTML(c.english || '')}</td>
          <td class="rev-acc">${c.correctCount || 0}&nbsp;✓&nbsp;/&nbsp;${c.incorrectCount || 0}&nbsp;✗</td>
          <td class="rev-due">${timeUntil(c.due)}</td>
        </tr>`;
}

export function renderReview(): void {
  const list = $('rev-list');
  if (!list) return;
  const t = now();
  const due: Card[] = [], learned: Card[] = [], mistakes: Card[] = [];
  for (const c of currentSetCards()) {
    if ((c.reps || 0) > 0) {
      learned.push(c);
      if ((c.due || 0) <= t) due.push(c);
    }
    if ((c.incorrectCount || 0) > 0) mistakes.push(c);
  }
  $('rev-due-count')!.textContent = String(due.length);
  $('rev-learned-count')!.textContent = String(learned.length);
  $('rev-mistake-count')!.textContent = String(mistakes.length);

  const filter = $<HTMLSelectElement>('rev-filter')!.value;
  const rows = (filter === 'due' ? due : filter === 'learned' ? learned : mistakes).slice().sort((a, b) =>
    filter === 'due' ? (a.due || 0) - (b.due || 0) : (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
  if (!rows.length) { list.innerHTML = '<div class="small">Nothing here yet.</div>'; return; }
  renderPaged(list, {
    items: rows,
    mobileItem: reviewMobile,
    tableHead: '<th>普通中文 / 中文釋義</th><th>客家汉字</th><th>Hakka Pronunciation</th><th>English Definition</th><th class="rev-acc">✓ / ✗</th><th class="rev-due">Due in</th>',
    tableRow: reviewRow,
  });
}

// ===== Wiring =====
export function initLists(): void {
  const onPlayClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button.play');
    if (!btn) return;
    const raw = decodeURIComponent(btn.getAttribute('data-pron') || '');
    if (raw) playTTS(raw);
  };
  $('vocab-list')?.addEventListener('click', onPlayClick);
  $('rev-list')?.addEventListener('click', onPlayClick);

  let searchTimer: number | undefined;
  $('vocab-search')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(renderVocab, 150);
  });
  $('rev-filter')?.addEventListener('change', renderReview);

  // Re-render only when crossing the mobile/desktop breakpoint.
  const onBreakpoint = () => {
    const active = document.querySelector('.tabpanel[aria-hidden="false"]');
    if (active?.id === 'panel-stats') renderVocab();
    else if (active?.id === 'panel-review') renderReview();
  };
  if (typeof isMobileQuery.addEventListener === 'function') isMobileQuery.addEventListener('change', onBreakpoint);
  else isMobileQuery.addListener(onBreakpoint); // Safari < 14
}

export function showStatsPanel(): void {
  summarizeStats();
  renderVocab();
}
