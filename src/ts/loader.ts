// Loading the words. The chosen set is fetched first and shown as soon as it's
// here; the other lists follow in the background.
import { ALL_SET_ID, buildCardPool, loadSets, loadSetsManifest } from './data';
import { app, buildQueue, getSavedSetId, indexSetNames, renderWordsStatus, setActiveSetId } from './state';
import { persistNow, type LoadedProgress } from './storage';
import { syncTypingModeOptions } from './study';
import { activePanelId, renderSetPicker, rerenderPanel, showWelcome, wordsArrived } from './ui';
import type { LoadedSet, SetMeta } from './types';

const loaded = new Map<string, LoadedSet>();
let saved: LoadedProgress;
let built = false;

async function fetchSets(metas: SetMeta[]): Promise<void> {
  for (const s of await loadSets(metas)) loaded.set(s.meta.file, s);
}

function rebuild(complete: boolean): void {
  const inOrder = app.sets.flatMap(s => loaded.get(s.file) ?? []);
  app.pool = buildCardPool(inOrder, saved, built ? app.pool : null, complete);
  built = true;
}

function showWords(): void {
  buildQueue();
  renderSetPicker();
  rerenderPanel(activePanelId());
}

export async function startWords(progress: Promise<LoadedProgress>): Promise<void> {
  const sets = await loadSetsManifest();
  app.sets = sets;
  indexSetNames();
  const savedSet = getSavedSetId();
  if (savedSet && (savedSet === ALL_SET_ID || sets.some(s => s.id === savedSet))) app.activeSetId = savedSet;
  else setActiveSetId('core');
  syncTypingModeOptions();

  const first = sets.filter(s => s.id === app.activeSetId);
  const chosen = fetchSets(first);
  // Queued behind the chosen list so they don't slow it down.
  const others = chosen.then(() => fetchSets(sets.filter(s => !first.includes(s))));
  saved = await progress;

  if (first.length) {
    await chosen;
    rebuild(false);
    showWords();
    // First visit (no saved choice): offer the set picker. 'core' is already saved,
    // so dismissing it doesn't make it reappear forever.
    if (!savedSet) showWelcome();
  }

  await others;
  const waiting = !renderWordsStatus(); // All sets, or a list that hadn't arrived when it was chosen
  app.loading = false;
  rebuild(true);
  if (saved.migrated) persistNow(); // one-time write of the slim v3 format
  renderWordsStatus();
  wordsArrived();
  if (waiting) showWords();
}

/** "Try again" after a list couldn't be loaded. */
export async function retryWords(): Promise<void> {
  if (app.loading) return;
  app.loading = true;
  renderWordsStatus();
  await fetchSets(app.sets.filter(s => !loaded.has(s.file)));
  app.loading = false;
  rebuild(true);
  wordsArrived();
  showWords();
}
