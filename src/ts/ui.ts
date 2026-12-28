// Chrome around the study modes: theme, modals, set picker, tabs, settings/backup.
import { $, escapeHTML, setText } from './dom';
import { ALL_SET_ID } from './data';
import { parseBackup, persistNow } from './storage';
import { downloadBackup } from './backup';
import { mergeActivity } from './activity';
import { activeSetMeta, app, buildQueue, renderWordsStatus, setActiveSetId, summarizeStats } from './state';
import { nextMC, nextTyping, showFlash, syncTypingModeOptions } from './study';
import { renderReview, showStatsPanel } from './lists';
import { closeTip, initTips } from './tips';
import { SET_INFO, setTitle, type SetInfo } from './setinfo';
import type { SetMeta } from './types';

// ===== Theme =====
// Follows the system setting until the user picks one in Settings.
// The class goes on <html> so style.css can override prefers-color-scheme.
function initTheme(): void {
  const btn = $('theme-toggle');
  const root = document.documentElement;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const saved = localStorage.getItem('theme');
  if (saved === 'dark' || saved === 'light') root.classList.add(saved);
  const isDark = () => root.classList.contains('dark') || (!root.classList.contains('light') && systemDark.matches);
  const sync = () => btn?.setAttribute('aria-checked', String(isDark()));
  sync();
  if (typeof systemDark.addEventListener === 'function') systemDark.addEventListener('change', sync);
  btn?.addEventListener('click', () => {
    const dark = !isDark();
    root.classList.remove('dark', 'light');
    root.classList.add(dark ? 'dark' : 'light');
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
    sync();
  });
}

// ===== Modals =====
// Focus moves into the dialog on open and back to whatever opened it on close.
// The page behind is inert meanwhile, so Tab can't wander off into it.
// Focus must leave the dialog *before* aria-hidden goes on, or assistive tech is
// left focused on a hidden element (Chrome warns about exactly that).
const lockPage = (on: boolean) => { document.querySelector<HTMLElement>('.page')!.inert = on; };
const openedFrom = new WeakMap<HTMLElement, HTMLElement | null>();

export function openModal(modal: HTMLElement): void {
  closeTip();
  const active = document.activeElement;
  openedFrom.set(modal, active instanceof HTMLElement && active !== document.body ? active : null);
  modal.inert = false;
  lockPage(true);
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  modal.querySelector<HTMLElement>('.modal-content')?.focus({ preventScroll: true });
}
function closeModal(modal: HTMLElement): void {
  lockPage(false);
  // Restore focus if it's inside the dialog, or was dropped on <body> (a tap on the backdrop).
  if (modal.contains(document.activeElement) || document.activeElement === document.body) {
    const back = openedFrom.get(modal);
    if (back && back.isConnected && !back.closest('[aria-hidden="true"]')) {
      back.focus({ preventScroll: true });
      if (document.activeElement !== back) $('set-picker-btn')?.focus({ preventScroll: true }); // the opener is gone
    }
    else (document.activeElement as HTMLElement | null)?.blur();
  }
  modal.setAttribute('aria-hidden', 'true');
  modal.inert = true;
  document.body.style.overflow = '';
}
export function bindModal(modal: HTMLElement | null): void {
  if (!modal) return;
  modal.inert = modal.getAttribute('aria-hidden') === 'true';
  modal.querySelector('.modal-close')?.addEventListener('click', () => closeModal(modal));
  modal.querySelector('.modal-backdrop')?.addEventListener('click', () => closeModal(modal));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal.getAttribute('aria-hidden') === 'false') closeModal(modal);
  });
}

// ===== Set picker =====
export function renderSetPicker(): void {
  setText('set-picker-name', setTitle(activeSetMeta()));
  summarizeStats();
}

function pickerList(): SetMeta[] {
  return [...app.sets, { id: ALL_SET_ID, displayName: 'All sets', file: '', schema: 'mixed' }];
}

/** "181 words", or … while that list is still loading. */
function wordCount(meta: SetMeta): string {
  const n = meta.id !== ALL_SET_ID ? app.pool.setsIndex.get(meta.file)?.size : app.loading ? undefined : app.pool.cards.size;
  return n !== undefined ? `${n.toLocaleString()} words` : app.loading ? '… words' : 'Couldn\'t load';
}

/** More word lists have arrived: fill in what was waiting for them. */
export function wordsArrived(): void {
  for (const meta of pickerList()) {
    document.querySelectorAll(`[data-count="${meta.id}"]`).forEach(el => { el.textContent = wordCount(meta); });
  }
  const panel = activePanelId();
  if (panel === 'panel-stats' || panel === 'panel-review') rerenderPanel(panel);
}

