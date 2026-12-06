// Study modes: flashcards, multiple choice, typing.
import { $, $c } from './dom';
import { backHTML, frontHTML } from './render';
import { playTTS, prefetchTTS } from './audio';
import { sample, schedule, shuffle, updateCardStats } from './srs';
import { persistSoon } from './storage';
import {
  activeSetSchema, app, buildQueue, bumpStreak, currentFlashCard, currentSetCards, prefetchUpcoming,
} from './state';
import type { Card, Rating } from './types';

const FLASH_BUTTONS = ['btn-show', 'btn-again', 'btn-hard', 'btn-good', 'btn-easy', 'flash-next'];
const RATE_BUTTONS = ['btn-again', 'btn-hard', 'btn-good', 'btn-easy'];
const display = (id: string, value: string) => { const el = $c(id); if (el) el.style.display = value; };

// ===== Flashcards =====
export function showEmptyFlashState(empty: boolean): void {
  const emptyEl = $c('flash-empty');
  if (!emptyEl) return;
  emptyEl.hidden = !empty;
  if (empty) {
    FLASH_BUTTONS.forEach(id => display(id, 'none'));
    $c('flash-front').textContent = '';
    display('flash-back', 'none');
  }
}

/** Wire the reveal's ▶ button and play once. */
function revealAudio(card: Card): void {
  const pb = $('play-tts');
  if (pb) pb.onclick = () => playTTS(card.pronunciation);
  playTTS(card.pronunciation);
}

export function showFlash(): void {
  const card = currentFlashCard();
  if (!card) { showEmptyFlashState(true); return; }
  showEmptyFlashState(false);
  const front = $c('flash-front');
  front.classList.remove('card-revealed');
  front.innerHTML = frontHTML(card);
  display('flash-back', 'none');
  display('btn-show', 'inline-block');
  const next = $c('flash-next');
  next.style.display = 'none';
  next.innerHTML = 'Skip <kbd>S</kbd>';
  next.onclick = skipFlash;
  RATE_BUTTONS.forEach(id => display(id, 'none'));
  $c('queue-info').textContent = `Card ${(app.index ?? 0) + 1} of ${app.queue.length} due`;
  prefetchUpcoming();
}

export function revealFlash(): void {
  const card = currentFlashCard();
  if (!card) return;
  const front = $c('flash-front');
  front.innerHTML = backHTML(card);
  front.classList.add('card-revealed');
  revealAudio(card);
  display('flash-back', 'none');
  display('btn-show', 'none');
  display('flash-next', 'inline-block');
  RATE_BUTTONS.forEach(id => display(id, 'inline-block'));
}

function rateFlash(rating: Rating): void {
  const card = currentFlashCard();
  if (!card) return;
  schedule(card, rating);
  updateCardStats(card, rating !== 'Again');
  if (rating !== 'Again') bumpStreak();
  persistSoon();
  buildQueue();
  showFlash();
}

function skipFlash(): void {
  if (app.index == null) return;
  app.queue.splice(app.index, 1);
  app.index = app.queue.length ? Math.min(app.index, app.queue.length - 1) : null;
  showFlash();
}

function initFlash(): void {
  $c('btn-show').onclick = revealFlash;
  $c('btn-again').onclick = () => rateFlash('Again');
  $c('btn-hard').onclick = () => rateFlash('Hard');
  $c('btn-good').onclick = () => rateFlash('Good');
  $c('btn-easy').onclick = () => rateFlash('Easy');

  document.addEventListener('keydown', e => {
    if ($c('panel-flash')?.getAttribute('aria-hidden') !== 'false' || app.index == null) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if ($c('btn-show').style.display !== 'none') revealFlash();
      else { const card = currentFlashCard(); if (card) playTTS(card.pronunciation); }
      return;
    }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); skipFlash(); return; }
    if ($c('btn-again').style.display === 'none') return;
    const map: Record<string, Rating> = { '1': 'Again', '2': 'Hard', '3': 'Good', '4': 'Easy' };
    if (map[e.key]) { e.preventDefault(); rateFlash(map[e.key]); }
  });
}

// ===== Multiple choice =====
const PRACTICE_NOTE = '<span style="color:var(--muted)">All due cards reviewed — practising from the full set.</span>';

function pickCard(cards: Card[]): { card: Card; hasDue: boolean } {
  const hasDue = app.queue.length > 0;
  const card = (hasDue && currentFlashCard()) || cards[Math.floor(Math.random() * cards.length)];
  return { card, hasDue };
}

