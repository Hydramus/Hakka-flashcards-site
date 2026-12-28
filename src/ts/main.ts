// Entry point. Bundled to /app.js by esbuild (see package.json).
import { loadVocabImageManifest } from './render';
import { installUnlock, loadAudioIndex } from './audio';
import { initPersistence, loadProgress } from './storage';
import { $c } from './dom';
import { app, renderCounters, setEmptyHandler, studiedElsewhere } from './state';
import { initStudy, showEmptyFlashState } from './study';
import { initLists } from './lists';
import { activePanelId, initUI, rerenderPanel } from './ui';
import { initPWA } from './pwa';
import { initReport } from './report';
import { retryWords, startWords } from './loader';

// An empty touchstart listener makes iOS apply :active styles on tap
// (the visual press feedback is in style.css, no JS needed).
document.addEventListener('touchstart', () => {}, { passive: true });

// Start network work immediately, in parallel with reading saved progress.
const progress = loadProgress();
void loadVocabImageManifest();
void loadAudioIndex();

installUnlock();
initUI();
initPWA();
initStudy();
initLists();
initReport();
setEmptyHandler(showEmptyFlashState);
initPersistence(() => app.pool, keys => {
  studiedElsewhere(keys);
  if (!app.lastRating) $c('flash-undo').hidden = true;
  if (activePanelId() === 'panel-review') rerenderPanel('panel-review');
});
renderCounters();
document.querySelectorAll('.words-retry').forEach(b => b.addEventListener('click', () => { void retryWords(); }));

void startWords(progress);
