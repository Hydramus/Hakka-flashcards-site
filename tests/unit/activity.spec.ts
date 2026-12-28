// Daily activity log: counting, day streaks, merging backups.
import { test, expect } from '@playwright/test';

// activity.ts reads localStorage when it loads: give it an in-memory one.
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
};

const dayKeyAgo = (n: number) => {
  const d = new Date(); d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('records answers per day and works out streaks and merges', async () => {
  store.set('activity_v1', JSON.stringify({ [dayKeyAgo(1)]: [5, 4, 1, 2], [dayKeyAgo(2)]: [3, 3, 0, 1], [dayKeyAgo(4)]: [9, 9, 0, 0], junk: 'x' }));
  const a = await import('../../src/ts/activity');

  // Yesterday and the day before count; an empty "today" doesn't break the streak yet.
  expect(a.dayStreak()).toBe(2);

  a.recordAnswer(true, true);
  a.recordAnswer(false, false);
  expect(a.getActivity()[a.dayKey()]).toEqual([2, 1, 1, 1]);
  expect(a.dayStreak()).toBe(3);
  expect(Object.keys(a.getActivity())).not.toContain('junk');

  const week = a.lastDays(7);
  expect(week).toHaveLength(7);
  expect(week[6].key).toBe(a.dayKey());
  expect(week[5].day).toEqual([5, 4, 1, 2]);

  // Merging a backup keeps the larger count for each field and adds missing days.
  a.mergeActivity({ [dayKeyAgo(1)]: [7, 2, 5, 1], [dayKeyAgo(3)]: [1, 1, 0, 1], bad: [1, 2] });
  expect(a.getActivity()[dayKeyAgo(1)]).toEqual([7, 4, 5, 2]);
  expect(a.dayStreak()).toBe(5); // today + 4 days back, now unbroken
  expect(JSON.parse(store.get('activity_v1')!)[dayKeyAgo(3)]).toEqual([1, 1, 0, 1]);
});

test('answers from another tab are added to, not replaced', async () => {
  const a = await import('../../src/ts/activity');
  const today = a.dayKey();
  store.set('activity_v1', JSON.stringify({ [today]: [40, 30, 10, 5] }));
  a.recordAnswer(true, false);
  expect(JSON.parse(store.get('activity_v1')!)[today]).toEqual([41, 31, 10, 5]);
});
