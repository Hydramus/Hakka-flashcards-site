// Study modes: flashcards, multiple choice, typing.
import { $, $c } from './dom';
import { backHTML, frontHTML, noRecordingHTML, writingHTML, type CardPrompt } from './render';
import { hasClip, playTTS, prefetchTTS } from './audio';
import { DAY, sample, schedule, shuffle, updateCardStats } from './srs';
import { cardKeyOf, persistSoon, progressFieldsOf } from './storage';
import { correctLastAnswer, recordAnswer, unrecordAnswer } from './activity';
import { markAnswer, type AnswerMode } from './answers';
import {
  activeSetSchema, advanceQueue, app, bumpStreak, currentFlashCard, currentSetCards, prefetchUpcoming, renderWordsStatus,
  requeueFirst, skipCurrent,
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
const WRONG = ['Not quite', 'Not this time'];
const resultTag = (ok: boolean, text = pick(ok ? RIGHT : WRONG)) =>
  `<div class="result ${ok ? 'correct' : 'incorrect'}">${text}</div>`;

/** Update a card's counts and the daily activity log for one answer. */
function answer(card: Card, ok: boolean): { isNew: boolean; day: string } {
  app.lastRating = null;
  const isNew = card.firstSeenAt == null;
  updateCardStats(card, ok);
  return { isNew, day: recordAnswer(ok, isNew) };
}

// ===== Keyboard and screen readers =====
/** Read out by screen readers; nobody sees it. */
const announce = (text: string) => { $c('announce').textContent = text; };
const meaningOf = (card: Card) => card.english || card.mandarin || card.chinese_def;

/** The button just used is gone: keep the reader's place on the card instead of losing it. */
function focusFace(face: HTMLElement): void {
  const active = document.activeElement;
  if (!active || active === document.body || face.closest('.tabpanel')?.contains(active)) face.focus({ preventScroll: true });
}

/** Should this key press be left alone? (Typing in a field, a browser shortcut, an open dialog.) */
function notAShortcut(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement | null)?.tagName || '')) return true;
  return !!document.querySelector('.modal[aria-hidden="false"]');
}
/** Space or Enter: a button reached by keyboard (Help, a tab, an "i") does its own thing.
 * One merely clicked with the mouse doesn't block the shortcut. */
function buttonTakesKey(e: KeyboardEvent): boolean {
  const control = (e.target as HTMLElement | null)?.closest<HTMLElement>('button, a, [role="tab"], [role="switch"]');
  if (control && focusVia.get(control) === 'key') return true;
  // Space "clicks" a focused button on key-up; drop focus so it doesn't (e.g. re-click a tab).
  control?.blur();
  return false;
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

// On phones the choice is folded behind a small button on the card.
function openPromptMenu(open: boolean): void {
  $c('prompt-wrap').classList.toggle('open', open);
  $c('prompt-toggle').setAttribute('aria-expanded', String(open));
}
function initPromptMenu(): void {
  const wrap = $c('prompt-wrap'), toggle = $c('prompt-toggle');
  toggle.onclick = () => openPromptMenu(!wrap.classList.contains('open'));
  document.addEventListener('click', e => { if (!wrap.contains(e.target as Node)) openPromptMenu(false); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !wrap.classList.contains('open')) return;
    openPromptMenu(false);
    toggle.focus();
  });
}
const PROMPT_NAMES: Record<CardPrompt, string> = { read: 'Read', both: 'Both', listen: 'Listen' };
const labelPrompt = () => { $c('prompt-toggle-label').textContent = PROMPT_NAMES[cardPrompt]; };

