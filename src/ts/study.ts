// Study modes: flashcards, multiple choice, typing.
import { $, $c } from './dom';
import { backHTML, frontHTML, noRecordingHTML, type CardPrompt } from './render';
import { hasClip, playTTS, prefetchTTS } from './audio';
import { DAY, sample, schedule, shuffle, updateCardStats } from './srs';
import { persistSoon } from './storage';
import { recordAnswer } from './activity';
import {
  activeSetSchema, app, buildQueue, bumpStreak, currentFlashCard, currentSetCards, prefetchUpcoming,
} from './state';
import type { Card, Rating } from './types';

const FLASH_CONTROLS = ['btn-show', 'rate-row', 'flash-next'];
const show = (id: string, visible: boolean) => { const el = $c(id); if (el) el.hidden = !visible; };
const isShown = (id: string) => !$c(id)?.hidden;

// Rating buttons: what each means in plain words, and when the word comes back.
const RATINGS: Array<{ id: string; rating: Rating; name: string; key: string }> = [
  { id: 'btn-again', rating: 'Again', name: 'Forgot', key: '1' },
  { id: 'btn-hard', rating: 'Hard', name: 'Hard', key: '2' },
  { id: 'btn-good', rating: 'Good', name: 'Good', key: '3' },
  { id: 'btn-easy', rating: 'Easy', name: 'Easy', key: '4' },
];

function intervalLabel(days: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (days < 1 / 24) return plural(Math.max(1, Math.round(days * 1440)), 'min');
  if (days < 1) return plural(Math.round(days * 24), 'hour');
  if (days < 30) return plural(Math.round(days), 'day');
  if (days < 365) return plural(Math.round(days / 30), 'month');
  return plural(Math.round(days / 365), 'year');
}

/** Label each rating button with when you'd see the card again (dry run on a copy). */
function labelRatings(card: Card): void {
  for (const r of RATINGS) {
    const trial: Card = { ...card };
    schedule(trial, r.rating);
    const days = ((trial.due || 0) - Date.now()) / DAY;
    $c(r.id).innerHTML = `<span class="rate-name">${r.name}</span><span class="rate-when">in ${intervalLabel(days)}</span><kbd>${r.key}</kbd>`;
  }
}

// A little variety in the feedback.
const pick = (xs: string[]) => xs[Math.floor(Math.random() * xs.length)];
const RIGHT = ['Correct!', 'Nice!', 'You got it!', 'Well remembered!'];
const WRONG = ['Not quite', 'Almost! Here it is', 'Not this time'];
const resultTag = (ok: boolean) =>
  `<div class="result ${ok ? 'correct' : 'incorrect'}" role="status">${pick(ok ? RIGHT : WRONG)}</div>`;

/** Update a card's counts and the daily activity log for one answer. */
function answer(card: Card, ok: boolean): void {
  const isNew = card.firstSeenAt == null;
  updateCardStats(card, ok);
  recordAnswer(ok, isNew);
}

// ===== How the card asks: Read / Both / Listen =====
// One remembered choice, shared by Flashcards and Quiz (Typing stays as it is).
const PROMPT_KEY = 'card_prompt_v1';
const PROMPTS: CardPrompt[] = ['read', 'both', 'listen'];
let cardPrompt: CardPrompt = PROMPTS.includes(localStorage.getItem(PROMPT_KEY) as CardPrompt)
  ? localStorage.getItem(PROMPT_KEY) as CardPrompt : 'read';

const isVisible = (el: Element) => el.closest('.tabpanel')?.getAttribute('aria-hidden') === 'false';

/** Draw a card's front for the current choice, and play the word if the choice includes sound. */
function renderFront(el: HTMLElement, card: Card, hint: string): void {
  // Listen mode on a word with no recording would be an empty, silent card: show the writing.
  if (cardPrompt === 'listen' && hasClip(card.pronunciation) === false) el.innerHTML = noRecordingHTML(card);
  else el.innerHTML = frontHTML(card, cardPrompt, hint);
  const pb = el.querySelector<HTMLElement>('.play-front');
  if (!pb) return;
  pb.onclick = () => playTTS(card.pronunciation, pb);
  if (isVisible(el)) playTTS(card.pronunciation, pb); // the browser may block this before the first tap; the button still works
}

let mcCard: Card | null = null;
let mcAnswered = false;

