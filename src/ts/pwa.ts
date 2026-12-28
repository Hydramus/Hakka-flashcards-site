// Installable app + offline support.
//
// - Registers sw.js, which keeps the site's files (and every clip you play) in a
//   cache so the site opens and works without internet.
// - "Install app" in Settings: the browser's install prompt where there is one
//   (Chrome, Edge, Android); instructions on iPhone/iPad, where installing from
//   Safari's Share menu is the only way. Installing also stops Safari clearing the
//   site's saved progress after ~7 days without a visit.
// - "Save audio for offline": downloads every pre-generated clip into the cache.
import { $, setText } from './dom';
import { localClipUrls } from './audio';

export const AUDIO_CACHE = 'audio-v1'; // must match sw.js

export const isIOS = (): boolean =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let installEvent: InstallPromptEvent | null = null;

/** Ask the browser not to evict our storage. Chrome grants it to installed apps
 * without asking; Firefox asks the user, so only call this from a user action. */
function requestPersist(): void {
  navigator.storage?.persist?.().catch(() => { /* not supported */ });
}

function renderInstall(): void {
  const box = $('install-setting');
  const body = $('install-body');
  if (!box || !body) return;
  if (isStandalone()) {
    box.hidden = false;
    body.innerHTML = '<p>Installed. You can open it from your Home Screen, even offline.</p>';
    return;
  }
  box.hidden = false;
  if (installEvent) {
    body.innerHTML = '<p>Get an app icon, full-screen study, and offline use.</p><button type="button" class="btn primary" id="install-btn">Install app</button>';
    $('install-btn')?.addEventListener('click', async () => {
      const ev = installEvent;
      if (!ev) return;
      installEvent = null;
      await ev.prompt();
      const choice = await ev.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') requestPersist();
      renderInstall();
    });
  } else if (isIOS()) {
    body.innerHTML = '<p>In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. It opens full screen, works offline, and keeps your progress safe: Safari can clear a website\'s data after a week without a visit, but not an installed app\'s.</p>';
  } else {
    body.innerHTML = '<p>Use your browser\'s menu to install this site or add it to your home screen.</p>';
  }
}

async function countSavedClips(urls: string[]): Promise<number> {
  const cache = await caches.open(AUDIO_CACHE);
  const keys = new Set((await cache.keys()).map(r => new URL(r.url).pathname));
  return urls.filter(u => keys.has(new URL(u, location.href).pathname)).length;
}

async function initOfflineAudio(): Promise<void> {
  const box = $('offline-setting');
  const btn = $<HTMLButtonElement>('offline-btn');
  if (!box || !btn || !('caches' in window) || !('serviceWorker' in navigator)) return;
  const urls = await localClipUrls();
  if (!urls.length) return;
  box.hidden = false;
  const status = (saved: number) => setText('offline-status', saved >= urls.length
    ? `All ${urls.length.toLocaleString()} recordings are saved. Audio works offline.`
    : saved ? `${saved.toLocaleString()} of ${urls.length.toLocaleString()} recordings saved.` : '');
  status(await countSavedClips(urls));

  btn.addEventListener('click', async () => {
    requestPersist();
    btn.disabled = true;
    const cache = await caches.open(AUDIO_CACHE);
    const have = new Set((await cache.keys()).map(r => new URL(r.url).pathname));
    const todo = urls.filter(u => !have.has(new URL(u, location.href).pathname));
    let done = urls.length - todo.length, failed = 0;
    const worker = async () => {
      for (let u = todo.shift(); u; u = todo.shift()) {
        try {
          const res = await fetch(u);
          // Skip an HTML page served in place of a missing clip.
          if (res.ok && !/text\/html/i.test(res.headers.get('content-type') || '')) await cache.put(u, res); else failed++;
        } catch { failed++; }
        done++;
        if (done % 25 === 0) setText('offline-status', `Saving… ${done.toLocaleString()} of ${urls.length.toLocaleString()}`);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    status(await countSavedClips(urls));
    if (failed) setText('offline-status', `Saved most recordings; ${failed} failed. Tap again to retry.`);
    btn.disabled = false;
  });
}

export function initPWA(): void {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); // show our own button in Settings instead of the mini-infobar
    installEvent = e as InstallPromptEvent;
    renderInstall();
  });
  window.addEventListener('appinstalled', () => { installEvent = null; renderInstall(); });
  renderInstall();
  if (isStandalone()) requestPersist(); // installed apps get this without a prompt

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(() => initOfflineAudio()).catch(() => { /* offline mode unavailable */ });
    });
  }
}