export function nextMC(): void {
  const cards = currentSetCards();
  const q = $c('mc-question'), box = $c('mc-options'), fb = $c('mc-feedback'), btnNext = $c('mc-next');
  if (!cards.length) {
    q.textContent = 'No cards in this set';
    box.innerHTML = ''; fb.innerHTML = ''; btnNext.style.display = 'none';
    return;
  }
  const { card: correct, hasDue } = pickCard(cards);
  q.innerHTML = frontHTML(correct);
  prefetchTTS([correct.pronunciation]);
  const options = shuffle([correct, ...sample(cards, 3, correct)]);
  box.innerHTML = '';
  fb.innerHTML = hasDue ? '' : PRACTICE_NOTE;
  btnNext.style.display = 'none';
  box.style.display = 'flex';

  let locked = false;
  for (const opt of options) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = opt.english || opt.mandarin || opt.chinese_def || opt.hakka_chars;
    b.onclick = () => {
      if (locked) return;
      locked = true;
      const ok = opt === correct;
      b.style.borderColor = ok ? '#16a34a' : '#ef4444';
      q.innerHTML = `<div class="result-tag ${ok ? 'correct' : 'incorrect'}" aria-live="polite">${ok ? 'Correct' : 'Incorrect'}</div>` + backHTML(correct);
      revealAudio(correct);
      box.querySelectorAll('button').forEach(x => { (x as HTMLButtonElement).disabled = true; });
      box.style.display = 'none';
      schedule(correct, ok ? 'Good' : 'Again');
      updateCardStats(correct, ok);
      if (ok) bumpStreak();
      buildQueue();
      persistSoon();
      btnNext.style.display = 'inline-block';
    };
    box.appendChild(b);
  }
  btnNext.onclick = nextMC;
}

// ===== Typing =====
type TypingMode = 'eng' | 'mandarin' | 'pron';
let typingMode: TypingMode = 'eng';

const placeholderFor = (mode: TypingMode) =>
  mode === 'eng' ? 'Type English and press Enter'
    : mode === 'mandarin' ? '輸入普通中文...' : 'Use Hakka pinyim number tone. e.g. lui4 zui4 ';

function applyTypingMode(mode: TypingMode): void {
  typingMode = mode;
  try { localStorage.setItem('typingMode', mode); } catch { /* ignore */ }
  const inp = $<HTMLInputElement>('typing-input');
  if (inp) inp.placeholder = placeholderFor(mode);
}

export function syncTypingModeOptions(): void {
  const sel = $<HTMLSelectElement>('typing-mode');
  const opt = sel?.querySelector<HTMLOptionElement>('option[value="mandarin"]');
  if (!sel || !opt) return;
  const idiom = activeSetSchema() === 'idiom';
  opt.hidden = idiom;
  opt.disabled = idiom;
  if (idiom && sel.value === 'mandarin') { sel.value = 'eng'; applyTypingMode('eng'); }
}

export function nextTyping(): void {
  const qEl = $('typing-question'), inp = $<HTMLInputElement>('typing-input');
  const fb = $('typing-feedback'), nxt = $('typing-next');
  if (!qEl || !inp || !fb || !nxt) return;
  const cards = currentSetCards();
  if (!cards.length) {
    qEl.textContent = 'No cards in this set';
    inp.value = ''; fb.textContent = ''; nxt.style.display = 'none';
    return;
  }
  let { card, hasDue } = pickCard(cards);
  // "Mandarin" mode on a card without Mandarin (only in All / mixed sets): pick another.
  for (let guard = 0; typingMode === 'mandarin' && !card.mandarin && guard < 50; guard++) {
    card = cards[Math.floor(Math.random() * cards.length)];
  }

  qEl.innerHTML = frontHTML(card);
  prefetchTTS([card.pronunciation]);
  fb.innerHTML = hasDue ? '' : PRACTICE_NOTE;
  nxt.style.display = 'none';
  inp.disabled = false;
  inp.value = '';
  setTimeout(() => inp.focus(), 0);

  const expected = typingMode === 'eng' ? card.english : typingMode === 'mandarin' ? card.mandarin : card.pronunciation;
  inp.onkeydown = e => {
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    const ok = inp.value.trim().toLowerCase() === String(expected || '').toLowerCase();
    updateCardStats(card, ok);
    qEl.innerHTML = `<div class="result-tag ${ok ? 'correct' : 'incorrect'}" aria-live="polite">${ok ? 'Correct' : 'Incorrect'}</div>` + backHTML(card);
    revealAudio(card);
    inp.disabled = true;
    nxt.style.display = 'inline-block';
    schedule(card, ok ? 'Good' : 'Again');
    if (ok) bumpStreak();
    buildQueue();
    persistSoon();
  };
  nxt.onclick = () => { inp.disabled = false; nextTyping(); };
}

function initTyping(): void {
  const sel = $<HTMLSelectElement>('typing-mode');
  if (!sel) return;
  sel.onchange = () => applyTypingMode(sel.value as TypingMode);
  const saved = localStorage.getItem('typingMode') as TypingMode | null;
  if (saved) { typingMode = saved; sel.value = saved; }
}

export function initStudy(): void {
  initFlash();
  initTyping();
}