function initPrompt(): void {
  initPromptMenu();
  labelPrompt();
  const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="card-prompt"]'));
  for (const r of radios) {
    r.checked = r.value === cardPrompt;
    r.addEventListener('change', () => {
      if (!r.checked) return;
      cardPrompt = r.value as CardPrompt;
      try { localStorage.setItem(PROMPT_KEY, cardPrompt); } catch { /* ignore */ }
      // Picked with the mouse: let Space go back to "Show answer" rather than the radio.
      if (lastInput === 'pointer') { r.blur(); openPromptMenu(false); }
      labelPrompt();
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

const AUTOPLAY_KEY = 'answer_sound_v1';
let answerSound = localStorage.getItem(AUTOPLAY_KEY) !== 'off';
function initAnswerSound(): void {
  const btn = $c('sound-toggle');
  btn.setAttribute('aria-checked', String(answerSound));
  btn.onclick = () => {
    answerSound = !answerSound;
    btn.setAttribute('aria-checked', String(answerSound));
    try { localStorage.setItem(AUTOPLAY_KEY, answerSound ? 'on' : 'off'); } catch { /* ignore */ }
  };
}

/** Wire the ▶ button on an answer, and play it once unless that's turned off in Settings. */
function revealAudio(card: Card, face: HTMLElement): void {
  const pb = face.querySelector<HTMLElement>('#play-tts');
  if (pb) pb.onclick = () => playTTS(card.pronunciation, pb);
  if (answerSound) playTTS(card.pronunciation, pb);
}

/** "Undo Easy" on the card after the one you rated. */
function renderUndo(): void {
  const last = app.lastRating, btn = $c('flash-undo');
  btn.hidden = !last;
  if (last) btn.innerHTML = `Undo “${RATINGS.find(r => r.rating === last.rating)!.name}” <kbd>U</kbd>`;
}
function undoRating(): void {
  const last = app.lastRating, card = last && app.pool.cards.get(last.key);
  if (!last || !card) return;
  app.lastRating = null;
  const ok = last.rating !== 'Again';
  Object.assign(card, last.before);
  unrecordAnswer(last.day, ok, last.isNew);
  if (ok) bumpStreak(-1);
  persistSoon();
  requeueFirst(last.key);
  showFlash();
  revealFlash(); // straight back to the rating buttons
}

export function showFlash(): void {
  renderUndo();
  if (!renderWordsStatus()) return;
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
  revealAudio(card, front);
  labelRatings(card);
  $c('flash-undo').hidden = true;
  announce(`Answer: ${meaningOf(card)}`);
  focusFace(front);
  show('btn-show', false);
  show('rate-row', true);
  show('flash-next', true);
}

function rateFlash(rating: Rating): void {
  const card = currentFlashCard();
  if (!card) return;
  const key = cardKeyOf(card), before = progressFieldsOf(card);
  const { isNew, day } = answer(card, rating !== 'Again');
  schedule(card, rating);
  if (rating !== 'Again') bumpStreak();
  persistSoon();
  advanceQueue(key);
  app.lastRating = { key, rating, before, day, isNew };
  showNextFlash();
}

/** Show the next word and take keyboard focus along. */
function showNextFlash(): void {
  showFlash();
  const card = currentFlashCard();
  announce(!card ? 'All caught up!' : cardPrompt === 'listen' ? 'Next word' : `Next word: ${card.hakka_chars}, ${card.pronunciation}`);
  focusFace(card ? $c('flash-front') : $c('flash-empty'));
}

function skipFlash(): void {
  if (app.index == null) return;
  skipCurrent();
  showNextFlash();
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
  $c('flash-undo').onclick = undoRating;
  for (const r of RATINGS) $c(r.id).onclick = () => rateFlash(r.rating);

  document.addEventListener('keydown', e => {
    if ($c('panel-flash')?.getAttribute('aria-hidden') !== 'false' || notAShortcut(e)) return;
    if ((e.key === 'u' || e.key === 'U') && isShown('flash-undo')) { e.preventDefault(); undoRating(); return; }
    if (app.index == null) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (buttonTakesKey(e)) return;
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
  if (!renderWordsStatus()) return;
  const cards = currentSetCards();
  const q = $c('mc-question'), box = $c('mc-options'), fb = $c('mc-feedback'), btnNext = $c('mc-next'), done = $c('mc-done');
  if (!cards.length) {
    q.textContent = 'This set has no words yet.';
    box.innerHTML = ''; fb.textContent = ''; done.hidden = true;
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
  done.hidden = true;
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
      revealAudio(correct, q);
      box.hidden = true;
      fb.textContent = ok ? '' : `You picked “${b.textContent}”.`;
      schedule(correct, ok ? 'Good' : 'Again');
      answer(correct, ok);
      if (ok) bumpStreak();
      advanceQueue(cardKeyOf(correct));
      persistSoon();
      done.hidden = false;
      announce(`${ok ? 'Correct' : 'Not quite'}. Answer: ${meaningOf(correct)}`);
      btnNext.focus({ preventScroll: true });
    };
    box.appendChild(b);
  }
  btnNext.onclick = () => { nextMC(); focusFace(q); };
}

function initQuiz(): void {
  document.addEventListener('keydown', e => {
    if ($c('panel-mc').getAttribute('aria-hidden') !== 'false' || notAShortcut(e)) return;
    if (e.key === 'p' || e.key === 'P') {
      $c('mc-question').querySelector<HTMLElement>('.play-btn')?.click();
    } else if (/^[1-4]$/.test(e.key) && !mcAnswered) {
      $c('mc-options').querySelectorAll<HTMLElement>('.btn')[Number(e.key) - 1]?.click();
    } else if ((e.key === ' ' || e.key === 'Enter') && isShown('mc-done')) {
      if (buttonTakesKey(e)) return;
      $c('mc-next').click();
    } else return;
    e.preventDefault();
  });
}

// ===== Typing =====
type TypingMode = AnswerMode;
let typingMode: TypingMode = 'eng';
let typingCard: Card | null = null; // the word being asked, until it's answered

/** What the learner has to type for `card`, in the language chosen right now. */
const expectedFor = (card: Card): string =>
  (typingMode === 'eng' ? card.english : typingMode === 'mandarin' ? card.mandarin : card.pronunciation) || '';

const placeholderFor = (mode: TypingMode) =>
  mode === 'eng' ? 'Type the English meaning'
    : mode === 'mandarin' ? '輸入普通話，例如：太陽' : 'With tone numbers: ngit5 teu2';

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

/** The question. When the answer is the pronunciation, only the writing is shown. */
function renderTypingFront(card: Card): void {
  $c('typing-question').innerHTML = typingMode === 'pron' ? writingHTML(card) : frontHTML(card);
}

export function nextTyping(): void {
  if (!renderWordsStatus()) return;
  const qEl = $('typing-question'), inp = $<HTMLInputElement>('typing-input');
  const fb = $('typing-feedback'), done = $('typing-done'), nxt = $('typing-next'), wasRight = $('typing-right'), dontKnow = $('typing-dont-know');
  if (!qEl || !inp || !fb || !done || !nxt || !wasRight || !dontKnow) return;
  const cards = currentSetCards();
  if (!cards.length) {
    qEl.textContent = 'This set has no words yet.';
    inp.value = ''; fb.textContent = ''; done.hidden = true; dontKnow.hidden = true;
    return;
  }
  let { card, hasDue } = pickCard(cards);
  // A word with nothing to type in this language (no Mandarin, in All sets): pick another.
  for (let guard = 0; !expectedFor(card) && guard < 50; guard++) {
    card = cards[Math.floor(Math.random() * cards.length)];
  }
  typingCard = card;

  renderTypingFront(card);
  prefetchTTS([card.pronunciation]);
  fb.textContent = hasDue ? '' : PRACTICE_NOTE;
  done.hidden = true;
  wasRight.hidden = true;
  dontKnow.hidden = false;
  inp.disabled = false;
  inp.value = '';
  setTimeout(() => inp.focus(), 0);

  /** Mark what was typed; '' means "I don't know". */
  const check = (typed: string) => {
    const mark = markAnswer(typed, expectedFor(card), typingMode);
    const ok = mark === 'right';
    const before = progressFieldsOf(card);
    typingCard = null;
    answer(card, ok);
    qEl.innerHTML = resultTag(ok, !typed ? 'Here’s the answer' : mark === 'close' ? 'Almost!' : undefined) + backHTML(card);
    qEl.classList.remove('card-revealed'); void qEl.offsetWidth; qEl.classList.add('card-revealed');
    revealAudio(card, qEl);
    announce(`${ok ? 'Correct' : mark === 'close' ? 'Almost' : 'Not quite'}. Answer: ${expectedFor(card)}`);
    fb.textContent = ok || !typed ? ''
      : mark === 'close' && typingMode === 'pron' ? `You typed “${typed}”. The letters are right; check the tone numbers: ${card.pronunciation}.`
        : `You typed “${typed}”.`;
    inp.disabled = true;
    done.hidden = false;
    dontKnow.hidden = true;
    wasRight.hidden = ok || !typed;
    nxt.focus({ preventScroll: true });
    schedule(card, ok ? 'Good' : 'Again');
    if (ok) bumpStreak();
    advanceQueue(cardKeyOf(card));
    persistSoon();

    // The lists can't hold every fair translation, so the learner has the last word.
    wasRight.onclick = () => {
      wasRight.hidden = true;
      Object.assign(card, before);
      updateCardStats(card, true);
      schedule(card, 'Good');
      correctLastAnswer();
      bumpStreak();
      advanceQueue(cardKeyOf(card));
      persistSoon();
      const tag = qEl.querySelector('.result');
      if (tag) tag.outerHTML = resultTag(true, 'Marked as right');
      announce('Marked as right');
      nxt.focus({ preventScroll: true });
    };
  };
  dontKnow.onclick = () => check('');
  inp.onkeydown = e => {
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    const typed = inp.value.trim();
    if (typed) check(typed);
    else fb.textContent = 'Type your answer first, or choose “I don’t know”.';
  };
  nxt.onclick = () => { inp.disabled = false; nextTyping(); };
}

function initTyping(): void {
  const sel = $<HTMLSelectElement>('typing-mode');
  if (!sel) return;
  sel.onchange = () => {
    applyTypingMode(sel.value as TypingMode);
    // The question on screen is now marked in the new language, if it has an answer in it.
    if (!typingCard) return;
    if (expectedFor(typingCard)) renderTypingFront(typingCard);
    else nextTyping();
  };
  const saved = localStorage.getItem('typingMode') as TypingMode | null;
  if (saved) { typingMode = saved; sel.value = saved; }
}

export function initStudy(): void {
  initPrompt();
  initFlash();
  initQuiz();
  initAnswerSound();
  initTyping();
}
