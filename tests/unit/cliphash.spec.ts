// The browser and scripts/generate_audio.py must name every clip the same way,
// or the site silently falls back to the slow live TTS server.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clipHash, spokenText } from '../../src/ts/cliphash';
import { parseCSV } from '../../src/ts/data';

const ROOT = join(__dirname, '../..');

function python<T>(expr: string): T {
  const code = `import sys, json\nsys.path.insert(0, ${JSON.stringify(join(ROOT, 'scripts'))})\nimport generate_audio as g\nprint(json.dumps(${expr}))`;
  return JSON.parse(execFileSync('python3', ['-I', '-c', code], { encoding: 'utf8', maxBuffer: 1 << 24 })) as T;
}

function pythonHashes(): Map<string, string> {
  return new Map(Object.entries(python<Record<string, string>>('{p: g.fnv1a(p) for p in g.collect_pronunciations()}')));
}

function browserPronunciations(): Set<string> {
  const dir = join(ROOT, 'Hakka Dictionary');
  const { sets } = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { sets: Array<{ file: string }> };
  const out = new Set<string>();
  for (const s of sets) {
    let text = readFileSync(join(dir, s.file), 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = parseCSV(text);
    const head = rows[0].map(h => (h || '').trim());
    const pi = head.indexOf('Hakka Pronunciation'), ci = head.indexOf('客家汉字');
    for (const r of rows.slice(1)) {
      const p = (r[pi] || '').trim();
      if (p && r[ci]) out.add(p);
    }
  }
  return out;
}

test('every word gets the same clip name in the browser and in the audio script', () => {
  const py = pythonHashes();
  const browser = browserPronunciations();
  expect([...browser].sort()).toEqual([...py.keys()].sort());
  const mismatches = [...browser].filter(p => clipHash(p) !== py.get(p));
  expect(mismatches).toEqual([]);
});

test('known names, including punctuation and rare characters', () => {
  expect(clipHash('ngit5 teu2')).toMatch(/^[0-9a-f]{8}$/);
  expect(clipHash('a')).not.toBe(clipHash('b'));
  expect(clipHash('𠊎')).toHaveLength(8);
});

test('punctuation is sent as a space, the same way in both, and stays in the clip name', () => {
  expect(spokenText('a1 lung1 da3 pi4 – mau2 sang1, mau2 hi4.')).toBe('a1 lung1 da3 pi4 mau2 sang1 mau2 hi4');
  expect(spokenText('ngit5 teu2')).toBe('ngit5 teu2');
  const py = python<Record<string, string>>('{p: g.spoken_text(p) for p in g.collect_pronunciations()}');
  expect(Object.entries(py).filter(([p, spoken]) => spokenText(p) !== spoken)).toEqual([]);
  expect(clipHash('a1, b1')).not.toBe(clipHash('a1 b1'));
});
