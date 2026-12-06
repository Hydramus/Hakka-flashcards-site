// Name of a pre-generated clip: audio/<clipHash(pronunciation)>.mp3.
// 32-bit FNV-1a over UTF-16 code units. Must match fnv1a() in
// scripts/generate_audio.py (tests/unit/cliphash.spec.ts checks every word).
export function clipHash(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
