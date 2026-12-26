import { test, expect } from '@playwright/test';
import { markAnswer, type AnswerMode, type Mark } from '../../src/ts/answers';

const cases: Array<[mode: AnswerMode, typed: string, expected: string, mark: Mark]> = [
  // Case, punctuation, notes in brackets, leading "to"/"a"/"the"
  ['eng', 'broad bean.', 'Broad bean', 'right'],
  ['eng', 'Broad bean', 'Broad bean.', 'right'],
  ['eng', 'scale', 'Scale (offish)', 'right'],
  ['eng', 'to eat', 'Eat', 'right'],
  ['eng', 'let\'s go to watch movie', '(let’s) go to watch movie', 'right'],
  ['eng', 'agreed on', '(already) agreed on (something', 'right'],
  // Any of the alternatives, in any order
  ['eng', 'me', 'I, me', 'right'],
  ['eng', 'me, i', 'I, me', 'right'],
  ['eng', 'mahjong', 'Play cards / Mahjong', 'right'],
  ['eng', 'me, banana', 'I, me', 'wrong'],
  ['eng', '10,000', '10,000', 'right'],
  ['eng', '10000', '10,000', 'right'],
  ['eng', '10', '10,000', 'wrong'],
  // Part of a sentence isn't an alternative
  ['eng', 'every mistake', 'A thousand instances of misfortune, not one the same', 'wrong'],
  // Slips are pointed out, not accepted: horse/house is a different word
  ['eng', 'brod bean', 'Broad bean', 'close'],
  ['eng', 'borad bean', 'Broad bean', 'close'],
  ['eng', 'house', 'Horse', 'close'],
  ['eng', 'cat', 'Bat', 'wrong'],
  ['eng', 'zzz', 'Broad bean', 'wrong'],
  ['eng', '', 'Sun', 'wrong'],
  ['eng', '...', 'Sun', 'wrong'],
  // Mandarin
  ['mandarin', '坐著吃', '坐著吃。', 'right'],
  ['mandarin', '乌黑', '~乌黑', 'right'],
  ['mandarin', '敲', '敲(門)', 'right'],
  ['mandarin', '敲門', '敲(門)', 'right'],
  ['mandarin', '月', '月亮', 'wrong'],
  // Pronunciation: spacing is free, tones are not
  ['pron', 'ngit5teu2', 'ngit5 teu2', 'right'],
  ['pron', 'Ngit5  Teu2', 'ngit5 teu2', 'right'],
  ['pron', 'ngit teu', 'ngit5 teu2', 'close'],
  ['pron', 'ngit5 teu3', 'ngit5 teu2', 'close'],
  ['pron', 'ngit5', 'ngit5 teu2', 'wrong'],
];
for (const [mode, typed, expected, mark] of cases) {
  test(`${mode}: “${typed}” for “${expected}” is ${mark}`, () => { expect(markAnswer(typed, expected, mode)).toBe(mark); });
}
