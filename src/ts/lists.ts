// Dictionary and My progress lists.
//
// The old code rendered every matching card at once (~2,900 cards ≈ 50k DOM
// nodes, ~7 s on a throttled phone profile) and re-rendered the whole list on
// every window `resize`, which iOS fires whenever the toolbar collapses while
// scrolling. Now:
//  - rows are appended in pages of PAGE_SIZE as you scroll (IntersectionObserver);
//  - one markup serves phone and desktop (CSS grid lays it out), so nothing
//    re-renders on resize;
//  - static dictionary markup is memoised per card.
import { $, escapeHTML } from './dom';
import { colorizeCharacters, convertToneNumbersToDiacritics, playButtonHTML } from './render';
import { playTTS } from './audio';
import { now, timeUntil } from './srs';
import { app, currentSetCards, setDisplayName, summarizeStats } from './state';
import { renderWeek } from './progress';
import type { Card } from './types';

const PAGE_SIZE = 60;
const observers = new WeakMap<HTMLElement, IntersectionObserver>();

interface PagedOptions {
  items: Card[];
  row: (c: Card) => string;
}

function renderPaged(container: HTMLElement, opts: PagedOptions): void {
  observers.get(container)?.disconnect();
  container.innerHTML = '<div class="list-more"></div>';
  const more = container.querySelector<HTMLElement>('.list-more')!;
  const make = opts.row;
  let shown = 0;

  const appendPage = () => {
    const slice = opts.items.slice(shown, shown + PAGE_SIZE);
    more.insertAdjacentHTML('beforebegin', slice.map(make).join(''));
    shown += slice.length;
    const left = opts.items.length - shown;
    more.textContent = left > 0 ? `Showing ${shown.toLocaleString()} of ${opts.items.length.toLocaleString()}…` : '';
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

function headHTML(c: Card): string {
  return `
      <div class="word-han" lang="zh-Hant">${colorizeCharacters(c.hakka_chars, c.pronunciation)}</div>
      <div class="word-pron">${convertToneNumbersToDiacritics(c.pronunciation)}</div>
      <div class="word-play">${playButtonHTML({ pron: c.pronunciation || '', small: true })}</div>
      <div class="word-meaning">
        ${c.mandarin ? `<span class="zh" lang="zh-Hant">${escapeHTML(c.mandarin)}</span>` : ''}
        ${c.chinese_def ? `<span class="zh" lang="zh-Hant">${escapeHTML(c.chinese_def)}</span>` : ''}
        ${c.english ? `<span>${escapeHTML(c.english)}</span>` : ''}
      </div>`;
}

function badgesHTML(c: Card): string {
  return c.sources.map(file => `<span class="badge">${escapeHTML(setDisplayName(file))}</span>`).join('');
}

// ===== Dictionary (always the full pool) =====
function vocabRow(c: Card): string {
  const memo = (c._html ||= {});
  return memo.vocab ||= `<div class="word">${headHTML(c)}<div class="word-meta">${badgesHTML(c)}</div></div>`;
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
  if (!all.length) { box.innerHTML = '<div class="list-empty">Loading words…</div>'; return; }
  const q = ($<HTMLInputElement>('vocab-search')?.value || '').trim().toLowerCase();
  const list = q ? all.filter(c => haystack(c).includes(q)) : all;
  if (!list.length) {
    box.innerHTML = `<div class="list-empty">No words match “${escapeHTML(q)}”. Try English, the characters, or the pronunciation without tone numbers.</div>`;
    return;
  }
  renderPaged(box, { items: list, row: vocabRow });
}

// ===== My progress =====
type ReviewFilter = 'due' | 'learned' | 'mistakes';
let reviewFilter: ReviewFilter = 'due';

const EMPTY_REVIEW: Record<ReviewFilter, string> = {
  due: 'Nothing to review right now. Words you\'ve studied come back here when they\'re due.',
  learned: 'No learned words yet. Start with Flashcards, and words you know will show up here.',
  mistakes: 'No mistakes so far. Nice work!',
};

function reviewRow(c: Card): string {
  return `<div class="word">${headHTML(c)}
      <div class="word-meta">
        <span class="word-score"><span class="ok">${c.correctCount || 0} right</span> · <span class="bad">${c.incorrectCount || 0} wrong</span></span>
        <span>·</span><span>${timeUntil(c.due)}</span>
      </div></div>`;
}

export function renderReview(): void {
  renderWeek();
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
  $('rev-due-count')!.textContent = due.length.toLocaleString();
  $('rev-learned-count')!.textContent = learned.length.toLocaleString();
  $('rev-mistake-count')!.textContent = mistakes.length.toLocaleString();

  const filter = reviewFilter;
  const rows = (filter === 'due' ? due : filter === 'learned' ? learned : mistakes).slice().sort((a, b) =>
    filter === 'due' ? (a.due || 0) - (b.due || 0) : (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
  if (!rows.length) { list.innerHTML = `<div class="list-empty">${EMPTY_REVIEW[filter]}</div>`; return; }
  renderPaged(list, { items: rows, row: reviewRow });
}

// ===== Wiring =====
export function initLists(): void {
  const onPlayClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button.play-btn');
    if (!btn) return;
    const raw = decodeURIComponent(btn.getAttribute('data-pron') || '');
    if (raw) playTTS(raw, btn);
  };
  $('vocab-list')?.addEventListener('click', onPlayClick);
  $('rev-list')?.addEventListener('click', onPlayClick);

  let searchTimer: number | undefined;
  $('vocab-search')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(renderVocab, 150);
  });

  const chips = Array.from(document.querySelectorAll<HTMLElement>('.filter-chips [data-filter]'));
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      reviewFilter = chip.dataset.filter as ReviewFilter;
      chips.forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
      renderReview();
    });
  }
}

export function showStatsPanel(): void {
  summarizeStats();
  renderVocab();
}
