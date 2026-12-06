// "Report a problem with this word": a dialog of tick boxes. Sending it posts to
// /api/report (functions/api/report.ts), which opens or updates a GitHub issue.
// The report holds the word and what was ticked (plus an optional comment), nothing
// about the person. Cloudflare Turnstile keeps bots out; its script is only loaded
// when the dialog is first opened.
import { $, escapeHTML, setText } from './dom';
import { app, activeSetMeta } from './state';
import { setTitle } from './setinfo';
import { REPORT_PROBLEMS, reportsEnabled, turnstileSiteKey } from './reportconfig';
import { bindModal, openModal } from './ui';
import type { Card } from './types';

interface Turnstile {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id?: string): void;
}
declare global { interface Window { turnstile?: Turnstile } }

let card: Card | null = null;
let widget: string | undefined;
let token = '';
let waiting: ((t: string) => void) | null = null;
let scriptLoad: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  scriptLoad ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { scriptLoad = null; reject(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return scriptLoad;
}

function setToken(t: string): void {
  token = t;
  if (t && waiting) { waiting(t); waiting = null; }
}

async function startCheck(): Promise<void> {
  await loadTurnstile();
  const box = $('report-check');
  if (!box || !window.turnstile) return;
  if (widget !== undefined) { window.turnstile.reset(widget); return; }
  widget = window.turnstile.render(box, {
    sitekey: turnstileSiteKey,
    appearance: 'interaction-only', // invisible unless Cloudflare needs a tap
    size: 'flexible',
    callback: setToken,
    'expired-callback': () => setToken(''),
    'error-callback': () => setToken(''),
  });
}

function getToken(): Promise<string> {
  if (token) return Promise.resolve(token);
  return new Promise((resolve, reject) => {
    waiting = resolve;
    setTimeout(() => { if (waiting === resolve) { waiting = null; reject(new Error('check timed out')); } }, 15000);
  });
}

function formState(): { problems: string[]; comment: string } {
  const form = $<HTMLFormElement>('report-form');
  const problems = form ? Array.from(form.querySelectorAll<HTMLInputElement>('input[name="problem"]:checked')).map(i => i.value) : [];
  const comment = ($<HTMLTextAreaElement>('report-comment')?.value || '').trim();
  return { problems, comment };
}

function syncSend(): void {
  const send = $<HTMLButtonElement>('report-send');
  if (send && send.dataset.sent !== '1') send.disabled = formState().problems.length === 0;
}

function openReport(key: string): void {
  const modal = $('report-modal');
  const c = app.pool.cards.get(key);
  if (!modal || !c) return;
  card = c;
  const word = $('report-word');
  if (word) word.innerHTML = `<span lang="zh-Hant">${escapeHTML(c.hakka_chars)}</span> · ${escapeHTML(c.pronunciation)}${c.english ? ` · ${escapeHTML(c.english)}` : ''}`;
  $<HTMLFormElement>('report-form')?.reset();
  const send = $<HTMLButtonElement>('report-send');
  if (send) { send.textContent = 'Send report'; delete send.dataset.sent; }
  setText('report-status', '');
  syncSend();
  openModal(modal);
  startCheck().catch(() => { /* reported on send */ });
}

async function submit(e: Event): Promise<void> {
  e.preventDefault();
  const send = $<HTMLButtonElement>('report-send');
  const { problems, comment } = formState();
  if (!card || !send || !problems.length) return;
  send.disabled = true;
  setText('report-status', 'Sending…');
  try {
    const t = await getToken();
    const res = await fetch('api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        word: { chars: card.hakka_chars, pron: card.pronunciation, english: card.english || '', set: setTitle(activeSetMeta()) },
        problems, comment, token: t,
      }),
    });
    if (res.status === 503) throw new Error('off');
    if (!res.ok) throw new Error(String(res.status));
    send.textContent = 'Sent';
    send.dataset.sent = '1';
    setText('report-status', 'Thank you. The report went to the people who look after the word lists.');
  } catch (err) {
    send.disabled = false;
    setText('report-status', (err as Error).message === 'off'
      ? "Reporting isn't switched on yet. Please try again later."
      : "Couldn't send the report. Check your internet connection and try again.");
  } finally {
    setToken('');
    if (widget !== undefined) window.turnstile?.reset(widget); // a check can only be used once
  }
}

export function initReport(): void {
  const modal = $('report-modal');
  if (!reportsEnabled || !modal) return;
  bindModal(modal);
  const list = $('report-options');
  if (list) {
    list.insertAdjacentHTML('beforeend', REPORT_PROBLEMS.map(([id, label]) =>
      `<label class="check"><input type="checkbox" name="problem" value="${id}"><span>${label}</span></label>`).join(''));
  }
  $('report-form')?.addEventListener('change', syncSend);
  $('report-form')?.addEventListener('submit', e => { void submit(e); });
  const help = $('help-report');
  if (help) help.hidden = false;
  document.addEventListener('click', e => {
    const btn = (e.target as Element | null)?.closest<HTMLElement>('[data-report]');
    if (btn?.dataset.report) openReport(btn.dataset.report);
  });
}
