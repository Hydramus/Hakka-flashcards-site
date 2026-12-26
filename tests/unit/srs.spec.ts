// Scheduling: what each rating does, as shown on the rating buttons.
import { test, expect } from '@playwright/test';
import { DAY, schedule, timeUntil } from '../../src/ts/srs';
import type { Card } from '../../src/ts/types';

const newCard = (): Card => ({ id: 'x', hakka_chars: '日頭', pronunciation: 'ngit5 teu2', mandarin: '', chinese_def: '', english: 'Sun', sources: [] });
const daysUntilDue = (c: Card) => ((c.due || 0) - Date.now()) / DAY;

test('new word: Forgot 10 min, Hard 12 h, Good 1 day, Easy 4 days', () => {
  const expected: Array<[Parameters<typeof schedule>[1], number]> = [['Again', 10 / 1440], ['Hard', 0.5], ['Good', 1], ['Easy', 4]];
  for (const [rating, days] of expected) {
    const c = newCard();
    schedule(c, rating);
    expect(daysUntilDue(c), rating).toBeCloseTo(days, 3);
  }
});

test('intervals never get shorter as the rating improves', () => {
  for (const reps of [0, 1, 2, 5]) {
    const due = (['Again', 'Hard', 'Good', 'Easy'] as const).map(r => {
      const c = { ...newCard(), reps, interval: reps ? 3 : 0, ease: 2.5 };
      schedule(c, r);
      return c.due || 0;
    });
    expect(due, `after ${reps} reviews`).toEqual([...due].sort((a, b) => a - b));
  }
});

test('second review: fixed steps after Good, and never sooner than last time after Easy', () => {
  const second = (first: 'Good' | 'Easy') => (['Hard', 'Good', 'Easy'] as const).map(r => {
    const c = newCard();
    schedule(c, first);
    schedule(c, r);
    return c.interval || 0;
  });
  expect(second('Good')).toEqual([1, 2, 3]);
  const afterEasy = second('Easy');
  expect(Math.min(...afterEasy)).toBeGreaterThan(4);
  expect(afterEasy).toEqual([...afterEasy].sort((a, b) => a - b));
});

test('Forgot resets progress and lowers ease; Good grows the interval', () => {
  const c = { ...newCard(), reps: 4, interval: 10, ease: 2.5 };
  schedule(c, 'Again');
  expect(c.reps).toBe(0);
  expect(c.ease).toBeCloseTo(2.3);
  const g = { ...newCard(), reps: 3, interval: 10, ease: 2.5 };
  schedule(g, 'Good');
  expect(g.interval).toBeGreaterThan(10);
});

test('timeUntil reads naturally', () => {
  const now = Date.now();
  expect(timeUntil(undefined)).toBe('—');
  expect(timeUntil(now - 1000)).toBe('due now');
  expect(timeUntil(now + 10 * 60000)).toBe('in 10m');
  expect(timeUntil(now + 5 * 3600000)).toBe('in 5h');
  expect(timeUntil(now + 3 * DAY)).toBe('in 3d');
});