function initPrompt(): void {
  const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="card-prompt"]'));
  for (const r of radios) {
    r.checked = r.value === cardPrompt;
    r.addEventListener('change', () => {
      if (!r.checked) return;
      cardPrompt = r.value as CardPrompt;
      try { localStorage.setItem(PROMPT_KEY, cardPrompt); } catch { /* ignore */ }
      // Picked with the mouse: let Space go back to "Show answer" rather than the radio.
      if (lastInput === 'pointer') r.blur();
      // Redraw the card you're on, unless you've already answered it.
      const front = $('flash-front');
      if (front && isVisible(front) && isShown('btn-show')) showFlash();
      const q = $('mc-question');
      if (q && isVisible(q) && mcCard && !mcAnswered) renderFront(q, mcCard, 'Which meaning did you hear?');
    });
  }
}

/** Replay the word on the visible flashcard: the front's button before the answer, the answer's after. */
function replayFlash(): void {
  const card = currentFlashCard();
  if (!card) return;
  const btn = $c('flash-front').querySelector<HTMLElement>('.play-front') || $('play-tts');
  playTTS(card.pronunciation, btn);
}

// ===== Flashcards =====
export function showEmptyFlashState(empty: boolean): void {
  const emptyEl = $c('flash-empty');
  if (!emptyEl) return;
  emptyEl.hidden = !empty;
  if (empty) {
    FLASH_CONTROLS.forEach(id => show(id, false));
    $c('flash-front').textContent = '';
  }
}

/** Wire the reveal's ▶ button and play once. */
function revealAudio(card: Card): void {
  const pb = $('play-tts');
  if (pb) pb.onclick = () => playTTS(card.pronunciation, pb);
  playTTS(card.pronunciation, pb);
}

export function showFlash(): void {
  const card = currentFlashCard();
  if (!card) { showEmptyFlashState(true); return; }
  showEmptyFlashState(false);
  const front = $c('flash-front');
  front.classList.remove('card-revealed');
  renderFront(front, card, 'Listen, then check the answer.');
  show('btn-show', true);
  show('rate-row', false);
  show('flash-next', true);
  $c('queue-info').textContent = `Word ${(app.index ?? 0) + 1} of ${app.queue.length} to study`;
  prefetchUpcoming();
}

export function revealFlash(): void {
  const card = currentFlashCard();
  if (!card) return;
  const front = $c('flash-front');
  front.innerHTML = backHTML(card);
  front.classList.add('card-revealed');
  revealAudio(card);
  labelRatings(card);
  show('btn-show', false);
  show('rate-row', true);
  show('flash-next', true);
}

function rateFlash(rating: Rating): void {
  const card = currentFlashCard();
  if (!card) return;
  schedule(card, rating);
  answer(card, rating !== 'Again');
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

// How each control got focus: by keyboard (Tab, Esc back to the opener) or by
// pointer/script. (:focus-visible can't tell us: Chrome turns it on for a
// mouse-focused button as soon as any key is pressed.)
const focusVia = new WeakMap<EventTarget, 'key' | 'pointer'>();
let lastInput: 'key' | 'pointer' = 'pointer';
document.addEventListener('keydown', () => { lastInput = 'key'; }, true);
document.addEventListener('pointerdown', () => { lastInput = 'pointer'; }, true);
document.addEventListener('focusin', e => { if (e.target) focusVia.set(e.target, lastInput); }, true);

function initFlash(): void {
  $c('btn-show').onclick = revealFlash;
  $c('flash-next').onclick = skipFlash;
  for (const r of RATINGS) $c(r.id).onclick = () => rateFlash(r.rating);

  document.addEventListener('keydown', e => {
    if ($c('panel-flash')?.getAttribute('aria-hidden') !== 'false' || app.index == null) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (document.querySelector('.modal[aria-hidden="false"]')) return; // a dialog is open
    if (e.key === ' ' || e.key === 'Enter') {
      // A button reached by keyboard (Help, Settings, a tab, an "i") does its own thing.
      // A button merely clicked with the mouse doesn't block the shortcut.
      const control = target?.closest<HTMLElement>('button, a, [role="tab"], [role="switch"]');
      if (control && focusVia.get(control) === 'key') return;
      // Space "clicks" a focused button on key-up; drop focus so it doesn't (e.g. re-click a tab).
      control?.blur();
      e.preventDefault();
      if (isShown('btn-show')) revealFlash();
      else replayFlash();
      return;
    }
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); replayFlash(); return; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); skipFlash(); return; }
    if (!isShown('rate-row')) return;
    const map: Record<string, Rating> = { '1': 'Again', '2': 'Hard', '3': 'Good', '4': 'Easy' };
    if (map[e.key]) { e.preventDefault(); rateFlash(map[e.key]); }
  });
}

