// Chrome around the study modes: theme, modals, set picker, tabs, backup.
import { $, $c, escapeHTML, setText } from './dom';
import { ALL_SET_ID } from './data';
import { parseBackup, persistNow, snapshot } from './storage';
import { activeSetMeta, app, buildQueue, setActiveSetId, summarizeStats } from './state';
import { nextMC, nextTyping, showFlash, syncTypingModeOptions } from './study';
import { renderReview, showStatsPanel } from './lists';
import type { SetMeta } from './types';

// ===== Theme =====
function initTheme(): void {
  const btn = $c('theme-toggle');
  if (localStorage.getItem('theme') === 'light') document.body.classList.add('light');
  const label = () => { btn.textContent = document.body.classList.contains('light') ? 'Dark Mode' : 'Light Mode'; };
  label();
  btn.onclick = () => {
    document.body.classList.toggle('light');
    try { localStorage.setItem('theme', document.body.classList.contains('light') ? 'light' : 'dark'); } catch { /* ignore */ }
    label();
  };
}

// ===== Modals =====
function openModal(modal: HTMLElement): void {
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}
function closeModal(modal: HTMLElement): void {
  modal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}
function bindModal(modal: HTMLElement | null): void {
  if (!modal) return;
  modal.querySelector('.modal-close')?.addEventListener('click', () => closeModal(modal));
  modal.querySelector('.modal-backdrop')?.addEventListener('click', () => closeModal(modal));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal.getAttribute('aria-hidden') === 'false') closeModal(modal);
  });
}

// ===== Set picker =====
export function renderSetPicker(): void {
  const meta = activeSetMeta();
  setText('set-picker-name', meta ? meta.displayName : 'All Sets');
  summarizeStats();
}

function pickerList(): SetMeta[] {
  return [...app.sets, { id: ALL_SET_ID, displayName: 'All Sets', file: '', schema: 'mixed' }];
}

function buildPickerGrid(target: HTMLElement | null, onPick: (id: string) => void, recommended?: string): void {
  if (!target) return;
  target.innerHTML = '';
  for (const meta of pickerList()) {
    const b = document.createElement('button');
    b.className = 'btn';
    if (meta.id === app.activeSetId) b.classList.add('active');
    if (recommended && meta.id === recommended) b.classList.add('recommended');
    const count = meta.id === ALL_SET_ID ? app.pool.cards.size : app.pool.setsIndex.get(meta.file)?.size || 0;
    b.innerHTML = `${escapeHTML(meta.displayName)}<span class="set-meta">${count} cards</span>`;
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

function activePanelId(): string | undefined {
  return document.querySelector('.tabpanel[aria-hidden="false"]')?.id;
}

export function switchSet(id: string): void {
  // Hard cut: clear in-flight UI, no rating recorded.
  ['btn-show', 'btn-again', 'btn-hard', 'btn-good', 'btn-easy', 'flash-next', 'mc-next', 'typing-next']
    .forEach(x => { const el = $(x); if (el) el.style.display = 'none'; });
  $c('flash-front').textContent = '';
  $c('flash-back').style.display = 'none';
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

function rerenderPanel(panelId: string | undefined): void {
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
  $('export-json')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(snapshot(app.pool), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flashcards-progress.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('import-json')?.addEventListener('click', () => {
    const f = $<HTMLInputElement>('import-json-file')?.files?.[0];
    if (!f) { alert('Choose a file.'); return; }
    f.text().then(txt => {
      let parsed;
      try { parsed = parseBackup(JSON.parse(txt)); } catch { parsed = null; }
      if (!parsed) { alert('Invalid JSON.'); return; }
      for (const [key, p] of parsed.progress) {
        const existing = app.pool.cards.get(key);
        if (existing) { Object.assign(existing, p); continue; }
        const t = parsed.extra.get(key);
        if (!t || !t.hakka_chars || !t.pronunciation) continue;
        app.pool.cards.set(key, {
          id: key, hakka_chars: t.hakka_chars, pronunciation: t.pronunciation,
          mandarin: t.mandarin || '', chinese_def: t.chinese_def || '', english: t.english || '',
          sources: [], ...p,
        });
      }
      persistNow();
      buildQueue();
      renderSetPicker();
      rerenderPanel(activePanelId());
      alert('Imported.');
    });
  });
}

export function initUI(): void {
  initTheme();
  const help = $('help-modal');
  bindModal(help);
  $('help-btn')?.addEventListener('click', () => help && openModal(help));
  bindModal($('set-picker-modal'));
  bindModal($('welcome-modal'));
  $('set-picker-btn')?.addEventListener('click', openSetPicker);
  $('empty-switch-set')?.addEventListener('click', openSetPicker);
  $('empty-go-all')?.addEventListener('click', () => switchSet(ALL_SET_ID));
  initTabs();
  initBackup();
}