function buildPickerGrid(target: HTMLElement | null, onPick: (id: string) => void, recommended?: string): void {
  if (!target) return;
  target.innerHTML = '';
  for (const meta of pickerList()) {
    const info: SetInfo | undefined = SET_INFO[meta.id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'set-card';
    const isActive = meta.id === app.activeSetId;
    const isRecommended = recommended === meta.id;
    if (isActive && !recommended) b.classList.add('active');
    if (isRecommended) b.classList.add('recommended');
    b.innerHTML = `
      ${isRecommended ? '<span class="set-card-flag">Start here</span>' : isActive && !recommended ? '<span class="set-card-flag">Studying</span>' : ''}
      <span class="set-card-title">${escapeHTML(info?.title || meta.displayName)}</span>
      ${info?.zh ? `<span class="set-card-zh" lang="zh-Hant">${info.zh}</span>` : ''}
      ${info?.blurb ? `<span class="set-card-desc">${info.blurb}</span>` : ''}
      <span class="set-card-meta"><span data-count="${escapeHTML(meta.id)}">${wordCount(meta)}</span>${info ? `<span>${info.level}</span>` : ''}</span>`;
    b.onclick = () => onPick(meta.id);
    target.appendChild(b);
  }
}

function openSetPicker(): void {
  const modal = $('set-picker-modal');
  if (!modal) return;
  buildPickerGrid($('set-picker-grid'), id => { switchSet(id); closeModal(modal); });
  openModal(modal);
}

export function showWelcome(): void {
  const modal = $('welcome-modal');
  if (!modal) return;
  buildPickerGrid($('welcome-grid'), id => { switchSet(id); closeModal(modal); }, 'core');
  openModal(modal);
}

export function activePanelId(): string | undefined {
  return document.querySelector('.tabpanel[aria-hidden="false"]')?.id;
}

export function switchSet(id: string): void {
  // Hard cut: clear in-flight UI, no rating recorded.
  ['btn-show', 'rate-row', 'flash-next', 'flash-undo', 'mc-done', 'typing-done']
    .forEach(x => { const el = $(x); if (el) el.hidden = true; });
  const front = $('flash-front');
  if (front) front.textContent = '';
  ['mc-feedback', 'mc-options', 'mc-question', 'typing-question'].forEach(x => { const el = $(x); if (el) el.innerHTML = ''; });
  setText('typing-feedback', '');
  const inp = $<HTMLInputElement>('typing-input');
  if (inp) inp.value = '';

  setActiveSetId(id);
  syncTypingModeOptions();
  buildQueue();
  renderSetPicker();
  rerenderPanel(activePanelId());
}

const TAB_INTRO: Record<string, string> = {
  flash: 'Try to remember what each word means, then check.',
  mc: 'Pick the right meaning from four choices.',
  typing: 'Type the answer from memory. Choose what to answer in below.',
  stats: 'Look up any word from every set, and tap ▶ to hear it.',
  review: 'How your week went, and which words are due, learned or missed.',
};

export function rerenderPanel(panelId: string | undefined): void {
  renderWordsStatus();
  if (panelId === 'panel-flash') showFlash();
  else if (panelId === 'panel-mc') nextMC();
  else if (panelId === 'panel-typing') nextTyping();
  else if (panelId === 'panel-review') renderReview();
  else if (panelId === 'panel-stats') showStatsPanel();
}

// ===== Tabs =====
function initTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll<HTMLElement>('.tabpanel'));
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const name = tab.dataset.panel || '';
      panels.forEach(p => p.setAttribute('aria-hidden', 'true'));
      $('panel-' + name)?.setAttribute('aria-hidden', 'false');
      tabs.forEach(t => t.setAttribute('aria-selected', 'false'));
      tab.setAttribute('aria-selected', 'true');
      setText('tab-intro', TAB_INTRO[name] || '');
      const choice = $('prompt-wrap');
      if (choice) choice.hidden = !(name === 'flash' || name === 'mc');
      const stats = name === 'stats';
      const row = $('set-picker-row'), note = $('set-picker-note');
      if (row) row.hidden = stats;
      if (note) note.hidden = !stats;
      rerenderPanel('panel-' + name);
    });
  }
}

// ===== Backup =====
function initBackup(): void {
  $('export-json')?.addEventListener('click', downloadBackup);

  const fileInput = $<HTMLInputElement>('import-json-file');
  const restoreBtn = $<HTMLButtonElement>('import-json');
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    setText('import-file-name', f ? f.name : 'Choose backup file');
    if (restoreBtn) restoreBtn.disabled = !f;
  });

  restoreBtn?.addEventListener('click', () => {
    const f = fileInput?.files?.[0];
    if (!f) return;
    f.text().then(txt => {
      let parsed, raw: { activity?: unknown } | null = null;
      try { raw = JSON.parse(txt); parsed = parseBackup(raw); } catch { parsed = null; }
      if (!parsed) { alert('That file isn\'t a progress backup. Choose a .json file you downloaded from this site.'); return; }
      for (const [key, p] of parsed.progress) {
        const existing = app.pool.cards.get(key);
        if (existing) { Object.assign(existing, p); continue; }
        const t = parsed.extra.get(key);
        if (!t || !t.hakka_chars || !t.pronunciation) { app.pool.unplaced.set(key, p); continue; }
        app.pool.cards.set(key, {
          id: key, hakka_chars: t.hakka_chars, pronunciation: t.pronunciation,
          mandarin: t.mandarin || '', chinese_def: t.chinese_def || '', english: t.english || '',
          sources: [], ...p,
        });
      }
      if (raw?.activity) mergeActivity(raw.activity);
      persistNow();
      buildQueue();
      renderSetPicker();
      rerenderPanel(activePanelId());
      alert('Progress restored.');
    });
  });
}

export function initUI(): void {
  initTheme();
  initTips();
  const help = $('help-modal');
  bindModal(help);
  $('help-btn')?.addEventListener('click', () => help && openModal(help));
  const settings = $('settings-modal');
  bindModal(settings);
  $('settings-btn')?.addEventListener('click', () => settings && openModal(settings));
  bindModal($('set-picker-modal'));
  bindModal($('welcome-modal'));
  $('set-picker-btn')?.addEventListener('click', openSetPicker);
  $('empty-switch-set')?.addEventListener('click', openSetPicker);
  $('empty-go-all')?.addEventListener('click', () => switchSet(ALL_SET_ID));
  initTabs();
  initBackup();
}