// ===== Multiple choice =====
const PRACTICE_NOTE = 'Nothing is due right now, so these are random words from this set for extra practice.';

function pickCard(cards: Card[]): { card: Card; hasDue: boolean } {
  const hasDue = app.queue.length > 0;
  const card = (hasDue && currentFlashCard()) || cards[Math.floor(Math.random() * cards.length)];
  return { card, hasDue };
}

export function nextMC(): void {
  const cards = currentSetCards();
  const q = $c('mc-question'), box = $c('mc-options'), fb = $c('mc-feedback'), btnNext = $c('mc-next');
  if (!cards.length) {
    q.textContent = 'This set has no words yet.';
    box.innerHTML = ''; fb.textContent = ''; btnNext.hidden = true;
    return;
  }
  const { card: correct, hasDue } = pickCard(cards);
  mcCard = correct;
  mcAnswered = false;
  renderFront(q, correct, 'Which meaning did you hear?');
  prefetchTTS([correct.pronunciation]);
  const options = shuffle([correct, ...sample(cards, 3, correct)]);
  box.innerHTML = '';
  fb.textContent = hasDue ? '' : PRACTICE_NOTE;
  btnNext.hidden = true;
  box.hidden = false;

  let locked = false;
  for (const opt of options) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = opt.english || opt.mandarin || opt.chinese_def || opt.hakka_chars;
    b.onclick = () => {
      if (locked) return;
      locked = true;
      mcAnswered = true;
      const ok = opt === correct;
      q.innerHTML = resultTag(ok) + backHTML(correct);
      q.classList.remove('card-revealed'); void q.offsetWidth; q.classList.add('card-revealed');
      revealAudio(correct);
      box.hidden = true;
      fb.textContent = ok ? '' : `You picked “${b.textContent}”.`;
      schedule(correct, ok ? 'Good' : 'Again');
      answer(correct, ok);
      if (ok) bumpStreak();
      buildQueue();
      persistSoon();
      btnNext.hidden = false;
    };
    box.appendChild(b);
  }
  btnNext.onclick = nextMC;
}

// ===== Typing =====
type TypingMode = 'eng' | 'mandarin' | 'pron';
let typingMode: TypingMode = 'eng';

const placeholderFor = (mode: TypingMode) =>
  mode === 'eng' ? 'Type the English meaning'
    : mode === 'mandarin' ? '輸入普通話，例如：太陽' : 'With tone numbers, e.g. ngit5 teu2';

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
    qEl.textContent = 'This set has no words yet.';
    inp.value = ''; fb.textContent = ''; nxt.hidden = true;
    return;
  }
  let { card, hasDue } = pickCard(cards);
  // "Mandarin" mode on a card without Mandarin (only in All / mixed sets): pick another.
  for (let guard = 0; typingMode === 'mandarin' && !card.mandarin && guard < 50; guard++) {
    card = cards[Math.floor(Math.random() * cards.length)];
  }

  qEl.innerHTML = frontHTML(card);
  prefetchTTS([card.pronunciation]);
  fb.textContent = hasDue ? '' : PRACTICE_NOTE;
  nxt.hidden = true;
  inp.disabled = false;
  inp.value = '';
  setTimeout(() => inp.focus(), 0);

  const expected = typingMode === 'eng' ? card.english : typingMode === 'mandarin' ? card.mandarin : card.pronunciation;
  inp.onkeydown = e => {
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    const ok = inp.value.trim().toLowerCase() === String(expected || '').toLowerCase();
    answer(card, ok);
    qEl.innerHTML = resultTag(ok) + backHTML(card);
    qEl.classList.remove('card-revealed'); void qEl.offsetWidth; qEl.classList.add('card-revealed');
    revealAudio(card);
    const typed = inp.value.trim();
    fb.textContent = ok || !typed ? '' : `You typed “${typed}”.`;
    inp.disabled = true;
    nxt.hidden = false;
    nxt.focus({ preventScroll: true });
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
  initPrompt();
  initFlash();
  initTyping();
}
