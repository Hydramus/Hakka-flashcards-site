// Text-to-speech playback.
//
// Why this looks the way it does (iOS WebKit, which Chrome on iOS also uses):
// - WebKit only lets a media element start playing from script if that element
//   has been played inside a user gesture before. The old code created a new
//   Audio() per play, *after* an async fetch, so on a cache miss the play could
//   be rejected as autoplay and fail silently. We keep ONE element and unlock it
//   on the first tap.
// - The TTS server synthesises on demand (2.7–5 s) and partly serialises
//   concurrent requests, so we de-duplicate in-flight requests (the old code
//   could fire a second request for a clip whose prefetch was still running),
//   cap concurrency, and let an explicit play jump the prefetch queue.

const TTS_API_URL = 'https://Chaak2.pythonanywhere.com/TTS/hakka';
const MAX_CONCURRENT = 2;
const MAX_CACHED = 200;

const player = new Audio();
player.preload = 'auto';

const clipCache = new Map<string, string>(); // tts url -> object URL (insertion order = LRU order)
const inflight = new Map<string, Promise<string | null>>();
type Job = { url: string; resolve: (v: string | null) => void };
const queue: Job[] = [];
let running = 0;
let playToken = 0;
let hasPlayedClip = false;

export function ttsUrl(pron: string): string {
  return `${TTS_API_URL}/${encodeURIComponent((pron || '').trim())}?voice=male&speed=1`;
}

function remember(url: string, objectUrl: string): void {
  clipCache.set(url, objectUrl);
  while (clipCache.size > MAX_CACHED) {
    const oldest = clipCache.keys().next().value as string;
    const old = clipCache.get(oldest);
    clipCache.delete(oldest);
    // Don't revoke the clip that is currently loaded in the player.
    if (old && old !== player.src) URL.revokeObjectURL(old);
  }
}

function touch(url: string): string | undefined {
  const v = clipCache.get(url);
  if (v !== undefined) { clipCache.delete(url); clipCache.set(url, v); }
  return v;
}

function pump(): void {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift()!;
    running++;
    fetch(job.url)
      .then(async r => {
        if (!r.ok) throw new Error(`TTS ${r.status}`);
        const blob = await r.blob();
        if (!blob.size) throw new Error('empty clip');
        const objectUrl = URL.createObjectURL(blob);
        remember(job.url, objectUrl);
        job.resolve(objectUrl);
      })
      .catch(() => job.resolve(null)) // not cached: a later attempt retries
      .finally(() => {
        running--;
        inflight.delete(job.url);
        pump();
      });
  }
}

function fetchClip(url: string, urgent: boolean): Promise<string | null> {
  const cached = touch(url);
  if (cached) return Promise.resolve(cached);
  const pending = inflight.get(url);
  if (pending) {
    if (urgent) {
      // Move a queued (not yet started) prefetch to the front.
      const i = queue.findIndex(j => j.url === url);
      if (i > 0) queue.unshift(queue.splice(i, 1)[0]);
    }
    return pending;
  }
  const p = new Promise<string | null>(resolve => {
    const job = { url, resolve };
    if (urgent) queue.unshift(job); else queue.push(job);
  });
  inflight.set(url, p);
  pump();
  return p;
}

function start(objectUrl: string): void {
  hasPlayedClip = true;
  if (player.src !== objectUrl) player.src = objectUrl;
  else player.currentTime = 0;
  player.play().catch(() => { /* interrupted by a newer play, or blocked */ });
}

/** Play a pronunciation. Plays synchronously when cached, so it stays inside the tap. */
export function playTTS(pron: string): void {
  if (!pron) return;
  const url = ttsUrl(pron);
  const token = ++playToken;
  const cached = touch(url);
  if (cached) { start(cached); return; }
  fetchClip(url, true).then(objectUrl => {
    // Only play if the user hasn't asked for something else meanwhile.
    if (objectUrl && token === playToken) start(objectUrl);
  });
}

/** Warm the cache for upcoming cards, in order. */
export function prefetchTTS(prons: Array<string | undefined>): void {
  for (const p of prons) if (p) void fetchClip(ttsUrl(p), false);
}

// ===== Unlock on first user gesture =====
function silentWavUrl(): string {
  // 0.05 s of 8 kHz mono 8-bit silence, built in memory (blob: URLs are allowed by the CSP).
  const samples = 400;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

let unlocked = false;
function unlock(): void {
  if (unlocked) return;
  unlocked = true;
  for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) {
    document.removeEventListener(ev, unlock, true);
  }
  // If a real clip was already started (e.g. by this same tap), that play unlocks the element.
  if (hasPlayedClip) return;
  player.src = silentWavUrl();
  player.play().catch(() => { unlocked = false; installUnlock(); });
}

export function installUnlock(): void {
  for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) {
    document.addEventListener(ev, unlock, { capture: true, passive: true });
  }
}
