import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildCardPool, parseCSV } from '../../src/ts/data';
import { tonesForGlyphs } from '../../src/ts/tones';
import { searchCards } from '../../src/ts/search';
import type { Card } from '../../src/ts/types';

const tones = (chars: string, pron: string) => tonesForGlyphs(Array.from(chars), pron).map(t => t || '-').join('');

test('each character gets its own syllable\'s tone', () => {
  expect(tones('日頭', 'ngit5 teu2')).toBe('52');
  expect(tones('學勤三年，學懶三朝', 'hok6 kiun2 sam1 ngien2, hok6 lan1 sam1 zau1')).toBe('6212-6111');
  expect(tones('趕狗唔出門', 'gon3 geu3 m cut5 mun2')).toBe('33-52'); // 唔 has no tone
  expect(tones('雞籠【可移動】', 'gai1 lung1')).toBe('11-----');
  expect(tones('老人家', 'lau3 ngin2')).toBe('---'); // can't be lined up: no colour
  expect(tones('𠊎', 'ngai2')).toBe('2');
});

test('no word in the lists shows a tone its spelling does not have', () => {
  const dir = join(__dirname, '../../Hakka Dictionary');
  let words = 0, plain = 0;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.csv'))) {
    const [head, ...rows] = parseCSV(readFileSync(join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
    const h = head.map(x => x.trim()), ci = h.indexOf('客家汉字'), pi = h.indexOf('Hakka Pronunciation');
    for (const r of rows) {
      if (!r[ci] || !r[pi]) continue;
      words++;
      const got = tonesForGlyphs(Array.from(r[ci]), r[pi]).join('');
      if (!got) plain++;
      else expect(got, r[ci]).toBe((r[pi].match(/[A-Za-z]+[1-6]/g) || []).map(s => s.slice(-1)).join(''));
    }
  }
  expect(words).toBeGreaterThan(3000);
  expect(plain).toBeLessThan(20);
});

const card = (hakka_chars: string, pronunciation: string, english: string): Card =>
  ({ id: hakka_chars, hakka_chars, pronunciation, mandarin: '', chinese_def: '', english, sources: [] });

test('search: exact meanings first, then words, then parts of words', () => {
  const list = [card('一', 'a1', 'Weather'), card('二', 'b1', 'Eat breakfast'), card('三', 'c1', 'Beat'), card('四', 'd1', 'Eat (rice)'), card('五', 'e1', 'Eaten')];
  expect(searchCards(list, 'eat').map(c => c.english)).toEqual(['Eat (rice)', 'Eat breakfast', 'Eaten', 'Weather', 'Beat']);
  expect(searchCards(list, '  ')).toEqual(list);
});

test('search: Hakka with or without tones, accents and spaces', () => {
  const list = [card('日頭', 'ngit5 teu2', 'Sun'), card('頭那', 'teu2 na2', 'Head')];
  for (const q of ['ngit5 teu2', 'ngit teu', 'ngitteu', 'ngit5teu2', 'ngǐt tēu', 'Ngit']) expect(searchCards(list, q).map(c => c.english), q).toEqual(['Sun']);
  expect(searchCards(list, 'teu').map(c => c.english)).toEqual(['Sun', 'Head']);
  expect(searchCards(list, 'ngit6')).toEqual([]);
  expect(searchCards(list, 'eu')).toHaveLength(2); // still found inside a syllable
});

test('a second build keeps cards, answers and progress from the first', () => {
  const meta = (file: string) => ({ id: file, displayName: file, file });
  const row = (hakka_chars: string, english = '') => ({ hakka_chars, pronunciation: 'a1', mandarin: '', chinese_def: '', english });
  const saved = {
    progress: new Map([['二|a1', { reps: 2 }], ['三|a1', { reps: 3 }], ['四|a1', { reps: 4 }]]),
    extra: new Map([['三|a1', row('三', 'orphan')]]), migrated: false,
  };
  const a = { meta: meta('a'), rows: [row('一')] }, b = { meta: meta('b'), rows: [row('一', 'one'), row('二')] };
  const first = buildCardPool([a], saved, null, false);
  expect([...first.unplaced.keys()]).toEqual(['二|a1', '三|a1', '四|a1']);
  const one = first.cards.get('一|a1')!;
  one.reps = 9;
  const second = buildCardPool([a, b], saved, first);
  expect(second.cards.get('一|a1')).toBe(one);
  expect(one).toMatchObject({ reps: 9, english: 'one', sources: ['a', 'b'] });
  expect(second.cards.get('二|a1')!.reps).toBe(2);
  expect(second.cards.get('三|a1')).toMatchObject({ reps: 3, english: 'orphan', sources: [] });
  expect([...second.unplaced.keys()]).toEqual(['四|a1']); // no text, no list: kept aside
});
