// Entry point. Bundled to /app.js by esbuild (see package.json).
import { ALL_SET_ID, buildCardPool, loadAllSets, loadSetsManifest } from './data';
import { loadVocabImageManifest } from './render';
import { installUnlock, loadAudioIndex } from './audio';
import { initPersistence, loadProgress, persistNow } from './storage';
import { app, buildQueue, getSavedSetId, indexSetNames, renderCounters, setActiveSetId, setEmptyHandler } from './state';
import { initStudy, showEmptyFlashState, showFlash, syncTypingModeOptions } from './study';
import { initLists } from './lists';
import { initUI, renderSetPicker, showWelcome } from './ui';
import { initPWA } from './pwa';
import { initReport } from './report';

// An empty touchstart listener makes iOS apply :active styles on tap
// (the visual press feedback is in style.css, no JS needed).
document.addEventListener('touchstart', () => {}, { passive: true });

// Start network work immediately, in parallel with reading saved progress.
const setsPromise = loadSetsManifest().then(async sets => ({ sets, loaded: await loadAllSets(sets) }));
const progressPromise = loadProgress();
void loadVocabImageManifest();
void loadAudioIndex();

installUnlock();
initUI();
initPWA();
initStudy();
initLists();
initReport();
setEmptyHandler(showEmptyFlashState);
initPersistence(() => app.pool);
renderCounters();

(async () => {
  const [{ sets, loaded }, saved] = await Promise.all([setsPromise, progressPromise]);
  app.sets = sets;
  indexSetNames();
  app.pool = buildCardPool(loaded, saved);
  if (saved.migrated) persistNow(); // one-time write of the slim v3 format

  const savedSet = getSavedSetId();
  const valid = new Set([...sets.map(s => s.id), ALL_SET_ID]);
  if (savedSet && valid.has(savedSet)) app.activeSetId = savedSet;
  else setActiveSetId('core');

  syncTypingModeOptions();
  renderSetPicker();
  buildQueue();
  showFlash();
  // First visit (no saved choice): offer the set picker. 'core' is already saved,
  // so dismissing it doesn't make it reappear forever.
  if (!savedSet) showWelcome();
})();
