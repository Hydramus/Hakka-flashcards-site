// Spaced-repetition scheduling (simplified SM-2), card stats, and shuffling.
import type { Card, Rating } from './types';

export const DAY = 24 * 60 * 60 * 1000;
export const now = (): number => Date.now();

export function schedule(card: Card, rating: Rating): void {
  const q = ({ Again: 0, Hard: 1, Good: 2, Easy: 3 } as const)[rating] ?? 2;
  if (card.reps == null) card.reps = 0;
  if (card.ease == null) card.ease = 2.5;
  if (card.interval == null) card.interval = 0;
  if (q === 0) {
    // Forgot: back in 10 minutes, so it comes round again in the same session
    // (buildQueue puts due words ahead of new ones). Was 12 hours, same as Hard.
    card.interval = 10 / (24 * 60);
    card.ease = Math.max(1.3, card.ease - 0.2);
    card.reps = 0;
  } else {
    if (card.reps === 0) {
      // Easy was 4/24 (4 hours), which came back sooner than Good (1 day).
      card.interval = q === 3 ? 4 : q === 2 ? 1 : 0.5;
    } else if (card.reps === 1 && card.interval <= 1) {
      // Second step after Hard or Good. After Easy (4 days) these fixed steps would
      // bring the word back sooner than last time, so it grows by ease below instead.
      card.interval = q === 3 ? 3 : q === 2 ? 2 : 1;
    } else {
      card.ease = Math.max(1.3, card.ease + (q - 1) * 0.05 - 0.02);
      const mult = q === 1 ? 0.9 : q === 3 ? 1.15 : 1.0;
      card.interval = Math.round(card.interval * card.ease * mult);
    }
    card.reps += 1;
  }
  card.due = now() + card.interval * DAY;
}

export function updateCardStats(card: Card, ok: boolean | null): void {
  if (card.firstSeenAt == null) card.firstSeenAt = now();
  card.lastSeenAt = now();
  card.seenCount = (card.seenCount || 0) + 1;
  if (ok === true) card.correctCount = (card.correctCount || 0) + 1;
  if (ok === false) card.incorrectCount = (card.incorrectCount || 0) + 1;
  card.studied = true;
}

/** Unbiased Fisher–Yates shuffle; returns a new array. */
export function shuffle<T>(input: readonly T[]): T[] {
  const a = input.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** Pick `n` distinct random items without shuffling the whole array. */
export function sample<T>(input: readonly T[], n: number, exclude?: T): T[] {
  const out: T[] = [];
  const seen = new Set<number>();
  const max = input.length - (exclude !== undefined && input.includes(exclude) ? 1 : 0);
  const want = Math.min(n, max);
  let guard = 0;
  while (out.length < want && guard++ < want * 20) {
    const i = Math.floor(Math.random() * input.length);
    if (seen.has(i) || input[i] === exclude) continue;
    seen.add(i);
    out.push(input[i]);
  }
  return out;
}

export function timeUntil(ts: number | undefined): string {
  if (!ts) return '—';
  const d = ts - now();
  if (d <= 0) return 'due now';
  const mins = Math.round(d / 60000);
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `in ${hrs}h`;
  return `in ${Math.round(hrs / 24)}d`;
}
